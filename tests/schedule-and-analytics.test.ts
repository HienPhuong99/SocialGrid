import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { closeDatabase, getDb, initDatabase } from '../server/db.js';
import { seedDatabaseIfEmpty } from '../server/seed.js';
import { createApp } from '../server/app.js';
import { parseCsv, parseFlexibleDateTimeToIso } from '../server/csv.js';
import {
  getVnDateKey,
  runSchedulerTick,
  upsertPageMetricSnapshot,
  validateScheduledWindow,
} from '../server/scheduler.js';
import { buildUtmUrl } from '../shared/utm.js';

let server: Server;
let baseUrl = '';

async function apiJson<T>(path: string, init?: RequestInit): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

describe('Vòng 2 Unit Tests: CSV RFC-4180 (C7), UTM Builder (N3/C1), Schedule Window (C6)', () => {
  it('C7: parses UTF-8 BOM, semicolon Vietnamese Excel CSV, quotes, escaped quotes & embedded newlines', () => {
    const csv =
      '\uFEFFpage_id;scheduled_at;content;link_url\r\n' +
      '61576759921317;28/11/2026 09:30;"Xin chào, ""cả nhà""!\nDòng 2 có dấu ; bên trong";https://example.com\r\n';
    const rows = parseCsv(csv);
    expect(rows.length).toBe(2);
    expect(rows[0]).toEqual(['page_id', 'scheduled_at', 'content', 'link_url']);
    expect(rows[1]![0]).toBe('61576759921317');
    expect(rows[1]![1]).toBe('28/11/2026 09:30');
    expect(rows[1]![2]).toBe('Xin chào, "cả nhà"!\nDòng 2 có dấu ; bên trong');
    expect(rows[1]![3]).toBe('https://example.com');
  });

  it('C7: parses both DD/MM/YYYY HH:mm and YYYY-MM-DD HH:mm in VN timezone (UTC+7)', () => {
    const iso1 = parseFlexibleDateTimeToIso('28/11/2026 09:30');
    const iso2 = parseFlexibleDateTimeToIso('2026-11-28 09:30');
    expect(iso1).toBe('2026-11-28T02:30:00.000Z');
    expect(iso2).toBe('2026-11-28T02:30:00.000Z');
    expect(parseFlexibleDateTimeToIso('31/02/2026 09:00')).toBeNull();
  });

  it('N3 / C1: builds UTM URL cleanly preserving existing query params', () => {
    const out = buildUtmUrl('https://socialgrid.local/demo?ref=abc', {
      source: 'facebook',
      medium: 'page',
      campaign: 'tet_2027',
    });
    expect(out).toBe(
      'https://socialgrid.local/demo?ref=abc&utm_source=facebook&utm_medium=page&utm_campaign=tet_2027'
    );
  });

  it('C6: validates scheduled window strictly between +11 min and +30 days', () => {
    const now = Date.UTC(2026, 10, 26, 10, 0, 0);
    expect(validateScheduledWindow(new Date(now + 5 * 60_000).toISOString(), now).ok).toBe(false);
    expect(validateScheduledWindow(new Date(now + 10 * 60_000).toISOString(), now).ok).toBe(false);
    expect(validateScheduledWindow(new Date(now + 12 * 60_000).toISOString(), now).ok).toBe(true);
    expect(validateScheduledWindow(new Date(now + 31 * 86400_000).toISOString(), now).ok).toBe(false);
  });
});

