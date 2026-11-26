export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildUtf8BomCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Auto-detects comma vs semicolon delimiter from the header line (C7: Vietnamese Excel uses ';').
 */
export function detectCsvDelimiter(rawText: string): ',' | ';' {
  const clean = rawText.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas += 1;
      else if (ch === ';') semis += 1;
    }
  }
  return semis > commas ? ';' : ',';
}

/**
 * RFC-4180 compliant CSV parser (C7):
 * - Strips UTF-8 BOM
 * - Auto-detects ',' or ';' delimiter
 * - Supports quoted fields containing delimiters, escaped quotes (""), and embedded newlines
 */
export function parseCsv(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  if (!text.trim()) return [];

  const delimiter = detectCsvDelimiter(text);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  // Drop trailing completely empty rows
  return rows.filter((row) => row.some((cell) => cell.trim() !== ''));
}

/**
 * Parses CSV date/time strings in formats:
 * - ISO-8601 (e.g. 2026-12-01T09:30:00+07:00 or Z)
 * - YYYY-MM-DD HH:mm (assumed Asia/Ho_Chi_Minh UTC+07:00)
 * - DD/MM/YYYY HH:mm (Vietnamese Excel format, assumed UTC+07:00)
 * Returns ISO-8601 UTC string or null if invalid.
 */
export function parseFlexibleDateTimeToIso(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // DD/MM/YYYY HH:mm(:ss)?
  const viMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (viMatch) {
    const day = Number(viMatch[1]);
    const month = Number(viMatch[2]);
    const year = Number(viMatch[3]);
    const hour = Number(viMatch[4]);
    const minute = Number(viMatch[5]);
    const second = Number(viMatch[6] ?? '0');
    return buildVnUtcIso(year, month, day, hour, minute, second);
  }

  // YYYY-MM-DD HH:mm(:ss)? (no timezone suffix -> interpret as UTC+07:00)
  const ymdMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const hour = Number(ymdMatch[4]);
    const minute = Number(ymdMatch[5]);
    const second = Number(ymdMatch[6] ?? '0');
    return buildVnUtcIso(year, month, day, hour, minute, second);
  }

  // Fallback: standard ISO with timezone
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function buildVnUtcIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number
): string | null {
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  const utcMs = Date.UTC(year, month - 1, day, hour - 7, minute, second);
  const check = new Date(utcMs + 7 * 3600_000);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return new Date(utcMs).toISOString();
}
