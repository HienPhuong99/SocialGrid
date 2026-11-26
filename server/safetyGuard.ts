import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { resolveSpintax } from '../shared/spintax.js';
import type { SafetyConfig } from '../shared/types.js';

export const DEFAULT_SAFETY_CONFIG: SafetyConfig = {
  delayMinSeconds: 30,
  delayMaxSeconds: 60,
  batchSize: 5,
  batchCooldownSeconds: 180,
  maxPostsPerPagePerDay: 10,
  dedupeWindowHours: 24,
  groupCooldownHours: 12,
  maxConsecutiveErrors: 3,
  requireUniqueSpintax: true,
};

/**
 * Meta Graph API error codes that signal rate-limiting, spam flagging,
 * or invalid tokens and MUST trigger an immediate circuit-breaker stop.
 */
export const META_HARD_STOP_ERROR_CODES = new Set<number>([
  4, // Application request limit reached
  17, // User request limit reached
  32, // Page request limit reached
  190, // Invalid/expired access token
  368, // Temporarily blocked for policies violations / spam
  613, // Calls to this API have exceeded the rate limit
]);

export interface MetaUsageTelemetry {
  maxUsagePercent: number;
  estimatedTimeToRegainMinutes: number;
  shouldThrottle: boolean;
}

export function normalizeSafetyConfig(
  partial?: Partial<SafetyConfig>,
  fallbackDelaySeconds?: number
): SafetyConfig {
  const baseDelay =
    fallbackDelaySeconds !== undefined && Number.isFinite(fallbackDelaySeconds)
      ? Math.max(1, Math.min(300, Math.round(fallbackDelaySeconds)))
      : DEFAULT_SAFETY_CONFIG.delayMinSeconds;

  const rawMin =
    partial?.delayMinSeconds !== undefined
      ? Number(partial.delayMinSeconds)
      : fallbackDelaySeconds !== undefined
        ? baseDelay
        : DEFAULT_SAFETY_CONFIG.delayMinSeconds;
  const rawMax =
    partial?.delayMaxSeconds !== undefined
      ? Number(partial.delayMaxSeconds)
      : fallbackDelaySeconds !== undefined
        ? baseDelay
        : DEFAULT_SAFETY_CONFIG.delayMaxSeconds;

  const delayMinSeconds = Math.max(1, Math.min(300, Math.round(Number.isFinite(rawMin) ? rawMin : 30)));
  const delayMaxSeconds = Math.max(
    delayMinSeconds,
    Math.min(300, Math.round(Number.isFinite(rawMax) ? rawMax : delayMinSeconds))
  );

  const batchSize = Math.max(
    0,
    Math.min(50, Math.round(Number(partial?.batchSize ?? DEFAULT_SAFETY_CONFIG.batchSize) || 0))
  );
  const batchCooldownSeconds = Math.max(
    0,
    Math.min(
      1800,
      Math.round(Number(partial?.batchCooldownSeconds ?? DEFAULT_SAFETY_CONFIG.batchCooldownSeconds) || 0)
    )
  );
  const maxPostsPerPagePerDay = Math.max(
    1,
    Math.min(
      100,
      Math.round(Number(partial?.maxPostsPerPagePerDay ?? DEFAULT_SAFETY_CONFIG.maxPostsPerPagePerDay) || 10)
    )
  );
  const dedupeWindowHours = Math.max(
    0,
    Math.min(168, Math.round(Number(partial?.dedupeWindowHours ?? DEFAULT_SAFETY_CONFIG.dedupeWindowHours) || 0))
  );
  const groupCooldownHours = Math.max(
    0,
    Math.min(168, Math.round(Number(partial?.groupCooldownHours ?? DEFAULT_SAFETY_CONFIG.groupCooldownHours) || 0))
  );
  const maxConsecutiveErrors = Math.max(
    1,
    Math.min(10, Math.round(Number(partial?.maxConsecutiveErrors ?? DEFAULT_SAFETY_CONFIG.maxConsecutiveErrors) || 3))
  );

  return {
    delayMinSeconds,
    delayMaxSeconds,
    batchSize,
    batchCooldownSeconds,
    maxPostsPerPagePerDay,
    dedupeWindowHours,
    groupCooldownHours,
    maxConsecutiveErrors,
    requireUniqueSpintax: partial?.requireUniqueSpintax ?? DEFAULT_SAFETY_CONFIG.requireUniqueSpintax,
  };
}

export function computeRandomJitterMs(
  minSeconds: number,
  maxSeconds: number,
  rng: () => number = Math.random
): number {
  const minMs = Math.max(1000, Math.min(300_000, minSeconds * 1000));
  const maxMs = Math.max(minMs, Math.min(300_000, maxSeconds * 1000));
  if (maxMs === minMs) return minMs;
  return Math.round(minMs + rng() * (maxMs - minMs));
}

export function fingerprintContent(text: string): string {
  const normalized = text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 24);
}