describe('Vòng 2 Integration Tests: Scheduled Posts (N1-N3), Sandbox Tick (C5), Snapshots (N4/C9)', () => {
  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    const db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db, true);

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDatabase();
  });

  it('N1 + C4 + C6 + C3: enforces schedule window, per-Page VN-day cap & content dedupe', async () => {
    const pagesRes = await apiJson<{ items: Array<{ id: string; pageId: string; page_access_token?: string }> }>(
      '/api/pages'
    );
    const page = pagesRes.data.items[3]!;
    // C11: raw page_access_token must never leak on GET /api/pages
    expect(page.page_access_token).toBeUndefined();

    // Too soon (+5 min) -> 400
    const tooSoon = await apiJson<{ error: string }>('/api/scheduled-posts', {
      method: 'POST',
      body: JSON.stringify({
        pageDbId: page.id,
        content: 'Bài quá sớm',
        scheduledAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      }),
    });
    expect(tooSoon.status).toBe(400);

    // Valid future post (+3h) with cap=2
    const targetTime1 = new Date(Date.now() + 3 * 3600_000).toISOString();
    const ok1 = await apiJson<{ item: { id: string; status: string } }>('/api/scheduled-posts', {
      method: 'POST',
      body: JSON.stringify({
        pageDbId: page.id,
        content: 'Bài lên lịch hợp lệ số 1',
        linkUrl: buildUtmUrl('https://socialgrid.local/p1', { source: 'facebook', campaign: 'c1' }),
        scheduledAt: targetTime1,
        maxPostsPerDay: 2,
      }),
    });
    expect(ok1.status).toBe(201);
    expect(ok1.data.item.status).toBe('scheduled');

    // Duplicate content within 24h on same Page -> 400 (C3)
    const dup = await apiJson<{ error: string }>('/api/scheduled-posts', {
      method: 'POST',
      body: JSON.stringify({
        pageDbId: page.id,
        content: 'Bài lên lịch hợp lệ số 1',
        scheduledAt: new Date(Date.now() + 4 * 3600_000).toISOString(),
        maxPostsPerDay: 2,
      }),
    });
    expect(dup.status).toBe(400);
    expect(dup.data.error).toContain('trùng nội dung');

    // Second unique post on same day succeeds, third hits daily cap=2 (C4)
    const ok2 = await apiJson<{ item: { id: string } }>('/api/scheduled-posts', {
      method: 'POST',
      body: JSON.stringify({
        pageDbId: page.id,
        content: 'Bài lên lịch hợp lệ số 2',
        scheduledAt: new Date(Date.now() + 3 * 3600_000 + 60_000).toISOString(),
        maxPostsPerDay: 2,
      }),
    });
    expect(ok2.status).toBe(201);

    const overCap = await apiJson<{ error: string }>('/api/scheduled-posts', {
      method: 'POST',
      body: JSON.stringify({
        pageDbId: page.id,
        content: 'Bài vượt trần số 3',
        scheduledAt: new Date(Date.now() + 3 * 3600_000 + 120_000).toISOString(),
        maxPostsPerDay: 2,
      }),
    });
    expect(overCap.status).toBe(400);
    expect(overCap.data.error).toContain('đạt trần');
  });

  it('C5: runSchedulerTick automatically publishes due Sandbox scheduled posts', async () => {
    const db = getDb();
    const pagesRes = await apiJson<{ items: Array<{ id: string }> }>('/api/pages');
    const pageId = pagesRes.data.items[4]!.id;

    // Create a post 20 min from now, then run tick with simulated future clock (+25 min)
    const scheduledIso = new Date(Date.now() + 20 * 60_000).toISOString();
    const created = await apiJson<{ item: { id: string } }>('/api/scheduled-posts', {
      method: 'POST',
      body: JSON.stringify({
        pageDbId: pageId,
        content: 'Bài test auto tick sandbox',
        scheduledAt: scheduledIso,
      }),
    });
    expect(created.status).toBe(201);

    const tickResult = await runSchedulerTick(db, Date.now() + 25 * 60_000);
    expect(tickResult.publishedCount).toBeGreaterThanOrEqual(1);

    const list = await apiJson<{ items: Array<{ id: string; status: string; publishedAt: string | null }> }>(
      '/api/scheduled-posts'
    );
    const updated = list.data.items.find((x) => x.id === created.data.item.id);
    expect(updated?.status).toBe('published');
    expect(updated?.publishedAt).toBeTruthy();
  });

  it('N2 / C7: imports bulk CSV with semicolon delimiter, saves valid rows & reports per-row errors', async () => {
    const futureDay = new Date(Date.now() + 5 * 86400_000 + 7 * 3600_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateVi = `${pad(futureDay.getUTCDate())}/${pad(futureDay.getUTCMonth() + 1)}/${futureDay.getUTCFullYear()} 10:15`;

    const csvText = [
      '\uFEFFpage_id;scheduled_at;content;link_url;utm_source;utm_campaign',
      `61576759921317;${dateVi};"Bài CSV hợp lệ có ; bên trong";https://socialgrid.local/a;facebook;bulk_test`,
      `page_khong_ton_tai;${dateVi};"Dòng lỗi page";;;`,
    ].join('\r\n');

    const res = await apiJson<{
      totalRows: number;
      createdCount: number;
      errors: Array<{ rowNumber: number; error: string }>;
    }>('/api/scheduled-posts/bulk-csv', {
      method: 'POST',
      body: JSON.stringify({ csvText }),
    });
    expect(res.status).toBe(200);
    expect(res.data.totalRows).toBe(2);
    expect(res.data.createdCount).toBe(1);
    expect(res.data.errors.length).toBe(1);
    expect(res.data.errors[0]!.rowNumber).toBe(3);
  });

  it('R9 + R10: typo page_id never falls back to default Page; SafeGuard errors report the real CSV line', async () => {
    const futureDay = new Date(Date.now() + 6 * 86400_000 + 7 * 3600_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateVi = `${pad(futureDay.getUTCDate())}/${pad(futureDay.getUTCMonth() + 1)}/${futureDay.getUTCFullYear()} 11:00`;
    const pagesRes = await apiJson<{ items: Array<{ id: string }> }>('/api/pages');

    const csvText = [
      'page_id,scheduled_at,content',
      `61576759921317,${dateVi},Bài R10 gốc`,
      `trang_go_nham,${dateVi},Bài gõ nhầm Page`,
      `61576759921317,${dateVi},Bài R10 gốc`,
    ].join('\n');

    const res = await apiJson<{ createdCount: number; errors: Array<{ rowNumber: number; error: string }> }>(
      '/api/scheduled-posts/bulk-csv',
      { method: 'POST', body: JSON.stringify({ csvText, defaultPageDbId: pagesRes.data.items[1]!.id }) }
    );
    expect(res.data.createdCount).toBe(1);
    expect(res.data.errors.map((e) => e.rowNumber).sort()).toEqual([3, 4]);
    expect(res.data.errors.find((e) => e.rowNumber === 4)!.error).toContain('trùng nội dung');
  });

  it('R14: graph_api post still unpublished 30 min after due is marked failed instead of polled forever', async () => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO accounts (id, uid, name, category_id, status, mode, access_token, note, created_at)
       VALUES ('acc-r14', 'uid-r14', 'R14', (SELECT id FROM categories LIMIT 1), 'live', 'graph_api', 'tok', '', ?)`
    ).run(now);
    db.prepare(
      `INSERT INTO pages (id, page_id, account_id, name, page_access_token, created_at)
       VALUES ('pg-r14', 'fb-r14', 'acc-r14', 'R14 Page', 'pagetok', ?)`
    ).run(now);
    const due = new Date(Date.now() - 31 * 60_000).toISOString();
    db.prepare(
      `INSERT INTO scheduled_posts (id, page_db_id, content, scheduled_at, status, external_post_id, created_at)
       VALUES ('sp-r14', 'pg-r14', 'x', ?, 'scheduled', 'fb-post-r14', ?)`
    ).run(due, now);

    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ is_published: false }))) as typeof fetch;
    try {
      await runSchedulerTick(db);
    } finally {
      globalThis.fetch = realFetch;
    }
    const row = db.prepare("SELECT status FROM scheduled_posts WHERE id = 'sp-r14'").get() as { status: string };
    expect(row.status).toBe('failed');
  });

  it('N4 / C9: upserts daily page_metric_snapshots without duplicating same-day rows', async () => {
    const db = getDb();
    const pagesRes = await apiJson<{ items: Array<{ id: string }> }>('/api/pages');
    const pageId = pagesRes.data.items[0]!.id;
    const todayKey = getVnDateKey();

    upsertPageMetricSnapshot(db, pageId, { likes: 200, followers: 350, views: 600, postInteractions: 95 }, todayKey);
    upsertPageMetricSnapshot(db, pageId, { likes: 210, followers: 360, views: 650, postInteractions: 105 }, todayKey);

    const countRow = db
      .prepare('SELECT COUNT(*) as c, views FROM page_metric_snapshots WHERE page_db_id = ? AND snapshot_date = ?')
      .get(pageId, todayKey) as { c: number; views: number };
    expect(countRow.c).toBe(1);
    expect(countRow.views).toBe(650);

    const apiSnap = await apiJson<{ items: Array<{ snapshotDate: string; views: number }> }>(
      `/api/analytics/snapshots?pageDbId=${encodeURIComponent(pageId)}&days=14`
    );
    expect(apiSnap.status).toBe(200);
    expect(apiSnap.data.items.length).toBeGreaterThanOrEqual(10);
  });
});
