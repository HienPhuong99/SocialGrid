import { describe, expect, it } from 'vitest';
import { countSpintaxVariations, resolveSpintax } from '../shared/spintax.js';
import { buildUtf8BomCsv, escapeCsvCell } from '../server/csv.js';

describe('Spintax utilities', () => {
  it('resolves simple and nested spintax deterministically with custom rng', () => {
    const template = '{Xin chào|Chào bạn} {cả nhà|anh chị}!';
    expect(resolveSpintax(template, () => 0)).toBe('Xin chào cả nhà!');
    expect(resolveSpintax(template, () => 0.99)).toBe('Chào bạn anh chị!');
  });

  it('counts spintax combinations accurately', () => {
    expect(countSpintaxVariations('Không có spintax')).toBe(1);
    expect(countSpintaxVariations('{A|B|C} và {1|2}')).toBe(6);
  });
});

describe('CSV UTF-8 BOM serializer', () => {
  it('escapes quotes, commas, and newlines properly', () => {
    expect(escapeCsvCell('Bình thường')).toBe('Bình thường');
    expect(escapeCsvCell('Có, dấu phẩy')).toBe('"Có, dấu phẩy"');
    expect(escapeCsvCell('Có "ngoặc kép"')).toBe('"Có ""ngoặc kép"""');
  });

  it('prefixes output with UTF-8 BOM for Vietnamese Excel compatibility', () => {
    const csv = buildUtf8BomCsv(['Tên page', 'Lượt xem'], [['Phần Mềm, A', 474]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Tên page,Lượt xem');
    expect(csv).toContain('"Phần Mềm, A",474');
  });
});
