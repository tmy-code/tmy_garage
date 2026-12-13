import { describe, expect, it } from 'vitest';
import { updaterConfig } from './config.ts';
import {
  classifyHttpError,
  compareVersions,
  fetchLatestRelease,
  formatSize,
  isNewer,
  parseRelease,
  parseVersion,
  progressPercent,
  shouldAutoCheck,
  shouldOpenUpdateScreen,
  type AvailableRelease,
} from './release.ts';

const BASE = 'https://github.com/tmy-code/tmy_garage/releases/download/v1.5/';

function releaseJson(overrides: Record<string, unknown> = {}) {
  return {
    tag_name: 'v1.5',
    draft: false,
    prerelease: false,
    body: '- Ajoute les rayons',
    assets: [
      { name: 'tmy_garage-1.5.apk', size: 12_400_000, browser_download_url: `${BASE}tmy_garage-1.5.apk` },
      { name: 'tmy_garage-1.5.apk.sha256', size: 90, browser_download_url: `${BASE}tmy_garage-1.5.apk.sha256` },
    ],
    ...overrides,
  };
}

function available(version = '1.5'): AvailableRelease {
  return { version, notes: '', apk: { name: `tmy_garage-${version}.apk`, url: `${BASE}x.apk`, size: 1 }, sha256Url: `${BASE}x.sha256` };
}

describe('parseVersion', () => {
  it('reads dotted numbers with or without a leading v', () => {
    expect(parseVersion('v1.42')).toEqual([1, 42]);
    expect(parseVersion('V2')).toEqual([2]);
    expect(parseVersion('1.0')).toEqual([1, 0]);
  });
  it('refuses anything else', () => {
    expect(parseVersion('')).toBeNull();
    expect(parseVersion('1.x')).toBeNull();
    expect(parseVersion('v')).toBeNull();
    expect(parseVersion('1.2.')).toBeNull();
  });
});

describe('compareVersions', () => {
  it('compares segments as numbers', () => {
    expect(compareVersions('1.9', '1.10')).toBe(-1);
    expect(compareVersions('1.10', '1.9')).toBe(1);
  });
  it('treats missing segments as 0 and ignores the v', () => {
    expect(compareVersions('v1.5', '1.5.0')).toBe(0);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
  });
  it('returns null for an invalid side', () => {
    expect(compareVersions('abc', '1.0')).toBeNull();
    expect(compareVersions('1.0', '')).toBeNull();
  });
});

describe('isNewer', () => {
  it('is true only for a strictly newer version', () => {
    expect(isNewer(available('1.6'), '1.5')).toBe(true);
    expect(isNewer(available('1.5'), '1.5')).toBe(false);
    expect(isNewer(available('1.4'), '1.5')).toBe(false);
    expect(isNewer(available('1.5'), 'dev')).toBe(false);
  });
});

describe('parseRelease', () => {
  it('accepts a valid release', () => {
    const r = parseRelease(releaseJson(), updaterConfig);
    expect(r).toEqual({
      version: '1.5',
      notes: '- Ajoute les rayons',
      apk: { name: 'tmy_garage-1.5.apk', url: `${BASE}tmy_garage-1.5.apk`, size: 12_400_000 },
      sha256Url: `${BASE}tmy_garage-1.5.apk.sha256`,
    });
  });
  it('refuses a draft or a prerelease', () => {
    expect(parseRelease(releaseJson({ draft: true }), updaterConfig)).toBeNull();
    expect(parseRelease(releaseJson({ prerelease: true }), updaterConfig)).toBeNull();
  });
  it('refuses a release without the APK', () => {
    expect(parseRelease(releaseJson({ assets: [] }), updaterConfig)).toBeNull();
  });
  it('refuses an APK served from another repository', () => {
    const other = 'https://github.com/someone/else/releases/download/v1.5/';
    const assets = [
      { name: 'tmy_garage-1.5.apk', size: 1, browser_download_url: `${other}tmy_garage-1.5.apk` },
      { name: 'tmy_garage-1.5.apk.sha256', size: 1, browser_download_url: `${BASE}tmy_garage-1.5.apk.sha256` },
    ];
    expect(parseRelease(releaseJson({ assets }), updaterConfig)).toBeNull();
  });
  it('refuses a release without the checksum', () => {
    const assets = [{ name: 'tmy_garage-1.5.apk', size: 1, browser_download_url: `${BASE}tmy_garage-1.5.apk` }];
    expect(parseRelease(releaseJson({ assets }), updaterConfig)).toBeNull();
  });
  it('refuses a tag that differs from the asset version', () => {
    expect(parseRelease(releaseJson({ tag_name: 'v1.6' }), updaterConfig)).toBeNull();
  });
  it('refuses what is not a release object', () => {
    expect(parseRelease('x', updaterConfig)).toBeNull();
    expect(parseRelease(null, updaterConfig)).toBeNull();
    expect(parseRelease([], updaterConfig)).toBeNull();
  });
  it('strips HTML comments and carriage returns from the notes', () => {
    const r = parseRelease(releaseJson({ body: '<!-- hidden -->\r\n- Un\r\n- Deux  ' }), updaterConfig);
    expect(r?.notes).toBe('- Un\n- Deux');
  });
  it('cuts very long notes', () => {
    const r = parseRelease(releaseJson({ body: 'a'.repeat(5000) }), updaterConfig);
    expect(r?.notes.length).toBe(4001);
    expect(r?.notes.endsWith('…')).toBe(true);
  });
  it('accepts a missing body', () => {
    expect(parseRelease(releaseJson({ body: null }), updaterConfig)?.notes).toBe('');
  });
});

