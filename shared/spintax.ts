/**
 * Resolves nested spintax expressions such as:
 * "{Xin chào|Chào bạn|Hello} cả nhà! {Ưu đãi|Khuyến mãi} hôm nay cực tốt."
 */
export function resolveSpintax(template: string, rng: () => number = Math.random): string {
  if (!template) return '';
  let result = template;
  const pattern = /\{([^{}]+)\}/g;
  let guard = 0;

  while (pattern.test(result) && guard < 20) {
    result = result.replace(pattern, (_match, group: string) => {
      const options = group.split('|');
      const idx = Math.floor(rng() * options.length);
      return options[Math.min(idx, options.length - 1)] ?? '';
    });
    guard += 1;
  }

  return result.trim();
}

export function countSpintaxVariations(template: string): number {
  if (!template) return 0;
  const matches = template.match(/\{([^{}]+)\}/g);
  if (!matches) return 1;
  return matches.reduce((acc, token) => {
    const inner = token.slice(1, -1);
    const count = inner.split('|').length;
    return Math.min(acc * Math.max(count, 1), 99999);
  }, 1);
}
