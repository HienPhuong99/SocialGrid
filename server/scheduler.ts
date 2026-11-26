import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  checkScheduledPostStatusOnGraph,
  deleteScheduledPostOnGraph,
  fetchPageInsightsFromGraph,
  schedulePagePostOnGraph,
} from './graphApi.js';
import { fingerprintContent } from './safetyGuard.js';
import { resolveSpintax } from '../shared/spintax.js';
import type { PageMetricSnapshot, ScheduledPost } from '../shared/types.js';

const MIN_SCHEDULE_LEAD_MS = 11 * 60_000; // C6: +11 minutes safety buffer (> Meta's 10m minimum)
const MAX_SCHEDULE_LEAD_MS = 30 * 86400_000; // Meta Pages API 30-day window
const GRAPH_PUBLISH_GIVE_UP_MS = 30 * 60_000; // R14: mark failed if Meta still hasn't published 30 min after due

export class ScheduleValidationError extends Error {
  readonly statusCode: number;
  /** R13: true when the error came from Meta (counts toward the circuit breaker); false = local SafeGuard/validation. */
  readonly metaError: boolean;
  readonly hardStop: boolean;
  constructor(message: string, statusCode = 400, meta?: { hardStop?: boolean }) {
    super(message);
    this.name = 'ScheduleValidationError';
    this.statusCode = statusCode;
    this.metaError = meta !== undefined;
    this.hardStop = Boolean(meta?.hardStop);
  }
}

/**
 * Returns YYYY-MM-DD in Asia/Ho_Chi_Minh (UTC+07:00) for C4 daily cap & C9 snapshots.
 */
