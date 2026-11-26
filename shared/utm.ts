export interface UtmParams {
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
}

/**
 * Safely appends UTM parameters to a valid http(s) URL (C1: pure helper, DB stores single link_url).
 */
export function buildUtmUrl(rawUrl: string, utm: UtmParams): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return trimmed;
  }

  const pairs: Array<[string, string | undefined]> = [
    ['utm_source', utm.source],
    ['utm_medium', utm.medium],
    ['utm_campaign', utm.campaign],
    ['utm_content', utm.content],
  ];

  for (const [key, val] of pairs) {
    const clean = val?.trim();
    if (clean) {
      parsed.searchParams.set(key, clean);
    }
  }

  return parsed.toString();
}
