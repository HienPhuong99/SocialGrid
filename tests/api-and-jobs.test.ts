import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { closeDatabase, initDatabase } from '../server/db.js';
import { seedDatabaseIfEmpty } from '../server/seed.js';
import { createApp } from '../server/app.js';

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

async function waitForJobCompletion(jobId: string, timeoutMs = 4000): Promise<{ status: string; summary: string }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { data } = await apiJson<{ items: Array<{ id: string; status: string; summary: string }> }>('/api/jobs');
    const found = data.items.find((j) => j.id === jobId);
    if (found && found.status !== 'running') {
      return found;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Job ${jobId} did not finish within ${timeoutMs}ms`);
}

describe('SocialGrid REST API, Regression (F1-F5) & SafeGuard (S1-S4) Integration', () => {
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

  it('Step 1: manages categories CRUD and prevents duplicates', async () => {
    const list1 = await apiJson<{ items: Array<{ id: string; name: string }> }>('/api/categories');
    expect(list1.status).toBe(200);
    expect(list1.data.items.length).toBeGreaterThanOrEqual(5);

    const create = await apiJson<{ item: { id: string; name: string } }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ name: 'Chiến dịch Q4', description: 'Test tạo danh mục' }),
    });
    expect(create.status).toBe(201);
    expect(create.data.item.name).toBe('Chiến dịch Q4');

    const dup = await apiJson<{ error: string }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ name: 'chiến dịch q4' }),
    });
    expect(dup.status).toBe(409);

    const patch = await apiJson<{ ok: boolean }>(`/api/categories/${create.data.item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Chiến dịch Q4 Updated' }),
    });
    expect(patch.status).toBe(200);

    const del = await apiJson<{ ok: boolean }>(`/api/categories/${create.data.item.id}`, {
      method: 'DELETE',
    });
    expect(del.status).toBe(200);
  });

  it('F5: validates PATCH /accounts/:id enum status/mode (400) and missing categoryId (404)', async () => {
    const accRes = await apiJson<{ items: Array<{ id: string }> }>('/api/accounts');
    const accId = accRes.data.items[0]!.id;

    const badStatus = await apiJson<{ error: string }>(`/api/accounts/${accId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'hacked' }),
    });
    expect(badStatus.status).toBe(400);

    const badMode = await apiJson<{ error: string }>(`/api/accounts/${accId}`, {
      method: 'PATCH',
      body: JSON.stringify({ mode: 'selenium_bot' }),
    });
    expect(badMode.status).toBe(400);

    const badCat = await apiJson<{ error: string }>(`/api/accounts/${accId}`, {
      method: 'PATCH',
      body: JSON.stringify({ categoryId: 'cat-does-not-exist' }),
    });
    expect(badCat.status).toBe(404);
  });

  it('Step 2: scans pages from accounts and exports UTF-8 CSV', async () => {
    const accRes = await apiJson<{ items: Array<{ id: string; status: string }> }>('/api/accounts');
    const liveIds = accRes.data.items.filter((a) => a.status === 'live').map((a) => a.id);
    expect(liveIds.length).toBeGreaterThan(0);

    const scanRes = await apiJson<{ job: { id: string } }>('/api/jobs/scan-pages', {
      method: 'POST',
      body: JSON.stringify({ accountIds: [liveIds[0]] }),
    });
    expect(scanRes.status).toBe(202);
    await waitForJobCompletion(scanRes.data.job.id);

    const pagesRes = await apiJson<{ items: Array<{ id: string; views: number; postsToday: number }> }>('/api/pages');
    expect(pagesRes.data.items.length).toBeGreaterThanOrEqual(10);
    expect(typeof pagesRes.data.items[0]!.postsToday).toBe('number');

    const csvRes = await fetch(`${baseUrl}/api/pages/export`);
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain('Tên page');
    expect(csvText).toContain('Số lượt xem');
  });

  it('Step 3: scans groups for selected pages and updates scan progress', async () => {
    const pagesRes = await apiJson<{ items: Array<{ id: string }> }>('/api/pages');
    const targetPageId = pagesRes.data.items[2]!.id;

    const scanGrp = await apiJson<{ job: { id: string } }>('/api/jobs/scan-groups', {
      method: 'POST',
      body: JSON.stringify({ pageDbIds: [targetPageId] }),
    });
    expect(scanGrp.status).toBe(202);
    await waitForJobCompletion(scanGrp.data.job.id);

    const groupsRes = await apiJson<{ items: Array<{ id: string; pageDbId: string }> }>(
      `/api/groups?pageDbIds=${encodeURIComponent(targetPageId)}`
    );
    expect(groupsRes.data.items.length).toBeGreaterThan(0);
  });

  it('F2 + F3 + F4 + S2/S3: prevents duplicate concurrent post jobs (409), handles missing config fields, enforces daily cap & dedupe', async () => {
    // F3: Invalid pageDbIds returns 400
    const badPages = await apiJson<{ error: string }>('/api/jobs/post-groups', {
      method: 'POST',
      body: JSON.stringify({ pageDbIds: ['nonexistent-page'], config: {} }),
    });
    expect(badPages.status).toBe(400);

    const pagesRes = await apiJson<{ items: Array<{ id: string }> }>('/api/pages');
    const targetPageIds = pagesRes.data.items.slice(0, 2).map((p) => p.id);

    // F3: Missing inlineContent / linkUrl must not throw TypeError
    // S2: Set daily cap to 1 so second group on each page is safely skipped!
    const postReq1 = apiJson<{ job: { id: string } }>('/api/jobs/post-groups', {
      method: 'POST',
      body: JSON.stringify({
        pageDbIds: targetPageIds,
        config: {
          mode: 'joined_groups',
          distribution: 'custom',
          maxGroupsPerPage: 2,
          postsPerGroup: 1,
          safety: {
            delayMinSeconds: 1,
            delayMaxSeconds: 2,
            maxPostsPerPagePerDay: 1,
            dedupeWindowHours: 24,
            groupCooldownHours: 12,
          },
        },
      }),
    });

    // F2: Fire immediate second post_groups request -> expect 409 conflict
    const firstRes = await postReq1;
    expect(firstRes.status).toBe(202);

    const conflictRes = await apiJson<{ error: string }>('/api/jobs/post-groups', {
      method: 'POST',
      body: JSON.stringify({
        pageDbIds: [targetPageIds[0]],
        config: { mode: 'joined_groups' },
      }),
    });
    expect(conflictRes.status).toBe(409);

    await waitForJobCompletion(firstRes.data.job.id);

    const logsRes = await apiJson<{ items: Array<{ id: string; status: string; message: string }> }>(
      '/api/post-logs'
    );
    const dispatched = logsRes.data.items.filter((l) => l.status === 'success' || l.status === 'pending_approval');
    const skipped = logsRes.data.items.filter((l) => l.status === 'skipped');
    // 2 pages × cap 1 = 2 dispatched, 2 skipped by SafeGuard daily cap!
    expect(dispatched.length).toBe(2);
    expect(skipped.length).toBe(2);
    expect(skipped[0]!.message).toContain('SafeGuard');

    // R6: Verify job summary reports skipped count clearly
    const finished = await waitForJobCompletion(firstRes.data.job.id);
    expect(finished.summary).toContain('bỏ qua 2 (SafeGuard)');
  });

  it('R7 + F6: fails fast without network call when graph_api mode is used on Step 3/4 (Groups API deprecated)', async () => {
    const pagesRes = await apiJson<{ items: Array<{ id: string; accountId: string }> }>('/api/pages');
    const targetPage = pagesRes.data.items[0]!;

    // Switch account to graph_api with dummy token
    const patchAcc = await apiJson<{ ok: boolean }>(`/api/accounts/${targetPage.accountId}`, {
      method: 'PATCH',
      body: JSON.stringify({ mode: 'graph_api', accessToken: 'EAAG_DUMMY_TEST_TOKEN' }),
    });
    expect(patchAcc.status).toBe(200);

    // Step 3 scan-groups should fail fast cleanly
    const scanGrp = await apiJson<{ job: { id: string } }>('/api/jobs/scan-groups', {
      method: 'POST',
      body: JSON.stringify({ pageDbIds: [targetPage.id] }),
    });
    expect(scanGrp.status).toBe(202);
    const scanDone = await waitForJobCompletion(scanGrp.data.job.id);
    expect(scanDone.status).toBe('completed');

    // Step 4 post-groups should fail fast cleanly with Meta v19.0 notice
    const postGrp = await apiJson<{ job: { id: string } }>('/api/jobs/post-groups', {
      method: 'POST',
      body: JSON.stringify({
        pageDbIds: [targetPage.id],
        config: {
          mode: 'custom_group_ids',
          customGroupIds: ['999000111'],
          maxGroupsPerPage: 1,
          postsPerGroup: 1,
          safety: {
            delayMinSeconds: 1,
            delayMaxSeconds: 1,
            maxPostsPerPagePerDay: 50,
            dedupeWindowHours: 0,
            groupCooldownHours: 0,
            maxConsecutiveErrors: 3,
          },
        },
      }),
    });
    expect(postGrp.status).toBe(202);
    await waitForJobCompletion(postGrp.data.job.id);

    const logsRes = await apiJson<{ items: Array<{ groupId: string; status: string; message: string }> }>(
      '/api/post-logs'
    );
    const graphFailLog = logsRes.data.items.find((l) => l.groupId === '999000111');
    expect(graphFailLog?.status).toBe('failed');
    expect(graphFailLog?.message).toContain('v19.0');

    // Restore sandbox mode
    await apiJson<{ ok: boolean }>(`/api/accounts/${targetPage.accountId}`, {
      method: 'PATCH',
      body: JSON.stringify({ mode: 'sandbox', accessToken: '' }),
    });
  });
});