export function getVnDateKey(isoOrDate: string | Date = new Date()): string {
  const ms = typeof isoOrDate === 'string' ? new Date(isoOrDate).getTime() : isoOrDate.getTime();
  const vn = new Date(ms + 7 * 3600_000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Validates scheduledAt falls strictly within [now + 11 min, now + 30 days] (C6).
 */
export function validateScheduledWindow(
  scheduledAtIso: string,
  nowMs: number = Date.now()
): { ok: true; timestampMs: number } | { ok: false; error: string } {
  const ts = new Date(scheduledAtIso).getTime();
  if (Number.isNaN(ts)) {
    return { ok: false, error: 'Thời gian lên lịch không hợp lệ' };
  }
  if (ts < nowMs + MIN_SCHEDULE_LEAD_MS) {
    return {
      ok: false,
      error: 'Thời gian lên lịch phải cách hiện tại tối thiểu 11 phút (quy định Meta Pages API >= 10 phút + 1 phút biên an toàn)',
    };
  }
  if (ts > nowMs + MAX_SCHEDULE_LEAD_MS) {
    return {
      ok: false,
      error: 'Thời gian lên lịch không được vượt quá 30 ngày kể từ hiện tại (giới hạn Meta Pages API)',
    };
  }
  return { ok: true, timestampMs: ts };
}

/**
 * C4: Counts scheduled_posts for the same Page on the same VN calendar date (UTC+7),
 * excluding cancelled & failed posts. Separate from Group post_logs.
 */
export function countScheduledPostsForVnDay(
  db: DatabaseSync,
  pageDbId: string,
  vnDateKey: string
): number {
  const [y, m, d] = vnDateKey.split('-').map(Number);
  if (!y || !m || !d) return 0;
  const startUtcIso = new Date(Date.UTC(y, m - 1, d, -7, 0, 0)).toISOString();
  const endUtcIso = new Date(Date.UTC(y, m - 1, d + 1, -7, 0, 0)).toISOString();

  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM scheduled_posts
       WHERE page_db_id = ?
         AND status NOT IN ('cancelled', 'failed')
         AND scheduled_at >= ? AND scheduled_at < ?`
    )
    .get(pageDbId, startUtcIso, endUtcIso) as { c: number } | undefined;
  return Number(row?.c ?? 0);
}

/**
 * C3: Checks duplicate content on the same Page within dedupeWindowHours around scheduledAt.
 */
export function hasDuplicateScheduledContent(
  db: DatabaseSync,
  pageDbId: string,
  contentHash: string,
  scheduledAtIso: string,
  windowHours = 24
): boolean {
  if (windowHours <= 0 || !contentHash) return false;
  const centerMs = new Date(scheduledAtIso).getTime();
  const minIso = new Date(centerMs - windowHours * 3600_000).toISOString();
  const maxIso = new Date(centerMs + windowHours * 3600_000).toISOString();
  const row = db
    .prepare(
      `SELECT id FROM scheduled_posts
       WHERE page_db_id = ? AND content_hash = ?
         AND status NOT IN ('cancelled', 'failed')
         AND scheduled_at >= ? AND scheduled_at <= ?
       LIMIT 1`
    )
    .get(pageDbId, contentHash, minIso, maxIso);
  return Boolean(row);
}

export function getDefaultDailyCap(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'defaultMaxPostsPerPagePerDay'")
    .get() as { value: string } | undefined;
  return Math.max(1, Math.min(100, Number(row?.value ?? '10') || 10));
}

export function getGraphApiVersion(db: DatabaseSync): string {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'graphApiVersion'").get() as
    | { value: string }
    | undefined;
  return row?.value ?? 'v21.0';
}

export interface CreateScheduledPostInput {
  pageDbId: string;
  templateId?: string | null;
  content: string;
  mediaUrl?: string;
  linkUrl?: string;
  scheduledAt?: string;
  publishNow?: boolean;
  maxPostsPerDay?: number;
  dedupeWindowHours?: number;
  /** CSV line number, only for error reporting */
  rowNumber?: number;
}

export function listScheduledPosts(
  db: DatabaseSync,
  filters?: { pageDbId?: string; status?: string; month?: string }
): ScheduledPost[] {
  const conditions: string[] = [];
  const params: string[] = [];

  if (filters?.pageDbId && filters.pageDbId !== 'all') {
    conditions.push('sp.page_db_id = ?');
    params.push(filters.pageDbId);
  }
  if (filters?.status && filters.status !== 'all') {
    conditions.push('sp.status = ?');
    params.push(filters.status);
  }
  if (filters?.month && /^\d{4}-\d{2}$/.test(filters.month)) {
    const [y, m] = filters.month.split('-').map(Number);
    const startIso = new Date(Date.UTC(y!, m! - 1, 1, -7, 0, 0)).toISOString();
    const endIso = new Date(Date.UTC(y!, m!, 1, -7, 0, 0)).toISOString();
    conditions.push('sp.scheduled_at >= ? AND sp.scheduled_at < ?');
    params.push(startIso, endIso);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT
        sp.id,
        sp.page_db_id AS pageDbId,
        p.page_id AS fbPageId,
        p.name AS pageName,
        a.mode AS accountMode,
        sp.template_id AS templateId,
        sp.content,
        sp.content_hash AS contentHash,
        sp.media_url AS mediaUrl,
        sp.link_url AS linkUrl,
        sp.scheduled_at AS scheduledAt,
        sp.status,
        sp.external_post_id AS externalPostId,
        sp.error_message AS errorMessage,
        sp.created_at AS createdAt,
        sp.published_at AS publishedAt
      FROM scheduled_posts sp
      JOIN pages p ON sp.page_db_id = p.id
      JOIN accounts a ON p.account_id = a.id
      ${where}
      ORDER BY sp.scheduled_at ASC`
    )
    .all(...params) as unknown as ScheduledPost[];
}

export async function createScheduledPost(
  db: DatabaseSync,
  input: CreateScheduledPostInput
): Promise<ScheduledPost> {
  const page = db
    .prepare(
      `SELECT p.id, p.page_id, p.name, p.page_access_token, a.mode, a.access_token
       FROM pages p JOIN accounts a ON p.account_id = a.id
       WHERE p.id = ?`
    )
    .get(input.pageDbId) as
    | {
        id: string;
        page_id: string;
        name: string;
        page_access_token: string;
        mode: 'sandbox' | 'graph_api';
        access_token: string;
      }
    | undefined;

  if (!page) {
    throw new ScheduleValidationError('Không tìm thấy Page đích', 404);
  }

  const rawContent = String(input.content ?? '').trim();
  if (!rawContent) {
    throw new ScheduleValidationError('Nội dung bài viết không được để trống', 400);
  }

  const renderedContent = resolveSpintax(rawContent);
  const contentHash = fingerprintContent(renderedContent);
  const mediaUrl = String(input.mediaUrl ?? '').trim();
  const linkUrl = String(input.linkUrl ?? '').trim();
  const publishNow = Boolean(input.publishNow);
  const nowIso = new Date().toISOString();
  const scheduledAtIso = publishNow ? nowIso : String(input.scheduledAt ?? '').trim();

  if (!publishNow) {
    const check = validateScheduledWindow(scheduledAtIso);
    if (!check.ok) {
      throw new ScheduleValidationError(check.error, 400);
    }
  }

  // C4: Daily Cap check on scheduled VN date
  const dailyCap = input.maxPostsPerDay ?? getDefaultDailyCap(db);
  const vnDate = getVnDateKey(scheduledAtIso);
  const existingDayCount = countScheduledPostsForVnDay(db, page.id, vnDate);
  if (existingDayCount >= dailyCap) {
    throw new ScheduleValidationError(
      `SafeGuard: Page "${page.name}" đã đạt trần ${dailyCap} bài lên lịch trong ngày ${vnDate}`,
      400
    );
  }

  // C3: Deduplicate content on same Page within 24h window
  const dedupeHours = input.dedupeWindowHours ?? 24;
  if (hasDuplicateScheduledContent(db, page.id, contentHash, scheduledAtIso, dedupeHours)) {
    throw new ScheduleValidationError(
      `SafeGuard: trùng nội dung trên Page "${page.name}" trong khoảng ${dedupeHours}h quanh giờ hẹn`,
      400
    );
  }

  let status: ScheduledPost['status'] = publishNow ? 'published' : 'scheduled';
  let externalPostId: string | null = publishNow
    ? `sandbox_pub_${crypto.randomUUID().slice(0, 8)}`
    : null;
  let errorMessage = '';
  let publishedAt: string | null = publishNow ? nowIso : null;

  if (page.mode === 'graph_api') {
    const tokenToUse = page.page_access_token.trim() || page.access_token.trim();
    const version = getGraphApiVersion(db);
    const res = await schedulePagePostOnGraph(
      page.page_id,
      tokenToUse,
      {
        content: renderedContent,
        linkUrl,
        mediaUrl,
        scheduledUnix: publishNow ? undefined : Math.floor(new Date(scheduledAtIso).getTime() / 1000),
        publishNow,
      },
      version
    );

    if (!res.ok) {
      throw new ScheduleValidationError(`Meta Pages API lỗi: ${res.error}`, 400, { hardStop: res.hardStop });
    }
    externalPostId = res.postId ?? null;
  }

  const id = `sp-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO scheduled_posts (
      id, page_db_id, template_id, content, content_hash, media_url, link_url,
      scheduled_at, status, external_post_id, error_message, created_at, published_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    page.id,
    input.templateId ?? null,
    renderedContent,
    contentHash,
    mediaUrl,
    linkUrl,
    new Date(scheduledAtIso).toISOString(),
    status,
    externalPostId,
    errorMessage,
    nowIso,
    publishedAt
  );

  return {
    id,
    pageDbId: page.id,
    fbPageId: page.page_id,
    pageName: page.name,
    accountMode: page.mode,
    templateId: input.templateId ?? null,
    content: renderedContent,
    contentHash,
    mediaUrl,
    linkUrl,
    scheduledAt: new Date(scheduledAtIso).toISOString(),
    status,
    externalPostId,
    errorMessage,
    createdAt: nowIso,
    publishedAt,
  };
}

export async function publishScheduledPostNow(
  db: DatabaseSync,
  id: string
): Promise<ScheduledPost> {
  const row = db
    .prepare(
      `SELECT sp.*, p.page_id AS fb_page_id, p.name AS page_name, p.page_access_token, a.mode, a.access_token
       FROM scheduled_posts sp
       JOIN pages p ON sp.page_db_id = p.id
       JOIN accounts a ON p.account_id = a.id
       WHERE sp.id = ?`
    )
    .get(id) as Record<string, string | null> | undefined;

  if (!row) {
    throw new ScheduleValidationError('Không tìm thấy bài lên lịch', 404);
  }
  if (row.status !== 'scheduled') {
    throw new ScheduleValidationError('Chỉ có thể đăng ngay bài đang ở trạng thái Đã lên lịch', 400);
  }

  const nowIso = new Date().toISOString();
  let externalPostId = row.external_post_id ?? `sandbox_pub_${crypto.randomUUID().slice(0, 8)}`;

  if (row.mode === 'graph_api') {
    const token = String(row.page_access_token || row.access_token || '');
    const version = getGraphApiVersion(db);
    if (row.external_post_id) {
      // R12: if the old scheduled post can't be removed, publishing now would post twice
      const del = await deleteScheduledPostOnGraph(row.external_post_id, token, version);
      if (!del.ok) {
        throw new ScheduleValidationError(`Không thể gỡ bài hẹn cũ trên Meta: ${del.error}`, 400, {
          hardStop: del.hardStop,
        });
      }
    }
    const pub = await schedulePagePostOnGraph(
      String(row.fb_page_id),
      token,
      {
        content: String(row.content ?? ''),
        linkUrl: String(row.link_url ?? ''),
        mediaUrl: String(row.media_url ?? ''),
        publishNow: true,
      },
      version
    );
    if (!pub.ok) {
      db.prepare("UPDATE scheduled_posts SET status = 'failed', error_message = ? WHERE id = ?").run(
        pub.error ?? 'Lỗi đăng ngay qua Meta Pages API',
        id
      );
      throw new ScheduleValidationError(`Meta Pages API lỗi: ${pub.error}`, 400);
    }
    externalPostId = pub.postId ?? externalPostId;
  }

  db.prepare(
    "UPDATE scheduled_posts SET status = 'published', external_post_id = ?, published_at = ?, error_message = '' WHERE id = ?"
  ).run(externalPostId, nowIso, id);

  return listScheduledPosts(db).find((s) => s.id === id)!;
}

export async function cancelScheduledPost(db: DatabaseSync, id: string): Promise<void> {
  const row = db
    .prepare(
      `SELECT sp.id, sp.status, sp.external_post_id, p.page_access_token, a.mode, a.access_token
       FROM scheduled_posts sp
       JOIN pages p ON sp.page_db_id = p.id
       JOIN accounts a ON p.account_id = a.id
       WHERE sp.id = ?`
    )
    .get(id) as
    | {
        id: string;
        status: string;
        external_post_id: string | null;
        page_access_token: string;
        mode: string;
        access_token: string;
      }
    | undefined;

  if (!row) {
    throw new ScheduleValidationError('Không tìm thấy bài lên lịch', 404);
  }

  if (row.mode === 'graph_api' && row.status === 'scheduled' && row.external_post_id) {
    const token = row.page_access_token.trim() || row.access_token.trim();
    const version = getGraphApiVersion(db);
    const del = await deleteScheduledPostOnGraph(row.external_post_id, token, version);
    if (!del.ok) {
      throw new ScheduleValidationError(`Không thể hủy bài trên Meta: ${del.error}`, 400);
    }
  }

  db.prepare("UPDATE scheduled_posts SET status = 'cancelled' WHERE id = ?").run(id);
}

/**
 * C5: Background tick (every 15s on server; also callable directly in tests):
 * - Publishes due Sandbox posts (scheduled_at <= now)
 * - Polls Meta `GET /{external_post_id}?fields=is_published` for graph_api posts overdue by > 2 min
 */
export async function runSchedulerTick(
  db: DatabaseSync,
  nowMs: number = Date.now()
): Promise<{ publishedCount: number; failedCount: number }> {
  let publishedCount = 0;
  let failedCount = 0;
  const nowIso = new Date(nowMs).toISOString();
  const graphOverdueIso = new Date(nowMs - 2 * 60_000).toISOString();

  // 1. Due Sandbox posts
  const dueSandbox = db
    .prepare(
      `SELECT sp.id
       FROM scheduled_posts sp
       JOIN pages p ON sp.page_db_id = p.id
       JOIN accounts a ON p.account_id = a.id
       WHERE sp.status = 'scheduled' AND a.mode = 'sandbox' AND sp.scheduled_at <= ?`
    )
    .all(nowIso) as Array<{ id: string }>;

  for (const item of dueSandbox) {
    db.prepare(
      `UPDATE scheduled_posts
       SET status = 'published',
           external_post_id = COALESCE(external_post_id, ?),
           published_at = ?
       WHERE id = ? AND status = 'scheduled'`
    ).run(`sandbox_pub_${item.id}`, nowIso, item.id);
    publishedCount += 1;
  }

  // 2. Overdue Graph API posts (> 2 min past scheduled_at)
  const dueGraph = db
    .prepare(
      `SELECT sp.id, sp.external_post_id, sp.scheduled_at, p.page_access_token, a.access_token
       FROM scheduled_posts sp
       JOIN pages p ON sp.page_db_id = p.id
       JOIN accounts a ON p.account_id = a.id
       WHERE sp.status = 'scheduled' AND a.mode = 'graph_api'
         AND sp.external_post_id IS NOT NULL
         AND sp.scheduled_at <= ?`
    )
    .all(graphOverdueIso) as Array<{
    id: string;
    external_post_id: string;
    scheduled_at: string;
    page_access_token: string;
    access_token: string;
  }>;

  const version = getGraphApiVersion(db);
  for (const item of dueGraph) {
    const token = item.page_access_token.trim() || item.access_token.trim();
    if (!token) continue;
    const statusRes = await checkScheduledPostStatusOnGraph(item.external_post_id, token, version);
    const giveUp = new Date(item.scheduled_at).getTime() < nowMs - GRAPH_PUBLISH_GIVE_UP_MS;
    if (statusRes.ok && !statusRes.isPublished && giveUp) {
      // R14: stop polling forever when Meta never publishes
      db.prepare("UPDATE scheduled_posts SET status = 'failed', error_message = ? WHERE id = ?").run(
        'Meta chưa xuất bản bài sau 30 phút quá giờ hẹn',
        item.id
      );
      failedCount += 1;
    } else if (statusRes.ok && statusRes.isPublished) {
      db.prepare("UPDATE scheduled_posts SET status = 'published', published_at = ? WHERE id = ?").run(
        nowIso,
        item.id
      );
      publishedCount += 1;
    } else if (!statusRes.ok) {
      db.prepare("UPDATE scheduled_posts SET status = 'failed', error_message = ? WHERE id = ?").run(
        statusRes.error ?? 'Meta không xác nhận được trạng thái xuất bản',
        item.id
      );
      failedCount += 1;
    }
  }

  return { publishedCount, failedCount };
}

// ───────────────────────────── N4: PAGE METRIC SNAPSHOTS (C9) ─────────────────────────────

export function upsertPageMetricSnapshot(
  db: DatabaseSync,
  pageDbId: string,
  metrics: { likes: number; followers: number; views: number; postInteractions: number },
  snapshotDate: string = getVnDateKey()
): PageMetricSnapshot {
  const id = `snap-${pageDbId}-${snapshotDate}`;
  db.prepare(`
    INSERT INTO page_metric_snapshots (id, page_db_id, snapshot_date, likes, followers, views, post_interactions)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(page_db_id, snapshot_date) DO UPDATE SET
      likes = excluded.likes,
      followers = excluded.followers,
      views = excluded.views,
      post_interactions = excluded.post_interactions
  `).run(
    id,
    pageDbId,
    snapshotDate,
    metrics.likes,
    metrics.followers,
    metrics.views,
    metrics.postInteractions
  );

  return {
    id,
    pageDbId,
    snapshotDate,
    likes: metrics.likes,
    followers: metrics.followers,
    views: metrics.views,
    postInteractions: metrics.postInteractions,
  };
}

export function listPageMetricSnapshots(
  db: DatabaseSync,
  options?: { pageDbId?: string; days?: number }
): PageMetricSnapshot[] {
  const days = Math.max(1, Math.min(90, Number(options?.days) || 14));
  const sinceDateKey = getVnDateKey(new Date(Date.now() - (days - 1) * 86400_000));

  if (options?.pageDbId && options.pageDbId !== 'all') {
    return db
      .prepare(
        `SELECT s.id, s.page_db_id AS pageDbId, p.name AS pageName, s.snapshot_date AS snapshotDate,
                s.likes, s.followers, s.views, s.post_interactions AS postInteractions
         FROM page_metric_snapshots s
         JOIN pages p ON s.page_db_id = p.id
         WHERE s.page_db_id = ? AND s.snapshot_date >= ?
         ORDER BY s.snapshot_date ASC`
      )
      .all(options.pageDbId, sinceDateKey) as unknown as PageMetricSnapshot[];
  }

  // Aggregated across all pages by date
  return db
    .prepare(
      `SELECT
        'agg-' || s.snapshot_date AS id,
        'all' AS pageDbId,
        'Tất cả Page' AS pageName,
        s.snapshot_date AS snapshotDate,
        SUM(s.likes) AS likes,
        SUM(s.followers) AS followers,
        SUM(s.views) AS views,
        SUM(s.post_interactions) AS postInteractions
      FROM page_metric_snapshots s
      WHERE s.snapshot_date >= ?
      GROUP BY s.snapshot_date
      ORDER BY s.snapshot_date ASC`
    )
    .all(sinceDateKey) as unknown as PageMetricSnapshot[];
}

export async function captureSnapshotsForPages(
  db: DatabaseSync,
  pageDbIds?: string[]
): Promise<{ capturedCount: number; dateKey: string }> {
  const dateKey = getVnDateKey();
  const version = getGraphApiVersion(db);
  const pages = (
    pageDbIds && pageDbIds.length > 0
      ? db
          .prepare(
            `SELECT p.id, p.page_id, p.likes, p.followers, p.views, p.post_interactions, p.page_access_token, a.mode
             FROM pages p JOIN accounts a ON p.account_id = a.id
             WHERE p.id IN (${pageDbIds.map(() => '?').join(',')})`
          )
          .all(...pageDbIds)
      : db
          .prepare(
            `SELECT p.id, p.page_id, p.likes, p.followers, p.views, p.post_interactions, p.page_access_token, a.mode
             FROM pages p JOIN accounts a ON p.account_id = a.id`
          )
          .all()
  ) as Array<{
    id: string;
    page_id: string;
    likes: number;
    followers: number;
    views: number;
    post_interactions: number;
    page_access_token: string;
    mode: string;
  }>;

  let capturedCount = 0;
  for (const pg of pages) {
    let likes = pg.likes;
    let followers = pg.followers;
    let views = pg.views;
    const postInteractions = pg.post_interactions;

    if (pg.mode === 'graph_api' && pg.page_access_token.trim()) {
      const insights = await fetchPageInsightsFromGraph(pg.page_id, pg.page_access_token, version);
      if (insights.ok && insights.metrics) {
        if (insights.metrics.followers !== undefined) followers = insights.metrics.followers;
        if (insights.metrics.views !== undefined) views = insights.metrics.views;
        db.prepare('UPDATE pages SET followers = ?, views = ?, last_scanned_at = ? WHERE id = ?').run(
          followers,
          views,
          new Date().toISOString(),
          pg.id
        );
      }
    }

    upsertPageMetricSnapshot(db, pg.id, { likes, followers, views, postInteractions }, dateKey);
    capturedCount += 1;
  }

  return { capturedCount, dateKey };
}
