import {
  isHardStopMetaError,
  parseMetaUsageHeaders,
  type MetaUsageTelemetry,
} from './safetyGuard.js';

export interface GraphAccountInfo {
  id: string;
  name: string;
}

export interface GraphPageInfo {
  id: string;
  name: string;
  fan_count?: number;
  followers_count?: number;
  access_token?: string;
}

export interface GraphGroupInfo {
  id: string;
  name: string;
  member_count?: number;
  privacy?: string;
}

export interface GraphPageInsightsResult {
  followers?: number;
  views?: number;
}

export interface GraphResultBase {
  ok: boolean;
  error?: string;
  errorCode?: number;
  httpStatus?: number;
  hardStop?: boolean;
  usage?: MetaUsageTelemetry;
}

export async function verifyGraphToken(
  token: string,
  version = 'v21.0'
): Promise<GraphResultBase & { user?: GraphAccountInfo }> {
  if (!token.trim()) {
    return { ok: false, error: 'Access Token không được để trống' };
  }
  try {
    const url = `https://graph.facebook.com/${version}/me?fields=id,name&access_token=${encodeURIComponent(token.trim())}`;
    const res = await fetch(url);
    const usage = parseMetaUsageHeaders(res.headers);
    const data = (await res.json()) as {
      id?: string;
      name?: string;
      error?: { message?: string; code?: number };
    };
    if (!res.ok || data.error) {
      const code = data.error?.code;
      return {
        ok: false,
        error: data.error?.message ?? `HTTP ${res.status}`,
        errorCode: code,
        httpStatus: res.status,
        hardStop: isHardStopMetaError(code, res.status),
        usage,
      };
    }
    return { ok: true, user: { id: data.id ?? '', name: data.name ?? 'Facebook User' }, usage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi kết nối Meta Graph API' };
  }
}

export async function fetchManagedPagesFromGraph(
  token: string,
  version = 'v21.0'
): Promise<GraphResultBase & { pages?: GraphPageInfo[] }> {
  try {
    const fields = 'id,name,fan_count,followers_count,access_token';
    const url = `https://graph.facebook.com/${version}/me/accounts?fields=${fields}&limit=100&access_token=${encodeURIComponent(token.trim())}`;
    const res = await fetch(url);
    const usage = parseMetaUsageHeaders(res.headers);
    const data = (await res.json()) as {
      data?: GraphPageInfo[];
      error?: { message?: string; code?: number };
    };
    if (!res.ok || data.error) {
      const code = data.error?.code;
      return {
        ok: false,
        error: data.error?.message ?? `HTTP ${res.status}`,
        errorCode: code,
        httpStatus: res.status,
        hardStop: isHardStopMetaError(code, res.status),
        usage,
      };
    }
    return { ok: true, pages: data.data ?? [], usage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi kết nối Meta Graph API' };
  }
}

/**
 * Schedules or immediately publishes a Facebook Page post via official Meta Pages API:
 * - Photo post: POST /{page-id}/photos (url + caption)
 * - Feed post:  POST /{page-id}/feed (message + optional link)
 * Uses published=false + scheduled_publish_time (Unix seconds) for native Meta scheduling.
 */
export async function schedulePagePostOnGraph(
  fbPageId: string,
  pageAccessToken: string,
  payload: {
    content: string;
    linkUrl?: string;
    mediaUrl?: string;
    scheduledUnix?: number;
    publishNow?: boolean;
  },
  version = 'v21.0'
): Promise<GraphResultBase & { postId?: string }> {
  if (!pageAccessToken.trim()) {
    return {
      ok: false,
      error: 'Thiếu Page Access Token — hãy quét lại Page ở Bước 2 để lấy Page Token từ /me/accounts',
    };
  }

  try {
    const isPhoto = Boolean(payload.mediaUrl?.trim());
    const endpoint = isPhoto ? 'photos' : 'feed';
    const body = new URLSearchParams();
    body.set('access_token', pageAccessToken.trim());

    if (isPhoto) {
      body.set('url', payload.mediaUrl!.trim());
      body.set('caption', payload.content);
    } else {
      body.set('message', payload.content);
      if (payload.linkUrl?.trim()) {
        body.set('link', payload.linkUrl.trim());
      }
    }

    if (!payload.publishNow && payload.scheduledUnix) {
      body.set('published', 'false');
      body.set('scheduled_publish_time', String(Math.floor(payload.scheduledUnix)));
    }

    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(fbPageId)}/${endpoint}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const usage = parseMetaUsageHeaders(res.headers);
    const data = (await res.json()) as {
      id?: string;
      post_id?: string;
      error?: { message?: string; code?: number };
    };

    if (!res.ok || data.error) {
      const code = data.error?.code;
      return {
        ok: false,
        error: data.error?.message ?? `HTTP ${res.status}`,
        errorCode: code,
        httpStatus: res.status,
        hardStop: isHardStopMetaError(code, res.status),
        usage,
      };
    }

    return { ok: true, postId: data.post_id ?? data.id, usage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi kết nối Meta Pages API' };
  }
}

/**
 * Checks whether a Meta-scheduled Page post has been published (C5).
 */
export async function checkScheduledPostStatusOnGraph(
  externalPostId: string,
  pageAccessToken: string,
  version = 'v21.0'
): Promise<GraphResultBase & { isPublished?: boolean }> {
  try {
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(
      externalPostId
    )}?fields=is_published&access_token=${encodeURIComponent(pageAccessToken.trim())}`;
    const res = await fetch(url);
    const usage = parseMetaUsageHeaders(res.headers);
    const data = (await res.json()) as {
      is_published?: boolean;
      error?: { message?: string; code?: number };
    };
    if (!res.ok || data.error) {
      return {
        ok: false,
        error: data.error?.message ?? `HTTP ${res.status}`,
        errorCode: data.error?.code,
        httpStatus: res.status,
        hardStop: isHardStopMetaError(data.error?.code, res.status),
        usage,
      };
    }
    return { ok: true, isPublished: Boolean(data.is_published), usage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi kiểm tra trạng thái bài đăng' };
  }
}

/**
 * Cancels/deletes a scheduled post on Meta Pages API (C5).
 */
export async function deleteScheduledPostOnGraph(
  externalPostId: string,
  pageAccessToken: string,
  version = 'v21.0'
): Promise<GraphResultBase> {
  try {
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(
      externalPostId
    )}?access_token=${encodeURIComponent(pageAccessToken.trim())}`;
    const res = await fetch(url, { method: 'DELETE' });
    const usage = parseMetaUsageHeaders(res.headers);
    const data = (await res.json()) as { success?: boolean; error?: { message?: string; code?: number } };
    if (!res.ok || data.error) {
      return {
        ok: false,
        error: data.error?.message ?? `HTTP ${res.status}`,
        errorCode: data.error?.code,
        httpStatus: res.status,
        hardStop: isHardStopMetaError(data.error?.code, res.status),
        usage,
      };
    }
    return { ok: true, usage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi hủy bài trên Meta Pages API' };
  }
}

/**
 * Fetches valid v25.0 Page Insights metrics (C9):
 * Uses ONLY page_follows and page_media_view (drops unused page_views_total to avoid #100 failures).
 */
export async function fetchPageInsightsFromGraph(
  fbPageId: string,
  pageAccessToken: string,
  version = 'v21.0'
): Promise<GraphResultBase & { metrics?: GraphPageInsightsResult }> {
  if (!pageAccessToken.trim()) {
    return { ok: false, error: 'Thiếu Page Access Token' };
  }
  try {
    const metricsList = 'page_follows,page_media_view';
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(
      fbPageId
    )}/insights?metric=${metricsList}&period=day&access_token=${encodeURIComponent(pageAccessToken.trim())}`;
    const res = await fetch(url);
    const usage = parseMetaUsageHeaders(res.headers);
    const data = (await res.json()) as {
      data?: Array<{ name: string; values?: Array<{ value?: number }> }>;
      error?: { message?: string; code?: number };
    };
    if (!res.ok || data.error) {
      return {
        ok: false,
        error: data.error?.message ?? `HTTP ${res.status}`,
        errorCode: data.error?.code,
        httpStatus: res.status,
        hardStop: isHardStopMetaError(data.error?.code, res.status),
        usage,
      };
    }

    const result: GraphPageInsightsResult = {};
    for (const metric of data.data ?? []) {
      const latestVal = metric.values?.[metric.values.length - 1]?.value;
      if (typeof latestVal !== 'number') continue;
      if (metric.name === 'page_follows') result.followers = latestVal;
      else if (metric.name === 'page_media_view') result.views = latestVal;
    }

    return { ok: true, metrics: result, usage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi lấy Page Insights từ Meta' };
  }
}