describe('shouldAutoCheck', () => {
  const H = 3_600_000;
  it('checks when never checked', () => expect(shouldAutoCheck(1000, null, 6 * H)).toBe(true));
  it('waits within the interval', () => expect(shouldAutoCheck(5 * H, 0, 6 * H)).toBe(false));
  it('checks exactly at the interval', () => expect(shouldAutoCheck(6 * H, 0, 6 * H)).toBe(true));
  it('checks after the interval', () => expect(shouldAutoCheck(7 * H, 0, 6 * H)).toBe(true));
  it('checks when the clock went back', () => expect(shouldAutoCheck(1000, 5000, 6 * H)).toBe(true));
});

describe('classifyHttpError', () => {
  const headers = (v: string | null) => ({ get: (name: string) => (name === 'x-ratelimit-remaining' ? v : null) });
  it('maps 429 to rate-limited', () => expect(classifyHttpError(429, headers(null))).toBe('rate-limited'));
  it('maps 403 with no calls left to rate-limited', () => expect(classifyHttpError(403, headers('0'))).toBe('rate-limited'));
  it('maps another 403 to server', () => expect(classifyHttpError(403, headers(null))).toBe('server'));
  it('maps 500 to server', () => expect(classifyHttpError(500, headers(null))).toBe('server'));
});

describe('fetchLatestRelease', () => {
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    (async () => new Response(JSON.stringify(body), { status, headers })) as unknown as typeof fetch;

  it('says offline when the request throws', async () => {
    const f = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await fetchLatestRelease(f, updaterConfig, '1.4')).toEqual({ kind: 'error', code: 'offline' });
  });
  it('says up to date on 404 (no release yet)', async () => {
    expect(await fetchLatestRelease(json(404, {}), updaterConfig, '1.4')).toEqual({ kind: 'up-to-date' });
  });
  it('says rate-limited on 403 with no calls left', async () => {
    const f = json(403, {}, { 'x-ratelimit-remaining': '0' });
    expect(await fetchLatestRelease(f, updaterConfig, '1.4')).toEqual({ kind: 'error', code: 'rate-limited' });
  });
  it('finds a newer release', async () => {
    const r = await fetchLatestRelease(json(200, releaseJson()), updaterConfig, '1.4');
    expect(r.kind).toBe('available');
    if (r.kind === 'available') expect(r.release.version).toBe('1.5');
  });
  it('says up to date for the same version', async () => {
    expect(await fetchLatestRelease(json(200, releaseJson()), updaterConfig, '1.5')).toEqual({ kind: 'up-to-date' });
  });
  it('says no-update-file for a junk answer', async () => {
    expect(await fetchLatestRelease(json(200, { hello: 'world' }), updaterConfig, '1.4')).toEqual({ kind: 'error', code: 'no-update-file' });
  });
});

describe('shouldOpenUpdateScreen', () => {
  const base = { route: [] as string[], release: available(), downloadStatus: 'idle', skippedVersion: null, promptedThisSession: false, leaveGuarded: false };
  it('opens from home for a new release', () => expect(shouldOpenUpdateScreen(base)).toBe(true));
  it('does not open away from home', () => expect(shouldOpenUpdateScreen({ ...base, route: ['reglages'] })).toBe(false));
  it('does not open over a guarded screen', () => expect(shouldOpenUpdateScreen({ ...base, leaveGuarded: true })).toBe(false));
  it('opens once per session', () => expect(shouldOpenUpdateScreen({ ...base, promptedThisSession: true })).toBe(false));
  it('does not open without a release', () => expect(shouldOpenUpdateScreen({ ...base, release: null })).toBe(false));
  it('does not open for a skipped version', () => expect(shouldOpenUpdateScreen({ ...base, skippedVersion: '1.5' })).toBe(false));
  it('does not open while a download runs', () => expect(shouldOpenUpdateScreen({ ...base, downloadStatus: 'downloading' })).toBe(false));
  it('opens for a download finished in an earlier session', () => {
    expect(shouldOpenUpdateScreen({ ...base, release: null, downloadStatus: 'ready' })).toBe(true);
    expect(shouldOpenUpdateScreen({ ...base, release: null, downloadStatus: 'ready', promptedThisSession: true })).toBe(false);
    expect(shouldOpenUpdateScreen({ ...base, release: null, downloadStatus: 'ready', route: ['magasins'] })).toBe(false);
  });
});

describe('formatSize', () => {
  it('writes megabytes with a French decimal comma', () => expect(formatSize(12_400_000)).toBe('12,4 Mo'));
  it('writes kilobytes without decimals', () => expect(formatSize(850_000)).toBe('850 ko'));
  it('writes small sizes in bytes', () => expect(formatSize(90)).toBe('90 o'));
  it('survives nonsense', () => expect(formatSize(-1)).toBe('0 o'));
});

describe('progressPercent', () => {
  it('is null when the total is unknown', () => {
    expect(progressPercent(10, 0)).toBeNull();
    expect(progressPercent(10, -1)).toBeNull();
  });
  it('floors the percentage', () => expect(progressPercent(459, 1000)).toBe(45));
  it('clamps to 0-100', () => {
    expect(progressPercent(2000, 1000)).toBe(100);
    expect(progressPercent(-5, 1000)).toBe(0);
  });
});

describe('formatSize in English', () => {
  it('uses a decimal point and MB', () => expect(formatSize(12_400_000, 'en')).toBe('12.4 MB'));
  it('uses kB and B', () => {
    expect(formatSize(850_000, 'en')).toBe('850 kB');
    expect(formatSize(12, 'en')).toBe('12 B');
  });
});