export function getPostsTodayCount(db: DatabaseSync, pageDbId: string): number {
  const sinceIso = new Date(Date.now() - 24 * 3600_000).toISOString();
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM post_logs
       WHERE page_db_id = ? AND status IN ('success', 'pending_approval') AND created_at >= ?`
    )
    .get(pageDbId, sinceIso) as { c: number } | undefined;
  return Number(row?.c ?? 0);
}

export function isGroupInCooldown(
  db: DatabaseSync,
  pageDbId: string,
  groupId: string,
  cooldownHours: number
): boolean {
  if (cooldownHours <= 0) return false;
  const sinceIso = new Date(Date.now() - cooldownHours * 3600_000).toISOString();
  const row = db
    .prepare(
      `SELECT id FROM post_logs
       WHERE page_db_id = ? AND group_id = ? AND status IN ('success', 'pending_approval') AND created_at >= ?
       LIMIT 1`
    )
    .get(pageDbId, groupId, sinceIso);
  return Boolean(row);
}

export function hasRecentDuplicateContent(
  db: DatabaseSync,
  contentHash: string,
  groupId: string,
  windowHours: number
): boolean {
  if (windowHours <= 0) return false;
  const sinceIso = new Date(Date.now() - windowHours * 3600_000).toISOString();
  const row = db
    .prepare(
      `SELECT id FROM post_logs
       WHERE content_hash = ? AND group_id = ? AND status IN ('success', 'pending_approval') AND created_at >= ?
       LIMIT 1`
    )
    .get(contentHash, groupId, sinceIso);
  return Boolean(row);
}

/**
 * Generates a spintax variant that avoids matching recent fingerprints
 * for the target group (up to 6 attempts).
 */
export function renderUniqueSpintax(
  db: DatabaseSync,
  template: string,
  groupId: string,
  dedupeWindowHours: number,
  usedHashesInRun: Set<string>
): { text: string; hash: string; isDuplicate: boolean } {
  let candidate = resolveSpintax(template);
  let hash = fingerprintContent(candidate);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const dupDb = hasRecentDuplicateContent(db, hash, groupId, dedupeWindowHours);
    const dupRun = usedHashesInRun.has(`${groupId}:${hash}`);
    if (!dupDb && !dupRun) {
      return { text: candidate, hash, isDuplicate: false };
    }
    candidate = resolveSpintax(template);
    hash = fingerprintContent(candidate);
  }

  const stillDup =
    hasRecentDuplicateContent(db, hash, groupId, dedupeWindowHours) ||
    usedHashesInRun.has(`${groupId}:${hash}`);
  return { text: candidate, hash, isDuplicate: stillDup };
}

/**
 * Parses Meta Graph API X-App-Usage and X-Business-Use-Case-Usage headers
 * to proactively throttle above 80% quota usage.
 */
export function parseMetaUsageHeaders(headers: Headers): MetaUsageTelemetry {
  let maxUsagePercent = 0;
  let estimatedTimeToRegainMinutes = 0;

  const appUsageRaw = headers.get('x-app-usage');
  if (appUsageRaw) {
    try {
      const parsed = JSON.parse(appUsageRaw) as {
        call_count?: number;
        total_cputime?: number;
        total_time?: number;
      };
      maxUsagePercent = Math.max(
        maxUsagePercent,
        Number(parsed.call_count ?? 0),
        Number(parsed.total_cputime ?? 0),
        Number(parsed.total_time ?? 0)
      );
    } catch {
      // ignore malformed header
    }
  }

  const bucRaw = headers.get('x-business-use-case-usage');
  if (bucRaw) {
    try {
      const parsed = JSON.parse(bucRaw) as Record<
        string,
        Array<{
          call_count?: number;
          total_cputime?: number;
          total_time?: number;
          estimated_time_to_regain_access?: number;
        }>
      >;
      for (const entries of Object.values(parsed)) {
        if (!Array.isArray(entries)) continue;
        for (const item of entries) {
          maxUsagePercent = Math.max(
            maxUsagePercent,
            Number(item.call_count ?? 0),
            Number(item.total_cputime ?? 0),
            Number(item.total_time ?? 0)
          );
          estimatedTimeToRegainMinutes = Math.max(
            estimatedTimeToRegainMinutes,
            Number(item.estimated_time_to_regain_access ?? 0)
          );
        }
      }
    } catch {
      // ignore malformed header
    }
  }

  return {
    maxUsagePercent,
    estimatedTimeToRegainMinutes,
    shouldThrottle: maxUsagePercent >= 80 || estimatedTimeToRegainMinutes > 0,
  };
}

export function isHardStopMetaError(errorCode?: number, httpStatus?: number): boolean {
  if (httpStatus === 429) return true;
  if (errorCode !== undefined && META_HARD_STOP_ERROR_CODES.has(errorCode)) return true;
  return false;
}
