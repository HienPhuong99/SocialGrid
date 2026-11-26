import type {
  Account,
  AppSettings,
  Category,
  CsvImportResult,
  ExecutionMode,
  JobRecord,
  ManagedPage,
  PageGroup,
  PageMetricSnapshot,
  PagePostRuntimeStatus,
  PostConfig,
  PostLog,
  PostTemplate,
  ScheduledPost,
  SSEEvent,
} from '@shared/types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Lỗi HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  // Categories
  getCategories: (q = '') =>
    request<{ items: Category[] }>(`/api/categories${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createCategory: (payload: { name: string; description?: string }) =>
    request<{ item: Category }>('/api/categories', { method: 'POST', body: JSON.stringify(payload) }),
  updateCategory: (id: string, payload: { name: string; description?: string }) =>
    request<{ ok: boolean }>(`/api/categories/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteCategory: (id: string) =>
    request<{ ok: boolean }>(`/api/categories/${id}`, { method: 'DELETE' }),

  // Accounts
  getAccounts: (params?: { categoryIds?: string[]; q?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.categoryIds && params.categoryIds.length > 0) {
      sp.set('categoryIds', params.categoryIds.join(','));
    }
    if (params?.q) sp.set('q', params.q);
    if (params?.status) sp.set('status', params.status);
    const qs = sp.toString();
    return request<{
      items: Account[];
      stats: { total: number; live: number; die: number; unchecked: number };
    }>(`/api/accounts${qs ? `?${qs}` : ''}`);
  },
  createAccount: (payload: {
    uid: string;
    name: string;
    categoryId: string;
    mode?: ExecutionMode;
    accessToken?: string;
    note?: string;
  }) => request<{ item: Account }>('/api/accounts', { method: 'POST', body: JSON.stringify(payload) }),
  updateAccount: (id: string, payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteAccount: (id: string) =>
    request<{ ok: boolean }>(`/api/accounts/${id}`, { method: 'DELETE' }),

  // Pages
  getPages: (params?: { categoryId?: string; accountId?: string; q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.categoryId && params.categoryId !== 'all') sp.set('categoryId', params.categoryId);
    if (params?.accountId && params.accountId !== 'all') sp.set('accountId', params.accountId);
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<{
      items: ManagedPage[];
      postStatuses: Record<string, PagePostRuntimeStatus>;
    }>(`/api/pages${qs ? `?${qs}` : ''}`);
  },
  updatePageNote: (id: string, note: string) =>
    request<{ ok: boolean }>(`/api/pages/${id}`, { method: 'PATCH', body: JSON.stringify({ note }) }),
  deletePage: (id: string) =>
    request<{ ok: boolean }>(`/api/pages/${id}`, { method: 'DELETE' }),

  // Groups
  getGroups: (params?: { pageDbIds?: string[]; q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.pageDbIds && params.pageDbIds.length > 0) {
      sp.set('pageDbIds', params.pageDbIds.join(','));
    }
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<{ items: PageGroup[] }>(`/api/groups${qs ? `?${qs}` : ''}`);
  },
  toggleGroupSelected: (id: string, selectedForPost: boolean) =>
    request<{ ok: boolean }>(`/api/groups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ selectedForPost }),
    }),
  bulkToggleGroups: (ids: string[], selected: boolean) =>
    request<{ ok: boolean }>('/api/groups/toggle-selection', {
      method: 'POST',
      body: JSON.stringify({ ids, selected }),
    }),

  // Post Templates
  getTemplates: () => request<{ items: PostTemplate[] }>('/api/templates'),
  createTemplate: (payload: {
    title: string;
    content: string;
    mediaUrl?: string;
    linkUrl?: string;
    categoryTag?: string;
  }) => request<{ item: PostTemplate }>('/api/templates', { method: 'POST', body: JSON.stringify(payload) }),
  updateTemplate: (
    id: string,
    payload: { title: string; content: string; mediaUrl?: string; linkUrl?: string; categoryTag?: string }
  ) => request<{ ok: boolean }>(`/api/templates/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteTemplate: (id: string) =>
    request<{ ok: boolean }>(`/api/templates/${id}`, { method: 'DELETE' }),

  // Jobs
  getJobs: () => request<{ items: JobRecord[]; activeJobs: JobRecord[] }>('/api/jobs'),
  startCheckAccounts: (accountIds: string[]) =>
    request<{ job: JobRecord }>('/api/jobs/check-accounts', {
      method: 'POST',
      body: JSON.stringify({ accountIds }),
    }),
  startScanPages: (accountIds: string[]) =>
    request<{ job: JobRecord }>('/api/jobs/scan-pages', {
      method: 'POST',
      body: JSON.stringify({ accountIds }),
    }),
  startScanPageMetrics: (pageDbIds: string[]) =>
    request<{ job: JobRecord }>('/api/jobs/scan-page-metrics', {
      method: 'POST',
      body: JSON.stringify({ pageDbIds }),
    }),
  startScanGroups: (pageDbIds: string[]) =>
    request<{ job: JobRecord }>('/api/jobs/scan-groups', {
      method: 'POST',
      body: JSON.stringify({ pageDbIds }),
    }),
  startPostGroups: (pageDbIds: string[], config: PostConfig) =>
    request<{ job: JobRecord }>('/api/jobs/post-groups', {
      method: 'POST',
      body: JSON.stringify({ pageDbIds, config }),
    }),
  stopJob: (jobId: string) =>
    request<{ job: JobRecord }>(`/api/jobs/${jobId}/stop`, { method: 'POST' }),

  // Post Logs
  getPostLogs: (limit = 100) => request<{ items: PostLog[] }>(`/api/post-logs?limit=${limit}`),
  clearPostLogs: () => request<{ ok: boolean }>('/api/post-logs', { method: 'DELETE' }),

  // Settings
  getSettings: () => request<{ settings: AppSettings }>('/api/settings'),
  updateSettings: (payload: Partial<AppSettings>) =>
    request<{ ok: boolean }>('/api/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  testGraphToken: (token: string, version: string) =>
    request<{ ok: boolean; user?: { id: string; name: string }; error?: string }>('/api/settings/test-token', {
      method: 'POST',
      body: JSON.stringify({ token, version }),
    }),
  resetDemoData: () => request<{ ok: boolean }>('/api/settings/reset-demo', { method: 'POST' }),

  // N1/N2/N3: Scheduled Page Posts & Bulk CSV
  getScheduledPosts: (params?: { pageDbId?: string; status?: string; month?: string }) => {
    const sp = new URLSearchParams();
    if (params?.pageDbId && params.pageDbId !== 'all') sp.set('pageDbId', params.pageDbId);
    if (params?.status && params.status !== 'all') sp.set('status', params.status);
    if (params?.month) sp.set('month', params.month);
    const qs = sp.toString();
    return request<{ items: ScheduledPost[] }>(`/api/scheduled-posts${qs ? `?${qs}` : ''}`);
  },
  createScheduledPost: (payload: {
    pageDbIds: string[];
    templateId?: string | null;
    content: string;
    mediaUrl?: string;
    linkUrl?: string;
    scheduledAt?: string;
    publishNow?: boolean;
  }) =>
    request<{ item: ScheduledPost; items: ScheduledPost[]; errors: Array<{ pageDbId: string; error: string }> }>(
      '/api/scheduled-posts',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  importScheduledPostsCsv: (payload: { csvText: string; defaultPageDbId?: string }) =>
    request<CsvImportResult>('/api/scheduled-posts/bulk-csv', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  publishScheduledPostNow: (id: string) =>
    request<{ item: ScheduledPost }>(`/api/scheduled-posts/${id}/publish-now`, { method: 'POST' }),
  cancelScheduledPost: (id: string) =>
    request<{ ok: boolean }>(`/api/scheduled-posts/${id}/cancel`, { method: 'POST' }),
  deleteScheduledPost: (id: string) =>
    request<{ ok: boolean }>(`/api/scheduled-posts/${id}`, { method: 'DELETE' }),

  // N4: Analytics Snapshots
  getMetricSnapshots: (params?: { pageDbId?: string; days?: number }) => {
    const sp = new URLSearchParams();
    if (params?.pageDbId) sp.set('pageDbId', params.pageDbId);
    if (params?.days) sp.set('days', String(params.days));
    const qs = sp.toString();
    return request<{ items: PageMetricSnapshot[] }>(`/api/analytics/snapshots${qs ? `?${qs}` : ''}`);
  },
  captureSnapshotsNow: (pageDbIds?: string[]) =>
    request<{ capturedCount: number; dateKey: string }>('/api/analytics/snapshot-now', {
      method: 'POST',
      body: JSON.stringify(pageDbIds ? { pageDbIds } : {}),
    }),
};

export function subscribeJobStream(onEvent: (event: SSEEvent) => void): () => void {
  const source = new EventSource('/api/jobs/stream');
  const eventTypes: SSEEvent['event'][] = [
    'connected',
    'job:started',
    'job:progress',
    'job:completed',
    'job:stopped',
    'job:failed',
    'data:changed',
  ];

  for (const type of eventTypes) {
    source.addEventListener(type, (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        onEvent({ event: type, data: parsed } as SSEEvent);
      } catch {
        // ignore malformed frames
      }
    });
  }

  return () => {
    source.close();
  };
}
