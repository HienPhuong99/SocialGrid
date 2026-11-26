import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { getDb } from './db.js';
import { buildUtf8BomCsv, parseCsv, parseFlexibleDateTimeToIso } from './csv.js';
import { verifyGraphToken } from './graphApi.js';
import { JobConflictError, JobValidationError, jobEngine } from './jobEngine.js';
import {
  cancelScheduledPost,
  captureSnapshotsForPages,
  createScheduledPost,
  listPageMetricSnapshots,
  listScheduledPosts,
  publishScheduledPostNow,
  ScheduleValidationError,
  type CreateScheduledPostInput,
} from './scheduler.js';
import { seedDatabaseIfEmpty } from './seed.js';
import { buildUtmUrl } from '../shared/utm.js';
import type {
  Account,
  AppSettings,
  Category,
  CsvImportRowError,
  JobRecord,
  ManagedPage,
  PageGroup,
  PostConfig,
  PostLog,
  PostTemplate,
} from '../shared/types.js';

const VALID_ACCOUNT_STATUSES = new Set(['live', 'die', 'unchecked']);
const VALID_ACCOUNT_MODES = new Set(['sandbox', 'graph_api']);

function maskToken(token: string): string {
  const clean = token.trim();
  if (!clean) return '';
  if (clean.length <= 10) return '••••••••';
  return `${clean.slice(0, 6)}••••••${clean.slice(-4)}`;
}

function handleJobRouteError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof JobConflictError) {
    res.status(409).json({ error: err.message });
    return;
  }
  if (err instanceof JobValidationError) {
    res.status(400).json({ error: err.message });
    return;
  }
  res.status(400).json({ error: err instanceof Error ? err.message : fallback });
}

