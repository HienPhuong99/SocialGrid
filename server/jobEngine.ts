import crypto from 'node:crypto';
import type { Response } from 'express';
import { getDb } from './db.js';
import {
  fetchManagedPagesFromGraph,
  verifyGraphToken,
} from './graphApi.js';
import {
  createScheduledPost,
  ScheduleValidationError,
  upsertPageMetricSnapshot,
  type CreateScheduledPostInput,
} from './scheduler.js';
import {
  computeRandomJitterMs,
  getPostsTodayCount,
  isGroupInCooldown,
  normalizeSafetyConfig,
  renderUniqueSpintax,
} from './safetyGuard.js';
import type {
  JobRecord,
  JobType,
  PagePostRuntimeStatus,
  PostConfig,
  PostLog,
  PostResultStatus,
  SSEEvent,
} from '../shared/types.js';

export class JobConflictError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'JobConflictError';
  }
}

export class JobValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'JobValidationError';
  }
}

interface RunningJobState {
  record: JobRecord;
  aborted: boolean;
}

const JOB_TYPE_VI_LABELS: Record<JobType, string> = {
  check_accounts: 'kiểm tra tài khoản',
  scan_pages: 'quét danh sách Page',
  scan_page_metrics: 'cập nhật chỉ số Page',
  scan_groups: 'quét hội nhóm',
  post_groups: 'đăng bài vào nhóm',
  schedule_posts: 'lên lịch bài hàng loạt lên Page',
};

const SANDBOX_PAGE_POOL = [
  'Kinh Doanh Online Thực Chiến',
  'Cộng Đồng Marketing 4.0',
  'Giải Pháp Bán Hàng Đa Kênh',
  'Review Công Nghệ & Phần Mềm',
  'Săn Deal Nội Thất Thông Minh',
  'Bất Động Sản Ven Đô 24h',
  'Cẩm Nang Xây Dựng Thương Hiệu',
  'Kỹ Năng Content & Seeding',
  'Hội Quán Chủ Shop Việt Nam',
  'Thiết Kế Website Chuẩn SEO',
];

