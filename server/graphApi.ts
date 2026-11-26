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

export async function fetchGroupsFromGraph(
  token: string,
  version = 'v21.0'
): Promise<GraphResultBase & { groups?: GraphGroupInfo[] }> {
  try {
    const fields = 'id,name,member_count,privacy';
    const url = `https://graph.facebook.com/${version}/me/groups?fields=${fields}&limit=100&access_token=${encodeURIComponent(token.trim())}`;
    const res = await fetch(url);
    const usage = parseMetaUsageHeaders(res.headers);
    const data = (await res.json()) as {
      data?: GraphGroupInfo[];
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
    return { ok: true, groups: data.data ?? [], usage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi kết nối Meta Graph API' };
  }
}

export async function publishPostToGraph(
  targetId: string,
  token: string,
  message: string,
  link?: string,
  version = 'v21.0'
): Promise<GraphResultBase & { postId?: string }> {
  try {
    const body = new URLSearchParams();
    body.set('message', message);
    if (link?.trim()) body.set('link', link.trim());
    body.set('access_token', token.trim());

    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(targetId)}/feed`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const usage = parseMetaUsageHeaders(res.headers);
    const data = (await res.json()) as {
      id?: string;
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
    return { ok: true, postId: data.id, usage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi kết nối Meta Graph API' };
  }
}