export function createApiRouter(): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // ───────────────────────────── CATEGORIES (STEP 1) ─────────────────────────────
  router.get('/categories', (req, res) => {
    const db = getDb();
    const q = String(req.query.q ?? '').trim();
    const sql = `
      SELECT
        c.id,
        c.name,
        c.description,
        c.created_at AS createdAt,
        (SELECT COUNT(*) FROM accounts a WHERE a.category_id = c.id) AS accountCount,
        (SELECT COUNT(*) FROM pages p JOIN accounts a ON p.account_id = a.id WHERE a.category_id = c.id) AS pageCount
      FROM categories c
      ${q ? 'WHERE LOWER(c.name) LIKE LOWER(?) OR LOWER(c.description) LIKE LOWER(?)' : ''}
      ORDER BY c.created_at ASC
    `;
    const rows = (q ? db.prepare(sql).all(`%${q}%`, `%${q}%`) : db.prepare(sql).all()) as unknown as Category[];
    res.json({ items: rows });
  });

  router.post('/categories', (req, res) => {
    const db = getDb();
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Tên danh mục không được để trống' });
      return;
    }

    const dup = db.prepare('SELECT id FROM categories WHERE LOWER(name) = LOWER(?)').get(name);
    if (dup) {
      res.status(409).json({ error: `Danh mục "${name}" đã tồn tại` });
      return;
    }

    const id = `cat-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare('INSERT INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)').run(
      id,
      name,
      description,
      now
    );

    const item: Category = {
      id,
      name,
      description,
      accountCount: 0,
      pageCount: 0,
      createdAt: now,
    };
    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'categories' } });
    res.status(201).json({ item });
  });

  router.patch('/categories/:id', (req, res) => {
    const db = getDb();
    const { id } = req.params;
    const name = String(req.body?.name ?? '').trim();
    const description = req.body?.description !== undefined ? String(req.body.description).trim() : undefined;

    if (!name) {
      res.status(400).json({ error: 'Tên danh mục không được để trống' });
      return;
    }

    const existing = db.prepare('SELECT id FROM categories WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy danh mục' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id != ?')
      .get(name, id);
    if (dup) {
      res.status(409).json({ error: `Danh mục "${name}" đã tồn tại` });
      return;
    }

    if (description !== undefined) {
      db.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?').run(name, description, id);
    } else {
      db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, id);
    }

    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'categories' } });
    res.json({ ok: true });
  });

  router.delete('/categories/:id', (req, res) => {
    const db = getDb();
    const { id } = req.params;
    const result = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy danh mục' });
      return;
    }
    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'categories' } });
    res.json({ ok: true });
  });

  // ───────────────────────────── ACCOUNTS ─────────────────────────────
  router.get('/accounts', (req, res) => {
    const db = getDb();
    const categoryIdsRaw = String(req.query.categoryIds ?? '').trim();
    const q = String(req.query.q ?? '').trim();
    const status = String(req.query.status ?? '').trim();

    const conditions: string[] = [];
    const params: string[] = [];

    if (categoryIdsRaw && categoryIdsRaw !== 'all') {
      const ids = categoryIdsRaw.split(',').filter(Boolean);
      if (ids.length > 0) {
        conditions.push(`a.category_id IN (${ids.map(() => '?').join(',')})`);
        params.push(...ids);
      }
    }
    if (status && VALID_ACCOUNT_STATUSES.has(status)) {
      conditions.push('a.status = ?');
      params.push(status);
    }
    if (q) {
      conditions.push('(LOWER(a.name) LIKE LOWER(?) OR LOWER(a.uid) LIKE LOWER(?) OR LOWER(a.note) LIKE LOWER(?))');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT
          a.id, a.uid, a.name, a.category_id AS categoryId,
          c.name AS categoryName, a.status, a.mode, a.access_token AS accessToken,
          a.note, a.last_checked_at AS lastCheckedAt, a.created_at AS createdAt,
          (SELECT COUNT(*) FROM pages p WHERE p.account_id = a.id) AS pageCount
        FROM accounts a
        JOIN categories c ON a.category_id = c.id
        ${where}
        ORDER BY a.created_at DESC`
      )
      .all(...params) as unknown as Array<Account & { accessToken: string }>;

    const items: Account[] = rows.map(({ accessToken, ...rest }) => ({
      ...rest,
      hasToken: Boolean(accessToken?.trim()),
      tokenPreview: maskToken(accessToken ?? ''),
    }));

    const stats = {
      total: items.length,
      live: items.filter((a) => a.status === 'live').length,
      die: items.filter((a) => a.status === 'die').length,
      unchecked: items.filter((a) => a.status === 'unchecked').length,
    };

    res.json({ items, stats });
  });

  router.post('/accounts', (req, res) => {
    const db = getDb();
    const uid = String(req.body?.uid ?? '').trim();
    const name = String(req.body?.name ?? '').trim();
    const categoryId = String(req.body?.categoryId ?? '').trim();
    const mode = req.body?.mode === 'graph_api' ? 'graph_api' : 'sandbox';
    const accessToken = String(req.body?.accessToken ?? '').trim();
    const note = String(req.body?.note ?? '').trim();

    if (!uid || !name || !categoryId) {
      res.status(400).json({ error: 'UID, tên tài khoản và danh mục là bắt buộc' });
      return;
    }

    const cat = db.prepare('SELECT id, name FROM categories WHERE id = ?').get(categoryId) as
      | { id: string; name: string }
      | undefined;
    if (!cat) {
      res.status(404).json({ error: 'Danh mục không tồn tại' });
      return;
    }

    const dup = db.prepare('SELECT id FROM accounts WHERE uid = ?').get(uid);
    if (dup) {
      res.status(409).json({ error: `Tài khoản với UID "${uid}" đã tồn tại` });
      return;
    }

    const id = `acc-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO accounts (id, uid, name, category_id, status, mode, access_token, note, last_checked_at, created_at)
      VALUES (?, ?, ?, ?, 'live', ?, ?, ?, ?, ?)
    `).run(id, uid, name, categoryId, mode, accessToken, note, now, now);

    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'accounts' } });
    res.status(201).json({
      item: {
        id,
        uid,
        name,
        categoryId,
        categoryName: cat.name,
        status: 'live',
        mode,
        hasToken: Boolean(accessToken),
        tokenPreview: maskToken(accessToken),
        pageCount: 0,
        note,
        lastCheckedAt: now,
        createdAt: now,
      },
    });
  });

  // F5: Strict validation on PATCH /accounts/:id
  router.patch('/accounts/:id', (req, res) => {
    const db = getDb();
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as
      | Record<string, string>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản' });
      return;
    }

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    if (!name) {
      res.status(400).json({ error: 'Tên tài khoản không được để trống' });
      return;
    }

    const status = req.body?.status !== undefined ? String(req.body.status).trim() : existing.status;
    if (!VALID_ACCOUNT_STATUSES.has(status)) {
      res.status(400).json({ error: `Trạng thái không hợp lệ: "${status}" (chỉ chấp nhận live, die, unchecked)` });
      return;
    }

    const mode = req.body?.mode !== undefined ? String(req.body.mode).trim() : existing.mode;
    if (!VALID_ACCOUNT_MODES.has(mode)) {
      res.status(400).json({ error: `Chế độ kết nối không hợp lệ: "${mode}" (chỉ chấp nhận sandbox, graph_api)` });
      return;
    }

    const categoryId =
      req.body?.categoryId !== undefined ? String(req.body.categoryId).trim() : existing.category_id;
    const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
    if (!cat) {
      res.status(404).json({ error: 'Danh mục đích không tồn tại' });
      return;
    }

    const note = req.body?.note !== undefined ? String(req.body.note).trim() : existing.note;
    const accessToken =
      req.body?.accessToken !== undefined ? String(req.body.accessToken).trim() : existing.access_token;

    db.prepare(`
      UPDATE accounts
      SET name = ?, category_id = ?, status = ?, mode = ?, access_token = ?, note = ?
      WHERE id = ?
    `).run(name, categoryId, status, mode, accessToken, note, id);

    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'accounts' } });
    res.json({ ok: true });
  });

  router.delete('/accounts/:id', (req, res) => {
    const db = getDb();
    const result = db.prepare('DELETE FROM accounts WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản' });
      return;
    }
    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'accounts' } });
    res.json({ ok: true });
  });

  // ───────────────────────────── PAGES (STEP 2) ─────────────────────────────
  router.get('/pages', (req, res) => {
    const db = getDb();
    const categoryId = String(req.query.categoryId ?? '').trim();
    const accountId = String(req.query.accountId ?? '').trim();
    const q = String(req.query.q ?? '').trim();
    const since24h = new Date(Date.now() - 24 * 3600_000).toISOString();

    const conditions: string[] = [];
    const params: string[] = [since24h];

    if (categoryId && categoryId !== 'all') {
      conditions.push('a.category_id = ?');
      params.push(categoryId);
    }
    if (accountId && accountId !== 'all') {
      conditions.push('p.account_id = ?');
      params.push(accountId);
    }
    if (q) {
      conditions.push(
        '(LOWER(p.name) LIKE LOWER(?) OR LOWER(p.page_id) LIKE LOWER(?) OR LOWER(c.name) LIKE LOWER(?))'
      );
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const items = db
      .prepare(
        `SELECT
          p.id,
          p.page_id AS pageId,
          p.account_id AS accountId,
          a.uid AS accountUid,
          a.name AS accountName,
          a.category_id AS categoryId,
          c.name AS categoryName,
          p.name,
          p.likes,
          p.followers,
          p.new_followers AS newFollowers,
          p.views,
          p.post_interactions AS postInteractions,
          p.page_created_at AS pageCreatedAt,
          p.note,
          p.group_scan_progress AS groupScanProgress,
          p.group_scan_result AS groupScanResult,
          p.last_scanned_at AS lastScannedAt,
          p.created_at AS createdAt,
          (SELECT COUNT(*) FROM page_groups g WHERE g.page_db_id = p.id) AS groupCount,
          (SELECT COUNT(*) FROM post_logs l WHERE l.page_db_id = p.id AND l.status IN ('success', 'pending_approval') AND l.created_at >= ?) AS postsToday,
          CASE WHEN LENGTH(TRIM(p.page_access_token)) > 0 THEN 1 ELSE 0 END AS hasPageToken
        FROM pages p
        JOIN accounts a ON p.account_id = a.id
        JOIN categories c ON a.category_id = c.id
        ${where}
        ORDER BY p.created_at ASC`
      )
      .all(...params) as unknown as ManagedPage[];

    res.json({
      items,
      postStatuses: jobEngine.getPagePostStatuses(),
    });
  });

  router.patch('/pages/:id', (req, res) => {
    const db = getDb();
    const note = String(req.body?.note ?? '').trim();
    const result = db.prepare('UPDATE pages SET note = ? WHERE id = ?').run(note, req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy Page' });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/pages/:id', (req, res) => {
    const db = getDb();
    const result = db.prepare('DELETE FROM pages WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy Page' });
      return;
    }
    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'pages' } });
    res.json({ ok: true });
  });

  router.get('/pages/export', (req, res) => {
    const db = getDb();
    const categoryId = String(req.query.categoryId ?? '').trim();
    const where = categoryId && categoryId !== 'all' ? 'WHERE a.category_id = ?' : '';
    const params = categoryId && categoryId !== 'all' ? [categoryId] : [];

    const rows = db
      .prepare(
        `SELECT p.name, p.page_id, c.name AS category_name, p.likes, p.followers, p.new_followers, p.views, p.post_interactions, p.page_created_at
         FROM pages p
         JOIN accounts a ON p.account_id = a.id
         JOIN categories c ON a.category_id = c.id
         ${where}
         ORDER BY p.created_at ASC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const csv = buildUtf8BomCsv(
      [
        'Tên page',
        'ID page',
        'Danh mục',
        'Lượt like',
        'Lượt theo dõi',
        'Người mới theo dõi',
        'Số lượt xem',
        'Lượng tương tác với bài viết',
        'Ngày tạo page',
      ],
      rows.map((r) => [
        r.name,
        r.page_id,
        r.category_name,
        r.likes,
        r.followers,
        r.new_followers,
        r.views,
        r.post_interactions,
        r.page_created_at,
      ])
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="socialgrid-pages.csv"');
    res.send(csv);
  });

  // ───────────────────────────── GROUPS (STEP 3) ─────────────────────────────
  router.get('/groups', (req, res) => {
    const db = getDb();
    const pageDbIdsRaw = String(req.query.pageDbIds ?? '').trim();
    const q = String(req.query.q ?? '').trim();

    const conditions: string[] = [];
    const params: string[] = [];

    if (pageDbIdsRaw && pageDbIdsRaw !== 'all') {
      const ids = pageDbIdsRaw.split(',').filter(Boolean);
      if (ids.length > 0) {
        conditions.push(`g.page_db_id IN (${ids.map(() => '?').join(',')})`);
        params.push(...ids);
      }
    }
    if (q) {
      conditions.push('(LOWER(g.name) LIKE LOWER(?) OR LOWER(g.group_id) LIKE LOWER(?) OR LOWER(p.name) LIKE LOWER(?))');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT
          g.id,
          g.group_id AS groupId,
          g.page_db_id AS pageDbId,
          p.page_id AS fbPageId,
          p.name AS pageName,
          g.name,
          g.member_count AS memberCount,
          g.privacy,
          g.requires_approval AS requiresApproval,
          g.selected_for_post AS selectedForPost,
          g.scanned_at AS scannedAt
        FROM page_groups g
        JOIN pages p ON g.page_db_id = p.id
        ${where}
        ORDER BY g.scanned_at DESC, g.name ASC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const items: PageGroup[] = rows.map((r) => ({
      id: String(r.id),
      groupId: String(r.groupId),
      pageDbId: String(r.pageDbId),
      fbPageId: String(r.fbPageId),
      pageName: String(r.pageName),
      name: String(r.name),
      memberCount: Number(r.memberCount ?? 0),
      privacy: (r.privacy === 'Riêng tư' ? 'Riêng tư' : 'Công khai') as PageGroup['privacy'],
      requiresApproval: Boolean(r.requiresApproval),
      selectedForPost: Boolean(r.selectedForPost),
      scannedAt: String(r.scannedAt),
    }));

    res.json({ items });
  });

  router.patch('/groups/:id', (req, res) => {
    const db = getDb();
    const selectedForPost = req.body?.selectedForPost ? 1 : 0;
    const result = db
      .prepare('UPDATE page_groups SET selected_for_post = ? WHERE id = ?')
      .run(selectedForPost, req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy nhóm' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/groups/toggle-selection', (req, res) => {
    const db = getDb();
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    const selected = req.body?.selected ? 1 : 0;
    if (ids.length === 0) {
      res.status(400).json({ error: 'Danh sách nhóm trống' });
      return;
    }
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`UPDATE page_groups SET selected_for_post = ? WHERE id IN (${placeholders})`).run(
      selected,
      ...ids
    );
    res.json({ ok: true });
  });

  router.get('/groups/export', (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT g.name, g.group_id, p.name AS page_name, p.page_id, g.member_count, g.privacy, g.requires_approval, g.scanned_at
         FROM page_groups g JOIN pages p ON g.page_db_id = p.id
         ORDER BY p.name ASC, g.name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const csv = buildUtf8BomCsv(
      ['Tên nhóm', 'ID nhóm', 'Tên Page', 'ID Page', 'Thành viên', 'Loại nhóm', 'Duyệt bài', 'Ngày quét'],
      rows.map((r) => [
        r.name,
        r.group_id,
        r.page_name,
        r.page_id,
        r.member_count,
        r.privacy,
        r.requires_approval ? 'Cần duyệt' : 'Đăng trực tiếp',
        r.scanned_at,
      ])
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="socialgrid-groups.csv"');
    res.send(csv);
  });

  // ───────────────────────────── POST TEMPLATES ─────────────────────────────
  router.get('/templates', (_req, res) => {
    const db = getDb();
    const items = db
      .prepare(
        `SELECT id, title, content, media_url AS mediaUrl, link_url AS linkUrl, category_tag AS categoryTag, created_at AS createdAt, updated_at AS updatedAt
         FROM post_templates ORDER BY updated_at DESC`
      )
      .all() as unknown as PostTemplate[];
    res.json({ items });
  });

  router.post('/templates', (req, res) => {
    const db = getDb();
    const title = String(req.body?.title ?? '').trim();
    const content = String(req.body?.content ?? '').trim();
    const mediaUrl = String(req.body?.mediaUrl ?? '').trim();
    const linkUrl = String(req.body?.linkUrl ?? '').trim();
    const categoryTag = String(req.body?.categoryTag ?? 'Chung').trim() || 'Chung';

    if (!title || !content) {
      res.status(400).json({ error: 'Tiêu đề và nội dung bài viết là bắt buộc' });
      return;
    }

    const id = `tpl-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO post_templates (id, title, content, media_url, link_url, category_tag, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, content, mediaUrl, linkUrl, categoryTag, now, now);

    res.status(201).json({
      item: { id, title, content, mediaUrl, linkUrl, categoryTag, createdAt: now, updatedAt: now },
    });
  });

  router.patch('/templates/:id', (req, res) => {
    const db = getDb();
    const { id } = req.params;
    const title = String(req.body?.title ?? '').trim();
    const content = String(req.body?.content ?? '').trim();
    const mediaUrl = String(req.body?.mediaUrl ?? '').trim();
    const linkUrl = String(req.body?.linkUrl ?? '').trim();
    const categoryTag = String(req.body?.categoryTag ?? 'Chung').trim() || 'Chung';

    if (!title || !content) {
      res.status(400).json({ error: 'Tiêu đề và nội dung bài viết là bắt buộc' });
      return;
    }

    const now = new Date().toISOString();
    const result = db
      .prepare(`
        UPDATE post_templates
        SET title = ?, content = ?, media_url = ?, link_url = ?, category_tag = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(title, content, mediaUrl, linkUrl, categoryTag, now, id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy mẫu bài viết' });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/templates/:id', (req, res) => {
    const db = getDb();
    const result = db.prepare('DELETE FROM post_templates WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy mẫu bài viết' });
      return;
    }
    res.json({ ok: true });
  });

  // ───────────────────────────── JOBS & REAL-TIME SSE (F2: 409 conflict guard) ─────────────────────────────
  router.get('/jobs/stream', (_req, res) => {
    jobEngine.addSseClient(res);
  });

  router.get('/jobs', (_req, res) => {
    const db = getDb();
    const items = db
      .prepare(
        `SELECT id, type, status, total, processed, succeeded, failed, summary, started_at AS startedAt, finished_at AS finishedAt
         FROM jobs ORDER BY started_at DESC LIMIT 50`
      )
      .all() as unknown as JobRecord[];
    res.json({ items, activeJobs: jobEngine.getActiveJobs() });
  });

  router.post('/jobs/check-accounts', (req, res) => {
    try {
      const accountIds: string[] = Array.isArray(req.body?.accountIds) ? req.body.accountIds.map(String) : [];
      const job = jobEngine.startCheckAccounts(accountIds);
      res.status(202).json({ job });
    } catch (err) {
      handleJobRouteError(res, err, 'Không thể bắt đầu kiểm tra tài khoản');
    }
  });

  router.post('/jobs/scan-pages', (req, res) => {
    try {
      const accountIds: string[] = Array.isArray(req.body?.accountIds) ? req.body.accountIds.map(String) : [];
      const job = jobEngine.startScanPages(accountIds);
      res.status(202).json({ job });
    } catch (err) {
      handleJobRouteError(res, err, 'Không thể bắt đầu quét Page');
    }
  });

  router.post('/jobs/scan-page-metrics', (req, res) => {
    try {
      const pageDbIds: string[] = Array.isArray(req.body?.pageDbIds) ? req.body.pageDbIds.map(String) : [];
      const job = jobEngine.startScanPageMetrics(pageDbIds);
      res.status(202).json({ job });
    } catch (err) {
      handleJobRouteError(res, err, 'Không thể bắt đầu cập nhật chỉ số Page');
    }
  });

  router.post('/jobs/scan-groups', (req, res) => {
    try {
      const pageDbIds: string[] = Array.isArray(req.body?.pageDbIds) ? req.body.pageDbIds.map(String) : [];
      const job = jobEngine.startScanGroups(pageDbIds);
      res.status(202).json({ job });
    } catch (err) {
      handleJobRouteError(res, err, 'Không thể bắt đầu quét nhóm');
    }
  });

  router.post('/jobs/post-groups', (req, res) => {
    try {
      const pageDbIds: string[] = Array.isArray(req.body?.pageDbIds) ? req.body.pageDbIds.map(String) : [];
      const config = (req.body?.config ?? {}) as Partial<PostConfig>;
      const job = jobEngine.startPostToGroups(pageDbIds, config);
      res.status(202).json({ job });
    } catch (err) {
      handleJobRouteError(res, err, 'Cấu hình đăng bài không hợp lệ');
    }
  });

  router.post('/jobs/:id/stop', (req, res) => {
    const job = jobEngine.stopJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Tác vụ đã kết thúc hoặc không tồn tại' });
      return;
    }
    res.json({ job });
  });

  // ───────────────────────────── POST LOGS ─────────────────────────────
  router.get('/post-logs', (req, res) => {
    const db = getDb();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
    const items = db
      .prepare(
        `SELECT id, job_id AS jobId, page_db_id AS pageDbId, fb_page_id AS fbPageId, page_name AS pageName,
                group_id AS groupId, group_name AS groupName, content_preview AS contentPreview,
                content_hash AS contentHash, status, message, external_post_id AS externalPostId, created_at AS createdAt
         FROM post_logs ORDER BY created_at DESC LIMIT ?`
      )
      .all(limit) as unknown as PostLog[];
    res.json({ items });
  });

  router.delete('/post-logs', (_req, res) => {
    const db = getDb();
    db.prepare('DELETE FROM post_logs').run();
    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'pages' } });
    res.json({ ok: true });
  });

  router.get('/post-logs/export', (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT created_at, page_name, fb_page_id, group_name, group_id, status, message, external_post_id, content_preview
         FROM post_logs ORDER BY created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const csv = buildUtf8BomCsv(
      ['Thời gian', 'Tên Page', 'ID Page', 'Tên Nhóm', 'ID Nhóm', 'Trạng thái', 'Chi tiết', 'Mã bài đăng', 'Nội dung'],
      rows.map((r) => [
        r.created_at,
        r.page_name,
        r.fb_page_id,
        r.group_name,
        r.group_id,
        r.status,
        r.message,
        r.external_post_id ?? '',
        r.content_preview,
      ])
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="socialgrid-post-report.csv"');
    res.send(csv);
  });

  // ───────────────────────────── SETTINGS ─────────────────────────────
  router.get('/settings', (_req, res) => {
    const db = getDb();
    const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const settings: AppSettings = {
      executionMode: map.executionMode === 'graph_api' ? 'graph_api' : 'sandbox',
      graphApiVersion: map.graphApiVersion ?? 'v21.0',
      defaultDelaySeconds: Number(map.defaultDelaySeconds ?? '30') || 30,
      defaultMaxPostsPerPagePerDay: Number(map.defaultMaxPostsPerPagePerDay ?? '10') || 10,
    };
    res.json({ settings });
  });

  router.patch('/settings', (req, res) => {
    const db = getDb();
    const upsert = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    if (req.body?.executionMode === 'sandbox' || req.body?.executionMode === 'graph_api') {
      upsert.run('executionMode', req.body.executionMode);
    }
    if (typeof req.body?.graphApiVersion === 'string' && req.body.graphApiVersion.trim()) {
      upsert.run('graphApiVersion', req.body.graphApiVersion.trim());
    }
    if (req.body?.defaultDelaySeconds !== undefined) {
      const val = Math.max(1, Math.min(300, Number(req.body.defaultDelaySeconds) || 30));
      upsert.run('defaultDelaySeconds', String(val));
    }
    if (req.body?.defaultMaxPostsPerPagePerDay !== undefined) {
      const val = Math.max(1, Math.min(100, Number(req.body.defaultMaxPostsPerPagePerDay) || 10));
      upsert.run('defaultMaxPostsPerPagePerDay', String(val));
    }
    res.json({ ok: true });
  });

  router.post('/settings/test-token', async (req, res) => {
    const token = String(req.body?.token ?? '');
    const version = String(req.body?.version ?? 'v21.0');
    const result = await verifyGraphToken(token, version);
    res.status(result.ok ? 200 : 400).json(result);
  });

  router.post('/settings/reset-demo', (_req, res) => {
    jobEngine.stopAllJobsAndClear();
    const db = getDb();
    seedDatabaseIfEmpty(db, true);
    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'categories' } });
    res.json({ ok: true });
  });

  // ───────────────────────────── N1/N2/N3: SCHEDULED PAGE POSTS & CSV BULK IMPORT ─────────────────────────────
  router.get('/scheduled-posts', (req, res) => {
    const db = getDb();
    const pageDbId = String(req.query.pageDbId ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const month = String(req.query.month ?? '').trim();
    const items = listScheduledPosts(db, { pageDbId, status, month });
    res.json({ items });
  });

  router.post('/scheduled-posts', async (req, res) => {
    const db = getDb();
    try {
      const pageDbIds: string[] = Array.isArray(req.body?.pageDbIds)
        ? req.body.pageDbIds.map(String).filter(Boolean)
        : req.body?.pageDbId
          ? [String(req.body.pageDbId)]
          : [];

      if (pageDbIds.length === 0) {
        res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 Page để lên lịch' });
        return;
      }

      const created = [];
      const errors: Array<{ pageDbId: string; error: string }> = [];

      for (const pid of pageDbIds) {
        try {
          const item = await createScheduledPost(db, {
            pageDbId: pid,
            templateId: req.body?.templateId ?? null,
            content: String(req.body?.content ?? ''),
            mediaUrl: String(req.body?.mediaUrl ?? ''),
            linkUrl: String(req.body?.linkUrl ?? ''),
            scheduledAt: String(req.body?.scheduledAt ?? ''),
            publishNow: Boolean(req.body?.publishNow),
            maxPostsPerDay:
              req.body?.maxPostsPerDay !== undefined ? Number(req.body.maxPostsPerDay) : undefined,
            dedupeWindowHours:
              req.body?.dedupeWindowHours !== undefined ? Number(req.body.dedupeWindowHours) : undefined,
          });
          created.push(item);
        } catch (err) {
          errors.push({
            pageDbId: pid,
            error: err instanceof Error ? err.message : 'Lỗi lên lịch bài viết',
          });
        }
      }

      if (created.length === 0 && errors.length > 0) {
        res.status(400).json({ error: errors[0]!.error, errors });
        return;
      }

      jobEngine.broadcast({ event: 'data:changed', data: { scope: 'scheduled_posts' } });
      res.status(201).json({ item: created[0], items: created, errors });
    } catch (err) {
      if (err instanceof ScheduleValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể lên lịch bài viết' });
    }
  });

  router.get('/scheduled-posts/csv-template', (_req, res) => {
    const tomorrow = new Date(Date.now() + 26 * 3600_000 + 7 * 3600_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${pad(tomorrow.getUTCDate())}/${pad(tomorrow.getUTCMonth() + 1)}/${tomorrow.getUTCFullYear()} 09:30`;
    const dateStr2 = `${pad(tomorrow.getUTCDate())}/${pad(tomorrow.getUTCMonth() + 1)}/${tomorrow.getUTCFullYear()} 15:00`;

    const csv = buildUtf8BomCsv(
      ['page_id', 'scheduled_at', 'content', 'link_url', 'media_url', 'utm_source', 'utm_medium', 'utm_campaign'],
      [
        [
          '61576759921317',
          dateStr,
          '{Xin chào|Chào cả nhà}! Bài viết lên lịch tự động từ CSV mẫu của SocialGrid.',
          'https://socialgrid.local/demo',
          '',
          'facebook',
          'page',
          'csv_import_t11',
        ],
        [
          '61576303516970',
          dateStr2,
          'Cập nhật ưu đãi mới nhất tuần này!\nInbox ngay để nhận tư vấn miễn phí.',
          'https://socialgrid.local/pricing',
          'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=900&q=80',
          'facebook',
          'page',
          'csv_import_t11',
        ],
      ]
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="socialgrid-schedule-template.csv"');
    res.send(csv);
  });

  // C7 + C8: Bulk CSV import (max 500 rows, auto ','/';', RFC-4180 quotes/newlines, DD/MM/YYYY + YYYY-MM-DD)
  router.post('/scheduled-posts/bulk-csv', async (req, res) => {
    const db = getDb();
    const csvText = String(req.body?.csvText ?? '');
    const defaultPageDbId = String(req.body?.defaultPageDbId ?? '').trim();
    const parsedRows = parseCsv(csvText);

    if (parsedRows.length < 2) {
      res.status(400).json({ error: 'File CSV cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu' });
      return;
    }

    const dataRows = parsedRows.slice(1);
    if (dataRows.length > 500) {
      res.status(400).json({ error: 'Tối đa 500 dòng mỗi lần nhập CSV (C7)' });
      return;
    }

    const headerMap = new Map<string, number>();
    parsedRows[0]!.forEach((col, idx) => {
      headerMap.set(col.trim().toLowerCase(), idx);
    });

    const getCell = (row: string[], ...aliases: string[]): string => {
      for (const key of aliases) {
        const idx = headerMap.get(key);
        if (idx !== undefined && row[idx] !== undefined) {
          return row[idx]!.trim();
        }
      }
      return '';
    };

    const allPages = db
      .prepare(
        `SELECT p.id, p.page_id, p.name, a.mode
         FROM pages p JOIN accounts a ON p.account_id = a.id`
      )
      .all() as Array<{ id: string; page_id: string; name: string; mode: 'sandbox' | 'graph_api' }>;

    const byDbId = new Map(allPages.map((p) => [p.id, p]));
    const byFbId = new Map(allPages.map((p) => [p.page_id, p]));
    const byName = new Map(allPages.map((p) => [p.name.toLowerCase(), p]));

    const errors: CsvImportRowError[] = [];
    const sandboxItems: Array<CreateScheduledPostInput & { rowNumber: number }> = [];
    const graphItems: CreateScheduledPostInput[] = [];

    for (let i = 0; i < dataRows.length; i += 1) {
      const row = dataRows[i]!;
      const rowNumber = i + 2; // 1-indexed including header

      const pageRef = getCell(row, 'page_id', 'page', 'id_page', 'ten_page', 'page_name');
      const targetPage =
        byFbId.get(pageRef) ??
        byDbId.get(pageRef) ??
        byName.get(pageRef.toLowerCase()) ??
        // R9: fall back to the default Page only when the cell is empty, never on a typo
        (!pageRef && defaultPageDbId ? byDbId.get(defaultPageDbId) : undefined);

      if (!targetPage) {
        errors.push({ rowNumber, error: `Không tìm thấy Page "${pageRef || '(trống)'}"` });
        continue;
      }

      const rawDate = getCell(row, 'scheduled_at', 'time', 'ngay_gio', 'datetime', 'schedule');
      const iso = parseFlexibleDateTimeToIso(rawDate);
      if (!iso) {
        errors.push({
          rowNumber,
          error: `Sai định dạng ngày giờ "${rawDate}" (hỗ trợ DD/MM/YYYY HH:mm hoặc YYYY-MM-DD HH:mm)`,
        });
        continue;
      }

      const content = getCell(row, 'content', 'noi_dung', 'message', 'text');
      if (!content) {
        errors.push({ rowNumber, error: 'Nội dung bài viết trống' });
        continue;
      }

      const rawLink = getCell(row, 'link_url', 'link', 'url');
      const finalLink = rawLink
        ? buildUtmUrl(rawLink, {
            source: getCell(row, 'utm_source'),
            medium: getCell(row, 'utm_medium'),
            campaign: getCell(row, 'utm_campaign'),
            content: getCell(row, 'utm_content'),
          })
        : '';
      const mediaUrl = getCell(row, 'media_url', 'image_url', 'image', 'anh');

      const item: CreateScheduledPostInput = {
        pageDbId: targetPage.id,
        content,
        linkUrl: finalLink,
        mediaUrl,
        scheduledAt: iso,
      };

      if (targetPage.mode === 'graph_api') {
        graphItems.push({ ...item, rowNumber });
      } else {
        sandboxItems.push({ ...item, rowNumber });
      }
    }

    let createdCount = 0;
    for (const { rowNumber, ...sandboxItem } of sandboxItems) {
      try {
        await createScheduledPost(db, sandboxItem);
        createdCount += 1;
      } catch (err) {
        errors.push({
          rowNumber, // R10: report the real CSV line, not the index within sandbox rows
          error: err instanceof Error ? err.message : 'Lỗi kiểm tra SafeGuard / thời gian',
        });
      }
    }

    let job: JobRecord | undefined;
    if (graphItems.length > 0) {
      try {
        job = jobEngine.startBulkSchedulePosts(graphItems);
      } catch (err) {
        handleJobRouteError(res, err, 'Không thể khởi chạy job lên lịch Graph API');
        return;
      }
    }

    if (createdCount > 0) {
      jobEngine.broadcast({ event: 'data:changed', data: { scope: 'scheduled_posts' } });
    }

    res.status(graphItems.length > 0 ? 202 : 200).json({
      totalRows: dataRows.length,
      createdCount,
      queuedCount: graphItems.length,
      errors,
      job,
    });
  });

  router.post('/scheduled-posts/:id/publish-now', async (req, res) => {
    const db = getDb();
    try {
      const item = await publishScheduledPostNow(db, req.params.id);
      jobEngine.broadcast({ event: 'data:changed', data: { scope: 'scheduled_posts' } });
      res.json({ item });
    } catch (err) {
      if (err instanceof ScheduleValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể đăng ngay' });
    }
  });

  router.post('/scheduled-posts/:id/cancel', async (req, res) => {
    const db = getDb();
    try {
      await cancelScheduledPost(db, req.params.id);
      jobEngine.broadcast({ event: 'data:changed', data: { scope: 'scheduled_posts' } });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof ScheduleValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể hủy lịch' });
    }
  });

  router.delete('/scheduled-posts/:id', async (req, res) => {
    const db = getDb();
    const current = db.prepare('SELECT status FROM scheduled_posts WHERE id = ?').get(req.params.id) as
      | { status: string }
      | undefined;
    if (current?.status === 'scheduled') {
      // R11: cancel on Meta first, otherwise the post still goes out and the app loses track of it
      try {
        await cancelScheduledPost(db, req.params.id);
      } catch (err) {
        const code = err instanceof ScheduleValidationError ? err.statusCode : 400;
        res.status(code).json({ error: err instanceof Error ? err.message : 'Không thể hủy lịch trên Meta' });
        return;
      }
    }
    const result = db.prepare('DELETE FROM scheduled_posts WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy bài lên lịch' });
      return;
    }
    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'scheduled_posts' } });
    res.json({ ok: true });
  });

  // ───────────────────────────── N4: ANALYTICS SNAPSHOTS (C9) ─────────────────────────────
  router.get('/analytics/snapshots', (req, res) => {
    const db = getDb();
    const pageDbId = String(req.query.pageDbId ?? 'all').trim();
    const days = Number(req.query.days ?? '14') || 14;
    const items = listPageMetricSnapshots(db, { pageDbId, days });
    res.json({ items });
  });

  router.post('/analytics/snapshot-now', async (req, res) => {
    const db = getDb();
    const pageDbIds: string[] | undefined = Array.isArray(req.body?.pageDbIds)
      ? req.body.pageDbIds.map(String).filter(Boolean)
      : undefined;
    const result = await captureSnapshotsForPages(db, pageDbIds);
    jobEngine.broadcast({ event: 'data:changed', data: { scope: 'snapshots' } });
    res.json(result);
  });

  router.get('/analytics/snapshots/export', (req, res) => {
    const db = getDb();
    const pageDbId = String(req.query.pageDbId ?? 'all').trim();
    const days = Number(req.query.days ?? '30') || 30;
    const items = listPageMetricSnapshots(db, { pageDbId, days });

    const csv = buildUtf8BomCsv(
      ['Ngày', 'Page', 'Lượt like', 'Lượt theo dõi', 'Lượt xem', 'Lượng tương tác'],
      items.map((s) => [
        s.snapshotDate,
        s.pageName ?? 'Tất cả Page',
        s.likes,
        s.followers,
        s.views,
        s.postInteractions,
      ])
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="socialgrid-trends.csv"');
    res.send(csv);
  });

  return router;
}