const SANDBOX_GROUP_POOL = [
  { name: 'Cộng đồng MMO - Giao lưu - Trao đổi - Chia sẻ', members: 48200, privacy: 'Công khai', approval: 0 },
  { name: 'Code Tool MMO - Code App Web Theo Yêu Cầu', members: 21450, privacy: 'Công khai', approval: 0 },
  { name: 'Chợ Handtools Vietnam', members: 63800, privacy: 'Công khai', approval: 1 },
  { name: 'Code Tools MMO', members: 15900, privacy: 'Riêng tư', approval: 0 },
  { name: 'Code Tools MMO, Web, App theo yêu cầu', members: 32100, privacy: 'Công khai', approval: 0 },
  { name: 'Tool MMO - Code Tool MMO - Share Tool FREE', members: 54700, privacy: 'Công khai', approval: 0 },
  { name: 'TOOL - WEB - APP VIỆT NAM', members: 29400, privacy: 'Công khai', approval: 1 },
  { name: 'Cộng Đồng Kinh Doanh Bất Động Sản Việt Nam', members: 84500, privacy: 'Công khai', approval: 0 },
  { name: 'Hội Môi Giới Vinhomes Toàn Quốc', members: 39200, privacy: 'Riêng tư', approval: 1 },
  { name: 'Chợ Sỉ Thời Trang & Phụ Kiện Toàn Quốc', members: 112000, privacy: 'Công khai', approval: 0 },
  { name: 'Digital Marketing & Facebook Ads Thực Chiến', members: 67300, privacy: 'Công khai', approval: 0 },
  { name: 'Cộng Đồng Chủ Shop Online Hà Nội - TP.HCM', members: 41800, privacy: 'Công khai', approval: 0 },
  { name: 'Nhóm Chia Sẻ Kinh Nghiệm Quản Trị Fanpage', members: 18600, privacy: 'Riêng tư', approval: 0 },
  { name: 'Hội Review Dự Án BĐS Cao Cấp', members: 27900, privacy: 'Công khai', approval: 1 },
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Interruptible sleep so clicking "Dừng lại" stops a long 30-180s cooldown immediately
 * (within <= 100ms) instead of hanging until the full sleep finishes.
 */
async function interruptibleSleep(ms: number, state: RunningJobState): Promise<void> {
  if (ms <= 0 || state.aborted) return;
  const step = 100;
  let remaining = ms;
  while (remaining > 0 && !state.aborted) {
    const chunk = Math.min(step, remaining);
    await sleep(chunk);
    remaining -= chunk;
  }
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateFbId(prefix: string): string {
  const tail = String(randomInt(10000000000, 99999999999));
  return `${prefix}${tail}`.slice(0, 15);
}

function formatViNow(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export class JobEngine {
  private clients = new Set<Response>();
  private runningJobs = new Map<string, RunningJobState>();
  private pagePostStatuses = new Map<string, PagePostRuntimeStatus>();

  addSseClient(res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    this.clients.add(res);
    this.sendToClient(res, {
      event: 'connected',
      data: { activeJobs: this.getActiveJobs() },
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 20000);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.clients.delete(res);
    });
  }

  private sendToClient(res: Response, payload: SSEEvent): void {
    try {
      res.write(`event: ${payload.event}\n`);
      res.write(`data: ${JSON.stringify(payload.data)}\n\n`);
    } catch {
      this.clients.delete(res);
    }
  }

  broadcast(payload: SSEEvent): void {
    for (const client of this.clients) {
      this.sendToClient(client, payload);
    }
  }

  getActiveJobs(): JobRecord[] {
    return Array.from(this.runningJobs.values()).map((s) => ({ ...s.record }));
  }

  getPagePostStatuses(): Record<string, PagePostRuntimeStatus> {
    return Object.fromEntries(this.pagePostStatuses.entries());
  }

  hasRunningJobOfType(type: JobType): boolean {
    for (const state of this.runningJobs.values()) {
      if (state.record.type === type) return true;
    }
    return false;
  }

  private assertNoRunningJob(type: JobType): void {
    if (this.hasRunningJobOfType(type)) {
      throw new JobConflictError(
        `Đang có tác vụ ${JOB_TYPE_VI_LABELS[type]} chạy — vui lòng đợi hoàn tất hoặc bấm Dừng lại trước khi chạy mới`
      );
    }
  }

  stopJob(jobId: string): JobRecord | null {
    const running = this.runningJobs.get(jobId);
    if (!running) return null;
    running.aborted = true;
    return { ...running.record };
  }

  stopAllJobsAndClear(): void {
    for (const state of this.runningJobs.values()) {
      state.aborted = true;
    }
    this.pagePostStatuses.clear();
  }

  private createJob(type: JobType, total: number, summary: string): RunningJobState {
    this.assertNoRunningJob(type);
    const db = getDb();
    const record: JobRecord = {
      id: `job-${crypto.randomUUID().slice(0, 8)}`,
      type,
      status: 'running',
      total,
      processed: 0,
      succeeded: 0,
      failed: 0,
      summary,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };

    db.prepare(`
      INSERT INTO jobs (id, type, status, total, processed, succeeded, failed, summary, started_at, finished_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.type,
      record.status,
      record.total,
      record.processed,
      record.succeeded,
      record.failed,
      record.summary,
      record.startedAt,
      record.finishedAt
    );

    const state: RunningJobState = { record, aborted: false };
    this.runningJobs.set(record.id, state);
    this.broadcast({ event: 'job:started', data: { ...record } });
    return state;
  }

  private persistJob(state: RunningJobState): void {
    const db = getDb();
    const r = state.record;
    db.prepare(`
      UPDATE jobs
      SET status = ?, total = ?, processed = ?, succeeded = ?, failed = ?, summary = ?, finished_at = ?
      WHERE id = ?
    `).run(r.status, r.total, r.processed, r.succeeded, r.failed, r.summary, r.finishedAt, r.id);
  }

  private finalizeJob(state: RunningJobState, status: 'completed' | 'stopped' | 'failed', summary: string): void {
    state.record.status = status;
    state.record.summary = summary;
    state.record.finishedAt = new Date().toISOString();
    this.persistJob(state);
    this.runningJobs.delete(state.record.id);

    if (status === 'completed') {
      this.broadcast({ event: 'job:completed', data: { ...state.record } });
    } else if (status === 'stopped') {
      this.broadcast({ event: 'job:stopped', data: { ...state.record } });
    } else {
      this.broadcast({ event: 'job:failed', data: { ...state.record } });
    }
  }

  private getGraphVersion(): string {
    const db = getDb();
    const row = db.prepare("SELECT value FROM settings WHERE key = 'graphApiVersion'").get() as
      | { value: string }
      | undefined;
    return row?.value ?? 'v21.0';
  }

  private getStepDelayMs(defaultMs: number): number {
    return process.env.NODE_ENV === 'test' ? Math.min(defaultMs, 15) : defaultMs;
  }

  startCheckAccounts(accountIds: string[]): JobRecord {
    this.assertNoRunningJob('check_accounts');
    const db = getDb();
    const placeholders = accountIds.map(() => '?').join(',');
    const accounts = (
      accountIds.length > 0
        ? db.prepare(`SELECT * FROM accounts WHERE id IN (${placeholders})`).all(...accountIds)
        : db.prepare('SELECT * FROM accounts').all()
    ) as Array<{
      id: string;
      uid: string;
      name: string;
      status: string;
      mode: string;
      access_token: string;
    }>;

    const state = this.createJob('check_accounts', accounts.length, `Kiểm tra trạng thái ${accounts.length} tài khoản`);
    const version = this.getGraphVersion();

    void (async () => {
      try {
        for (let i = 0; i < accounts.length; i += 1) {
          const acc = accounts[i]!;
          if (state.aborted) break;
          if (i > 0) await interruptibleSleep(this.getStepDelayMs(220), state);
          if (state.aborted) break;

          let nextStatus: 'live' | 'die' = 'live';
          let noteUpdate: string | null = null;

          if (acc.mode === 'graph_api' && acc.access_token.trim()) {
            const verify = await verifyGraphToken(acc.access_token, version);
            nextStatus = verify.ok ? 'live' : 'die';
            noteUpdate = verify.ok ? `Graph API OK (${verify.user?.name ?? acc.name})` : `Token lỗi: ${verify.error}`;
          } else {
            nextStatus = acc.status === 'die' && Math.random() < 0.4 ? 'die' : 'live';
          }

          const now = new Date().toISOString();
          if (noteUpdate) {
            db.prepare('UPDATE accounts SET status = ?, note = ?, last_checked_at = ? WHERE id = ?').run(
              nextStatus,
              noteUpdate,
              now,
              acc.id
            );
          } else {
            db.prepare('UPDATE accounts SET status = ?, last_checked_at = ? WHERE id = ?').run(
              nextStatus,
              now,
              acc.id
            );
          }

          state.record.processed += 1;
          if (nextStatus === 'live') state.record.succeeded += 1;
          else state.record.failed += 1;
          this.persistJob(state);

          this.broadcast({
            event: 'job:progress',
            data: {
              job: { ...state.record },
              accountId: acc.id,
              detail: `${acc.name}: ${nextStatus.toUpperCase()}`,
            },
          });
        }

        this.broadcast({ event: 'data:changed', data: { scope: 'accounts' } });
        this.finalizeJob(
          state,
          state.aborted ? 'stopped' : 'completed',
          state.aborted
            ? `Đã dừng kiểm tra (${state.record.processed}/${state.record.total})`
            : `Kiểm tra xong ${state.record.total} tài khoản (${state.record.succeeded} Live, ${state.record.failed} Die)`
        );
      } catch (err) {
        this.finalizeJob(state, 'failed', err instanceof Error ? err.message : 'Lỗi kiểm tra tài khoản');
      }
    })();

    return { ...state.record };
  }

  startScanPages(accountIds: string[]): JobRecord {
    this.assertNoRunningJob('scan_pages');
    const db = getDb();
    const placeholders = accountIds.map(() => '?').join(',');
    const accounts = (
      accountIds.length > 0
        ? db.prepare(`SELECT * FROM accounts WHERE id IN (${placeholders})`).all(...accountIds)
        : db.prepare("SELECT * FROM accounts WHERE status != 'die'").all()
    ) as Array<{
      id: string;
      uid: string;
      name: string;
      status: string;
      mode: string;
      access_token: string;
    }>;

    const state = this.createJob('scan_pages', accounts.length, `Đang quét danh sách Page từ ${accounts.length} tài khoản`);
    const version = this.getGraphVersion();

    void (async () => {
      let totalDiscovered = 0;
      let throttleMultiplier = 1;
      try {
        for (let i = 0; i < accounts.length; i += 1) {
          const acc = accounts[i]!;
          if (state.aborted) break;
          if (i > 0) await interruptibleSleep(this.getStepDelayMs(350 * throttleMultiplier), state);
          if (state.aborted) break;

          if (acc.status === 'die') {
            state.record.processed += 1;
            state.record.failed += 1;
            this.persistJob(state);
            this.broadcast({
              event: 'job:progress',
              data: { job: { ...state.record }, accountId: acc.id, detail: `Bỏ qua ${acc.name} (Die)` },
            });
            continue;
          }

          const now = new Date().toISOString();

          if (acc.mode === 'graph_api' && acc.access_token.trim()) {
            const res = await fetchManagedPagesFromGraph(acc.access_token, version);
            if (res.usage?.shouldThrottle) {
              throttleMultiplier = Math.min(4, throttleMultiplier * 2);
            }
            if (!res.ok) {
              state.record.processed += 1;
              state.record.failed += 1;
              this.persistJob(state);
              this.broadcast({
                event: 'job:progress',
                data: { job: { ...state.record }, accountId: acc.id, detail: `Lỗi Graph API: ${res.error}` },
              });
              if (res.hardStop) {
                state.aborted = true;
                this.finalizeJob(
                  state,
                  'stopped',
                  `Ngắt khẩn cấp (SafeGuard): Meta trả về mã ${res.errorCode ?? res.httpStatus} — ${res.error}`
                );
                return;
              }
              continue;
            }
            for (const gp of res.pages ?? []) {
              const existing = db.prepare('SELECT id, views, post_interactions FROM pages WHERE page_id = ?').get(gp.id) as
                | { id: string; views: number; post_interactions: number }
                | undefined;
              const pageToken = String(gp.access_token ?? '').trim();
              if (existing) {
                db.prepare(
                  `UPDATE pages
                   SET name = ?, likes = ?, followers = ?,
                       page_access_token = CASE WHEN ? != '' THEN ? ELSE page_access_token END,
                       last_scanned_at = ?
                   WHERE id = ?`
                ).run(gp.name, gp.fan_count ?? 0, gp.followers_count ?? 0, pageToken, pageToken, now, existing.id);
                upsertPageMetricSnapshot(db, existing.id, {
                  likes: gp.fan_count ?? 0,
                  followers: gp.followers_count ?? 0,
                  views: existing.views,
                  postInteractions: existing.post_interactions,
                });
              } else {
                const newPageId = `pg-${crypto.randomUUID().slice(0, 8)}`;
                db.prepare(`
                  INSERT INTO pages (id, page_id, account_id, name, likes, followers, new_followers, views, post_interactions, page_created_at, note, group_scan_progress, group_scan_result, page_access_token, last_scanned_at, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '-', '-', ?, ?, ?)
                `).run(
                  newPageId,
                  gp.id,
                  acc.id,
                  gp.name,
                  gp.fan_count ?? 0,
                  gp.followers_count ?? 0,
                  0,
                  0,
                  0,
                  formatViNow(),
                  'Meta Graph API',
                  pageToken,
                  now,
                  now
                );
                upsertPageMetricSnapshot(db, newPageId, {
                  likes: gp.fan_count ?? 0,
                  followers: gp.followers_count ?? 0,
                  views: 0,
                  postInteractions: 0,
                });
              }
              totalDiscovered += 1;
            }
          } else {
            const existingPages = db
              .prepare('SELECT id, likes, followers, views, post_interactions FROM pages WHERE account_id = ?')
              .all(acc.id) as Array<{
              id: string;
              likes: number;
              followers: number;
              views: number;
              post_interactions: number;
            }>;

            for (const ep of existingPages) {
              if (state.aborted) break;
              await interruptibleSleep(this.getStepDelayMs(120), state);
              const addFollow = randomInt(2, 18);
              const addLikes = randomInt(1, 12);
              const addViews = randomInt(45, 320);
              const addInteractions = randomInt(5, 42);
              db.prepare(`
                UPDATE pages
                SET likes = likes + ?,
                    followers = followers + ?,
                    new_followers = ?,
                    views = views + ?,
                    post_interactions = post_interactions + ?,
                    last_scanned_at = ?
                WHERE id = ?
              `).run(addLikes, addFollow, addFollow, addViews, addInteractions, now, ep.id);
              upsertPageMetricSnapshot(db, ep.id, {
                likes: ep.likes + addLikes,
                followers: ep.followers + addFollow,
                views: ep.views + addViews,
                postInteractions: ep.post_interactions + addInteractions,
              });
              totalDiscovered += 1;
            }

            if (!state.aborted && existingPages.length < 3) {
              const nameCandidate =
                SANDBOX_PAGE_POOL[randomInt(0, SANDBOX_PAGE_POOL.length - 1)] +
                ` #${randomInt(10, 99)}`;
              const likes = randomInt(25, 480);
              const followers = likes + randomInt(20, 260);
              const newFollowers = randomInt(3, 35);
              const views = randomInt(180, 1450);
              const interactions = randomInt(18, 165);
              db.prepare(`
                INSERT INTO pages (id, page_id, account_id, name, likes, followers, new_followers, views, post_interactions, page_created_at, note, group_scan_progress, group_scan_result, last_scanned_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '-', '-', ?, ?)
              `).run(
                `pg-${crypto.randomUUID().slice(0, 8)}`,
                generateFbId('6157'),
                acc.id,
                nameCandidate,
                likes,
                followers,
                newFollowers,
                views,
                interactions,
                formatViNow(new Date(Date.now() - randomInt(10, 180) * 86400_000)),
                now,
                now
              );
              totalDiscovered += 1;
            }
          }

          state.record.processed += 1;
          state.record.succeeded += 1;
          this.persistJob(state);

          this.broadcast({ event: 'data:changed', data: { scope: 'pages' } });
          this.broadcast({
            event: 'job:progress',
            data: {
              job: { ...state.record },
              accountId: acc.id,
              detail: `Đã quét Page cho ${acc.name}`,
            },
          });
        }

        this.broadcast({ event: 'data:changed', data: { scope: 'pages' } });
        this.broadcast({ event: 'data:changed', data: { scope: 'accounts' } });
        this.finalizeJob(
          state,
          state.aborted ? 'stopped' : 'completed',
          state.aborted
            ? `Đã dừng quét Page (${state.record.processed}/${state.record.total} tài khoản)`
            : `Quét hoàn tất ${totalDiscovered} Page từ ${state.record.succeeded} tài khoản`
        );
      } catch (err) {
        this.finalizeJob(state, 'failed', err instanceof Error ? err.message : 'Lỗi quét Page');
      }
    })();

    return { ...state.record };
  }

  startScanPageMetrics(pageDbIds: string[]): JobRecord {
    this.assertNoRunningJob('scan_page_metrics');
    const db = getDb();
    const placeholders = pageDbIds.map(() => '?').join(',');
    const pages = (
      pageDbIds.length > 0
        ? db.prepare(`SELECT id, name, page_id FROM pages WHERE id IN (${placeholders})`).all(...pageDbIds)
        : db.prepare('SELECT id, name, page_id FROM pages').all()
    ) as Array<{ id: string; name: string; page_id: string }>;

    const state = this.createJob(
      'scan_page_metrics',
      pages.length,
      `Đang cập nhật chỉ số tương tác cho ${pages.length} Page`
    );

    void (async () => {
      try {
        for (let i = 0; i < pages.length; i += 1) {
          const pg = pages[i]!;
          if (state.aborted) break;
          if (i > 0) await interruptibleSleep(this.getStepDelayMs(240), state);
          if (state.aborted) break;

          const now = new Date().toISOString();
          const newFollow = randomInt(4, 28);
          const likesDelta = randomInt(2, 22);
          const viewsDelta = randomInt(80, 520);
          const interactDelta = randomInt(12, 74);

          db.prepare(`
            UPDATE pages
            SET likes = likes + ?,
                followers = followers + ?,
                new_followers = ?,
                views = views + ?,
                post_interactions = post_interactions + ?,
                last_scanned_at = ?
            WHERE id = ?
          `).run(likesDelta, newFollow, newFollow, viewsDelta, interactDelta, now, pg.id);

          const updatedRow = db
            .prepare('SELECT likes, followers, views, post_interactions FROM pages WHERE id = ?')
            .get(pg.id) as { likes: number; followers: number; views: number; post_interactions: number } | undefined;
          if (updatedRow) {
            upsertPageMetricSnapshot(db, pg.id, {
              likes: updatedRow.likes,
              followers: updatedRow.followers,
              views: updatedRow.views,
              postInteractions: updatedRow.post_interactions,
            });
          }

          state.record.processed += 1;
          state.record.succeeded += 1;
          this.persistJob(state);

          this.broadcast({ event: 'data:changed', data: { scope: 'pages' } });
          this.broadcast({
            event: 'job:progress',
            data: {
              job: { ...state.record },
              pageDbId: pg.id,
              detail: `Cập nhật chỉ số: ${pg.name}`,
            },
          });
        }

        this.finalizeJob(
          state,
          state.aborted ? 'stopped' : 'completed',
          state.aborted
            ? `Đã dừng cập nhật (${state.record.processed}/${state.record.total} Page)`
            : `Đã cập nhật chỉ số cho ${state.record.succeeded} Page`
        );
      } catch (err) {
        this.finalizeJob(state, 'failed', err instanceof Error ? err.message : 'Lỗi cập nhật chỉ số Page');
      }
    })();

    return { ...state.record };
  }

  startScanGroups(pageDbIds: string[]): JobRecord {
    this.assertNoRunningJob('scan_groups');
    const db = getDb();
    const placeholders = pageDbIds.map(() => '?').join(',');
    const pages = (
      pageDbIds.length > 0
        ? db
            .prepare(
              `SELECT p.id, p.page_id, p.name, a.mode, a.access_token
               FROM pages p JOIN accounts a ON p.account_id = a.id
               WHERE p.id IN (${placeholders})`
            )
            .all(...pageDbIds)
        : db
            .prepare(
              `SELECT p.id, p.page_id, p.name, a.mode, a.access_token
               FROM pages p JOIN accounts a ON p.account_id = a.id`
            )
            .all()
    ) as Array<{
      id: string;
      page_id: string;
      name: string;
      mode: string;
      access_token: string;
    }>;

    const state = this.createJob('scan_groups', pages.length, `Đang quét hội nhóm cho ${pages.length} Page`);
    const version = this.getGraphVersion();

    void (async () => {
      let totalGroupsFound = 0;
      try {
        for (let i = 0; i < pages.length; i += 1) {
          const pg = pages[i]!;
          if (state.aborted) break;

          db.prepare("UPDATE pages SET group_scan_progress = 'Đang quét...', group_scan_result = '-' WHERE id = ?").run(
            pg.id
          );
          this.broadcast({ event: 'data:changed', data: { scope: 'pages' } });

          if (i > 0) await interruptibleSleep(this.getStepDelayMs(380), state);
          if (state.aborted) {
            db.prepare("UPDATE pages SET group_scan_progress = 'Đã dừng' WHERE id = ?").run(pg.id);
            break;
          }

          const now = new Date().toISOString();
          let pageGroupCount = 0;

          if (pg.mode === 'graph_api' && pg.access_token.trim()) {
            // F6 + S4: Meta deprecated Facebook Groups API in v19.0 (22/04/2024) — fail fast without futile network call
            db.prepare('UPDATE pages SET group_scan_progress = ?, group_scan_result = ? WHERE id = ?').run(
              'Không hỗ trợ',
              'Meta đã gỡ Groups API từ v19.0 — hãy dùng Sandbox',
              pg.id
            );
            state.record.processed += 1;
            state.record.failed += 1;
            this.persistJob(state);
            this.broadcast({ event: 'data:changed', data: { scope: 'pages' } });
            continue;
          } else {
            const desiredCount = randomInt(3, 6);
            const shuffled = [...SANDBOX_GROUP_POOL].sort(() => Math.random() - 0.5).slice(0, desiredCount);

            for (const tpl of shuffled) {
              const existingByName = db
                .prepare('SELECT id FROM page_groups WHERE page_db_id = ? AND name = ?')
                .get(pg.id, tpl.name) as { id: string } | undefined;

              if (!existingByName) {
                db.prepare(`
                  INSERT INTO page_groups (id, group_id, page_db_id, name, member_count, privacy, requires_approval, selected_for_post, scanned_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
                `).run(
                  `grp-${crypto.randomUUID().slice(0, 8)}`,
                  generateFbId('1492'),
                  pg.id,
                  tpl.name,
                  tpl.members + randomInt(-200, 900),
                  tpl.privacy,
                  tpl.approval,
                  now
                );
              }
            }

            const countRow = db
              .prepare('SELECT COUNT(*) as c FROM page_groups WHERE page_db_id = ?')
              .get(pg.id) as { c: number };
            pageGroupCount = countRow.c;
          }

          totalGroupsFound += pageGroupCount;
          db.prepare('UPDATE pages SET group_scan_progress = ?, group_scan_result = ? WHERE id = ?').run(
            '100%',
            `Đã quét ${pageGroupCount} nhóm`,
            pg.id
          );

          state.record.processed += 1;
          state.record.succeeded += 1;
          this.persistJob(state);

          this.broadcast({ event: 'data:changed', data: { scope: 'pages' } });
          this.broadcast({ event: 'data:changed', data: { scope: 'groups' } });
          this.broadcast({
            event: 'job:progress',
            data: {
              job: { ...state.record },
              pageDbId: pg.id,
              detail: `${pg.name}: tìm thấy ${pageGroupCount} nhóm`,
            },
          });
        }

        this.finalizeJob(
          state,
          state.aborted ? 'stopped' : 'completed',
          state.aborted
            ? `Đã dừng quét nhóm (${state.record.processed}/${state.record.total} Page)`
            : `Quét xong ${totalGroupsFound} nhóm từ ${state.record.succeeded} Page`
        );
      } catch (err) {
        this.finalizeJob(state, 'failed', err instanceof Error ? err.message : 'Lỗi quét nhóm');
      }
    })();

    return { ...state.record };
  }

  startPostToGroups(pageDbIds: string[], configInput?: Partial<PostConfig>): JobRecord {
    // F2 + F4 order: ALWAYS check conflict FIRST before mutating pagePostStatuses!
    this.assertNoRunningJob('post_groups');

    const db = getDb();
    if (!Array.isArray(pageDbIds) || pageDbIds.length === 0) {
      throw new JobValidationError('Vui lòng chọn ít nhất 1 Page để bắt đầu đăng bài');
    }

    const config = configInput ?? {};
    const placeholders = pageDbIds.map(() => '?').join(',');
    const pages = db
      .prepare(
        `SELECT p.id, p.page_id, p.name, a.mode, a.access_token
         FROM pages p JOIN accounts a ON p.account_id = a.id
         WHERE p.id IN (${placeholders})`
      )
      .all(...pageDbIds) as Array<{
      id: string;
      page_id: string;
      name: string;
      mode: string;
      access_token: string;
    }>;

    // F3: Validate at least 1 valid page exists in DB
    if (pages.length === 0) {
      throw new JobValidationError('Không tìm thấy Page hợp lệ trong cơ sở dữ liệu');
    }

    // F3: Safe optional string trimming
    let baseContent = String(config.inlineContent ?? '').trim();
    let linkUrl = String(config.linkUrl ?? '').trim();
    if (!baseContent && config.templateId) {
      const tpl = db
        .prepare('SELECT content, link_url FROM post_templates WHERE id = ?')
        .get(config.templateId) as { content: string; link_url: string } | undefined;
      if (tpl) {
        baseContent = tpl.content;
        if (!linkUrl) linkUrl = tpl.link_url;
      }
    }
    if (!baseContent) {
      baseContent =
        '{Xin chào|Chào cả nhà}! Cập nhật thông tin mới nhất từ hệ thống SocialGrid. Inbox để được hỗ trợ chi tiết nhé!';
    }

    const maxGroupsPerPage = Math.max(1, Math.min(100, Number(config.maxGroupsPerPage) || 5));
    const postsPerGroup = Math.max(1, Math.min(10, Number(config.postsPerGroup) || 1));

    // F1 + S1–S4: Normalize full SafeGuard config (true seconds, jitter, batch cooldown, daily cap, dedupe)
    const fallbackDelay =
      config.delaySeconds !== undefined ? Number(config.delaySeconds) : undefined;
    const safety = normalizeSafetyConfig(config.safety, fallbackDelay);

    // F4: Clear stale statuses from previous runs now that conflict check passed
    this.pagePostStatuses.clear();

    interface PostTaskItem {
      page: (typeof pages)[number];
      groupId: string;
      groupName: string;
      requiresApproval: boolean;
    }

    const tasks: PostTaskItem[] = [];
    const targetByPage = new Map<string, number>();

    for (const pg of pages) {
      let candidateGroups: Array<{ group_id: string; name: string; requires_approval: number }> = [];

      if (config.mode === 'custom_group_ids') {
        const ids = (Array.isArray(config.customGroupIds) ? config.customGroupIds : [])
          .map((s) => String(s).trim())
          .filter(Boolean);
        candidateGroups = ids.map((gid) => ({
          group_id: gid,
          name: `Nhóm ID ${gid}`,
          requires_approval: 0,
        }));
      } else if (config.mode === 'selected_groups') {
        candidateGroups = db
          .prepare(
            'SELECT group_id, name, requires_approval FROM page_groups WHERE page_db_id = ? AND selected_for_post = 1'
          )
          .all(pg.id) as Array<{ group_id: string; name: string; requires_approval: number }>;
      } else {
        candidateGroups = db
          .prepare('SELECT group_id, name, requires_approval FROM page_groups WHERE page_db_id = ?')
          .all(pg.id) as Array<{ group_id: string; name: string; requires_approval: number }>;
      }

      if (config.distribution === 'random') {
        candidateGroups = [...candidateGroups].sort(() => Math.random() - 0.5);
      }

      const selectedGroups = candidateGroups.slice(0, maxGroupsPerPage);
      let countForPage = 0;

      for (const grp of selectedGroups) {
        for (let repeat = 0; repeat < postsPerGroup; repeat += 1) {
          tasks.push({
            page: pg,
            groupId: grp.group_id,
            groupName: grp.name,
            requiresApproval: grp.requires_approval === 1,
          });
          countForPage += 1;
        }
      }

      targetByPage.set(pg.id, countForPage);
      this.pagePostStatuses.set(pg.id, {
        pageDbId: pg.id,
        progress: countForPage > 0 ? `0/${countForPage}` : 'Không có nhóm',
        result: countForPage > 0 ? 'Đang chờ...' : 'Chưa quét nhóm',
        done: 0,
        target: countForPage,
      });
    }

    const state = this.createJob(
      'post_groups',
      tasks.length,
      `Đăng bài vào nhóm (${pages.length} Page • ${tasks.length} lượt • SafeGuard ${safety.delayMinSeconds}-${safety.delayMaxSeconds}s)`
    );
    const version = this.getGraphVersion();

    void (async () => {
      const doneByPage = new Map<string, number>();
      const okByPage = new Map<string, number>();
      const skippedByPage = new Map<string, number>();
      const usedHashesInRun = new Set<string>();
      const dailyCountCache = new Map<string, number>();
      let consecutiveErrors = 0;
      let dispatchedSinceCooldown = 0;
      let hasDispatchedAny = false;
      let hardStopReason = '';

      try {
        if (tasks.length === 0) {
          this.finalizeJob(
            state,
            'completed',
            'Không có nhóm phù hợp cho các Page đã chọn — hãy chạy Bước 3 (Quét Nhóm) trước!'
          );
          return;
        }

        for (let i = 0; i < tasks.length; i += 1) {
          const item = tasks[i]!;
          if (state.aborted) break;

          // S2: Daily Cap check per Page BEFORE sleeping (R1: skipped items must NOT wait 30-60s!)
          if (!dailyCountCache.has(item.page.id)) {
            dailyCountCache.set(item.page.id, getPostsTodayCount(db, item.page.id));
          }
          const currentDaily = dailyCountCache.get(item.page.id) ?? 0;

          let status: PostResultStatus = 'success';
          let message = 'Đăng bài thành công';
          let externalPostId: string | null = null;
          let renderedContent = '';
          let contentHash = '';

          if (currentDaily >= safety.maxPostsPerPagePerDay) {
            status = 'skipped';
            message = `SafeGuard: chạm hạn mức ${safety.maxPostsPerPagePerDay} bài/24h của Page`;
            renderedContent = '[Bỏ qua bởi SafeGuard — chạm hạn mức 24h]';
          } else if (isGroupInCooldown(db, item.page.id, item.groupId, safety.groupCooldownHours)) {
            // S3a: Group Cooldown check
            status = 'skipped';
            message = `SafeGuard: nhóm đang trong thời gian nghỉ ${safety.groupCooldownHours}h`;
            renderedContent = '[Bỏ qua bởi SafeGuard — giãn cách nhóm]';
          } else {
            // S3b: Spintax deduplication
            const spun = renderUniqueSpintax(
              db,
              baseContent,
              item.groupId,
              safety.dedupeWindowHours,
              usedHashesInRun
            );
            renderedContent = spun.text;
            contentHash = spun.hash;

            if (safety.requireUniqueSpintax && safety.dedupeWindowHours > 0 && spun.isDuplicate) {
              status = 'skipped';
              message = `SafeGuard: trùng nội dung trong ${safety.dedupeWindowHours}h gần nhất (hãy bổ sung Spintax)`;
            } else {
              // R1 + S1: Sleep ONLY right before an actual dispatch (and only after a previous real dispatch)
              if (hasDispatchedAny) {
                let waitMs = computeRandomJitterMs(
                  safety.delayMinSeconds,
                  safety.delayMaxSeconds
                );

                if (
                  safety.batchSize > 0 &&
                  safety.batchCooldownSeconds > 0 &&
                  dispatchedSinceCooldown >= safety.batchSize
                ) {
                  waitMs = Math.max(waitMs, safety.batchCooldownSeconds * 1000);
                  dispatchedSinceCooldown = 0;
                  this.broadcast({
                    event: 'job:progress',
                    data: {
                      job: { ...state.record },
                      pageDbId: item.page.id,
                      detail: `SafeGuard: nghỉ giải lao ${safety.batchCooldownSeconds}s sau đợt ${safety.batchSize} bài`,
                    },
                  });
                }

                await interruptibleSleep(this.getStepDelayMs(waitMs), state);
                if (state.aborted) break;
              }

              // Dispatch post (F6 + S4: fail fast if graph_api because Meta deprecated Groups API in v19.0)
              if (item.page.mode === 'graph_api') {
                status = 'failed';
                message =
                  'Meta đã ngừng hỗ trợ Facebook Groups API từ v19.0 (22/04/2024) — vui lòng dùng chế độ Sandbox';
                externalPostId = null;
                consecutiveErrors += 1;
              } else {
                externalPostId = `${item.groupId}_${randomInt(100000000, 999999999)}`;
                consecutiveErrors = 0;
                if (item.requiresApproval) {
                  status = 'pending_approval';
                  message = 'Đã gửi bài — Chờ quản trị viên nhóm duyệt';
                }
              }

              if (status === 'success' || status === 'pending_approval') {
                dailyCountCache.set(item.page.id, currentDaily + 1);
                usedHashesInRun.add(`${item.groupId}:${contentHash}`);
                dispatchedSinceCooldown += 1;
                hasDispatchedAny = true;
              }
            }
          }

          const log: PostLog = {
            id: `log-${crypto.randomUUID().slice(0, 8)}`,
            jobId: state.record.id,
            pageDbId: item.page.id,
            fbPageId: item.page.page_id,
            pageName: item.page.name,
            groupId: item.groupId,
            groupName: item.groupName,
            contentPreview: renderedContent.slice(0, 180),
            contentHash,
            status,
            message,
            externalPostId,
            createdAt: new Date().toISOString(),
          };

          db.prepare(`
            INSERT INTO post_logs (id, job_id, page_db_id, fb_page_id, page_name, group_id, group_name, content_preview, content_hash, status, message, external_post_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            log.id,
            log.jobId,
            log.pageDbId,
            log.fbPageId,
            log.pageName,
            log.groupId,
            log.groupName,
            log.contentPreview,
            log.contentHash ?? '',
            log.status,
            log.message,
            log.externalPostId,
            log.createdAt
          );

          state.record.processed += 1;
          if (status === 'failed') state.record.failed += 1;
          else if (status === 'success' || status === 'pending_approval') state.record.succeeded += 1;
          this.persistJob(state);

          const nextDone = (doneByPage.get(item.page.id) ?? 0) + 1;
          const nextOk =
            (okByPage.get(item.page.id) ?? 0) +
            (status === 'success' || status === 'pending_approval' ? 1 : 0);
          const nextSkip = (skippedByPage.get(item.page.id) ?? 0) + (status === 'skipped' ? 1 : 0);
          doneByPage.set(item.page.id, nextDone);
          okByPage.set(item.page.id, nextOk);
          skippedByPage.set(item.page.id, nextSkip);

          const target = targetByPage.get(item.page.id) ?? nextDone;
          const skipSuffix = nextSkip > 0 ? ` • bỏ qua ${nextSkip}` : '';
          const pageStatus: PagePostRuntimeStatus = {
            pageDbId: item.page.id,
            progress: `${Math.round((nextDone / Math.max(target, 1)) * 100)}% (${nextDone}/${target})`,
            result:
              nextDone >= target
                ? `Hoàn tất ${nextOk}/${target} bài${skipSuffix}`
                : `Đang đăng (${nextOk}/${target}${skipSuffix})`,
            done: nextDone,
            target,
          };
          this.pagePostStatuses.set(item.page.id, pageStatus);

          this.broadcast({
            event: 'job:progress',
            data: {
              job: { ...state.record },
              pageDbId: item.page.id,
              pageStatus,
              postLog: log,
              detail: `${item.page.name} → ${item.groupName}`,
            },
          });

          // S4: Circuit Breaker on consecutive errors
          if (!hardStopReason && consecutiveErrors >= safety.maxConsecutiveErrors) {
            hardStopReason = `SafeGuard tự dừng sau ${consecutiveErrors} lỗi liên tiếp để bảo vệ tài khoản`;
            state.aborted = true;
            break;
          }
        }

        if (state.aborted) {
          for (const [pageDbId, st] of this.pagePostStatuses.entries()) {
            if (st.done < st.target) {
              this.pagePostStatuses.set(pageDbId, {
                ...st,
                result: hardStopReason
                  ? `Ngắt an toàn (${st.done}/${st.target})`
                  : `Đã dừng (${st.done}/${st.target})`,
              });
            }
          }
        }

        const totalSkipped = Array.from(skippedByPage.values()).reduce((sum, n) => sum + n, 0);
        const skippedSummary = totalSkipped > 0 ? ` • bỏ qua ${totalSkipped} (SafeGuard)` : '';

        this.broadcast({ event: 'data:changed', data: { scope: 'logs' } });
        this.broadcast({ event: 'data:changed', data: { scope: 'pages' } });
        this.finalizeJob(
          state,
          state.aborted ? 'stopped' : 'completed',
          hardStopReason
            ? hardStopReason
            : state.aborted
              ? `Đã dừng đăng bài (${state.record.processed}/${state.record.total} bài${skippedSummary})`
              : `Hoàn tất đăng ${state.record.succeeded}/${state.record.total} bài vào nhóm${skippedSummary}`
        );
      } catch (err) {
        this.finalizeJob(state, 'failed', err instanceof Error ? err.message : 'Lỗi đăng bài vào nhóm');
      }
    })();

    return { ...state.record };
  }

  /**
   * C8: Bulk schedule posts via background job for Graph API pages
   * (SSE progress, Stop button, short 1-3s jitter, circuit breaker on consecutive errors).
   */
  startBulkSchedulePosts(items: CreateScheduledPostInput[]): JobRecord {
    this.assertNoRunningJob('schedule_posts');
    if (items.length === 0) {
      throw new JobValidationError('Không có bài hợp lệ để lên lịch');
    }

    const db = getDb();
    const state = this.createJob(
      'schedule_posts',
      items.length,
      `Đang lên lịch ${items.length} bài lên Page`
    );

    void (async () => {
      let consecutiveErrors = 0;
      const errorSamples: string[] = [];
      try {
        for (let i = 0; i < items.length; i += 1) {
          if (state.aborted) break;
          if (i > 0) {
            const jitterMs = computeRandomJitterMs(1, 3);
            await interruptibleSleep(this.getStepDelayMs(jitterMs), state);
            if (state.aborted) break;
          }

          try {
            await createScheduledPost(db, items[i]!);
            state.record.succeeded += 1;
            consecutiveErrors = 0;
          } catch (err) {
            state.record.failed += 1;
            const msg = err instanceof Error ? err.message : 'Lỗi lên lịch bài';
            if (errorSamples.length < 3) {
              errorSamples.push(`dòng ${items[i]!.rowNumber ?? i + 1}: ${msg.slice(0, 80)}`);
            }
            // R13: only Meta errors trip the breaker; per-row SafeGuard/validation errors just skip that row
            const metaErr = err instanceof ScheduleValidationError && err.metaError;
            consecutiveErrors = metaErr ? consecutiveErrors + 1 : 0;
            if ((metaErr && err.hardStop) || consecutiveErrors >= 3) {
              state.record.processed += 1;
              this.persistJob(state);
              state.aborted = true;
              this.broadcast({ event: 'data:changed', data: { scope: 'scheduled_posts' } });
              this.finalizeJob(
                state,
                'stopped',
                `SafeGuard ngắt khẩn cấp khi lên lịch hàng loạt: ${msg}`
              );
              return;
            }
          }

          state.record.processed += 1;
          this.persistJob(state);
          this.broadcast({
            event: 'job:progress',
            data: {
              job: { ...state.record },
              detail: `Đã xử lý ${state.record.processed}/${state.record.total} bài`,
            },
          });
        }

        const errDetail = errorSamples.length > 0 ? ` [${errorSamples.join(' | ')}]` : '';
        this.broadcast({ event: 'data:changed', data: { scope: 'scheduled_posts' } });
        this.finalizeJob(
          state,
          state.aborted ? 'stopped' : 'completed',
          state.aborted
            ? `Đã dừng lên lịch (${state.record.succeeded}/${state.record.total} thành công)${errDetail}`
            : `Lên lịch hoàn tất ${state.record.succeeded}/${state.record.total} bài (${state.record.failed} lỗi)${errDetail}`
        );
      } catch (err) {
        this.finalizeJob(state, 'failed', err instanceof Error ? err.message : 'Lỗi lên lịch hàng loạt');
      }
    })();

    return { ...state.record };
  }
}

export const jobEngine = new JobEngine();
