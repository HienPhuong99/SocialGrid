import { describe, expect, it } from 'vitest';
import {
  computeRandomJitterMs,
  fingerprintContent,
  isHardStopMetaError,
  normalizeSafetyConfig,
  parseMetaUsageHeaders,
} from '../server/safetyGuard.js';

describe('SafeGuard Engine unit tests (S1–S4 & F1)', () => {
  it('F1 + S1: converts delaySeconds honestly to milliseconds (×1000) with jitter bounds', () => {
    const cfg = normalizeSafetyConfig(undefined, 10);
    expect(cfg.delayMinSeconds).toBe(10);
    expect(cfg.delayMaxSeconds).toBe(10);
    expect(computeRandomJitterMs(10, 10)).toBe(10_000);

    const jitterMin = computeRandomJitterMs(30, 60, () => 0);
    const jitterMax = computeRandomJitterMs(30, 60, () => 1);
    expect(jitterMin).toBe(30_000);
    expect(jitterMax).toBe(60_000);
  });

  it('S3: produces identical SHA-256 fingerprint regardless of casing or extra whitespace', () => {
    const h1 = fingerprintContent('  Xin   Chào   Cả Nhà! ');
    const h2 = fingerprintContent('xin chào cả nhà!');
    expect(h1).toBe(h2);
    expect(h1.length).toBe(24);
  });

  it('S4: parses X-App-Usage and X-Business-Use-Case-Usage headers and detects 80%+ throttle threshold', () => {
    const headersLow = new Headers({
      'x-app-usage': JSON.stringify({ call_count: 25, total_cputime: 10, total_time: 12 }),
    });
    expect(parseMetaUsageHeaders(headersLow).shouldThrottle).toBe(false);

    const headersHigh = new Headers({
      'x-business-use-case-usage': JSON.stringify({
        '123456': [{ call_count: 85, total_cputime: 40, total_time: 50, estimated_time_to_regain_access: 0 }],
      }),
    });
    const telemetry = parseMetaUsageHeaders(headersHigh);
    expect(telemetry.maxUsagePercent).toBe(85);
    expect(telemetry.shouldThrottle).toBe(true);
  });

  it('S4: triggers hard-stop circuit breaker on Meta error 368, 613, 190, and HTTP 429', () => {
    expect(isHardStopMetaError(368, 400)).toBe(true);
    expect(isHardStopMetaError(613, 400)).toBe(true);
    expect(isHardStopMetaError(190, 401)).toBe(true);
    expect(isHardStopMetaError(undefined, 429)).toBe(true);
    expect(isHardStopMetaError(100, 400)).toBe(false);
  });
});
