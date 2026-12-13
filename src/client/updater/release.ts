import type { UpdaterConfig } from './config.ts';
import type { UpdateErrorCode } from './texts.ts';

// The pure logic of the updater: no React, no Capacitor, so it is tested in plain Node (ADR 0005).

export interface AvailableRelease {
  version: string;
  notes: string;
  apk: { name: string; url: string; size: number };
  sha256Url: string;
}

export type CheckResult =
  | { kind: 'available'; release: AvailableRelease }
  | { kind: 'up-to-date' }
  | { kind: 'error'; code: UpdateErrorCode };

const NOTES_LIMIT = 4000;

/** "v1.42" or "1.42" to [1, 42]; null when it is not a dotted number. */
export function parseVersion(v: string): number[] | null {
  const bare = v.replace(/^[vV]/, '');
  if (!/^\d+(\.\d+)*$/.test(bare)) return null;
  return bare.split('.').map(Number);
}

/** Compares segment by segment as numbers (1.9 is before 1.10; 1.2 equals 1.2.0). Null when either side is not a version. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  const length = Math.max(pa.length, pb.length);
  for (let i = 0; i < length; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

export function isNewer(release: AvailableRelease, currentVersion: string): boolean {
  return compareVersions(release.version, currentVersion) === 1;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Reads GitHub's "latest release" JSON; null when it is not a usable release of this app. */
export function parseRelease(json: unknown, config: Pick<UpdaterConfig, 'repo' | 'apkName'>): AvailableRelease | null {
  if (!isRecord(json)) return null;
  if (json.draft === true || json.prerelease === true) return null;
  if (typeof json.tag_name !== 'string' || parseVersion(json.tag_name) === null) return null;
  const tag = json.tag_name;
  if (!Array.isArray(json.assets)) return null;
  const prefix = `https://github.com/${config.repo}/releases/download/`;

  const assets = json.assets.filter(isRecord);
  const apk = assets.find((a) => {
    if (typeof a.name !== 'string') return false;
    const m = config.apkName.exec(a.name);
    return m?.[1] !== undefined && compareVersions(m[1], tag) === 0;
  });
  if (!apk || typeof apk.name !== 'string' || typeof apk.browser_download_url !== 'string') return null;
  if (!apk.browser_download_url.startsWith(prefix)) return null;

  const sha = assets.find((a) => a.name === `${apk.name}.sha256`);
  if (!sha || typeof sha.browser_download_url !== 'string' || !sha.browser_download_url.startsWith(prefix)) return null;

  let notes = (typeof json.body === 'string' ? json.body : '').replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (notes.length > NOTES_LIMIT) notes = `${notes.slice(0, NOTES_LIMIT)}…`;

  return {
    version: tag.replace(/^[vV]/, ''),
    notes,
    apk: { name: apk.name, url: apk.browser_download_url, size: typeof apk.size === 'number' ? apk.size : 0 },
    sha256Url: sha.browser_download_url,
  };
}

/** True when an automatic check is due: never checked, the interval has passed, or the clock went back. */
export function shouldAutoCheck(now: number, lastCheckAt: number | null, intervalMs: number): boolean {
  if (lastCheckAt === null) return true;
  if (lastCheckAt > now) return true;
  return now - lastCheckAt >= intervalMs;
}

export function classifyHttpError(status: number, headers: { get(name: string): string | null }): UpdateErrorCode {
  if (status === 429) return 'rate-limited';
  if (status === 403 && headers.get('x-ratelimit-remaining') === '0') return 'rate-limited';
  return 'server';
}

/** Asks GitHub for the latest release. Never throws: every outcome is a CheckResult. */
export async function fetchLatestRelease(fetchFn: typeof fetch, config: UpdaterConfig, currentVersion: string): Promise<CheckResult> {
  let res: Response;
  try {
    // Only the Accept header, so the browser sends no CORS preflight.
    res = await fetchFn(`https://api.github.com/repos/${config.repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return { kind: 'error', code: 'offline' };
  }
  // No release published yet.
  if (res.status === 404) return { kind: 'up-to-date' };
  if (!res.ok) return { kind: 'error', code: classifyHttpError(res.status, res.headers) };
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  const release = parseRelease(json, config);
  if (!release) return { kind: 'error', code: 'no-update-file' };
  return isNewer(release, currentVersion) ? { kind: 'available', release } : { kind: 'up-to-date' };
}

/** Whether the "Nouvelle version" screen opens by itself: only from home, once per session, never over entered input. */
export function shouldOpenUpdateScreen(i: {
  route: string[];
  release: AvailableRelease | null;
  downloadStatus: string;
  skippedVersion: string | null;
  promptedThisSession: boolean;
  leaveGuarded: boolean;
}): boolean {
  if (i.route.length !== 0 || i.leaveGuarded || i.promptedThisSession) return false;
  // A download that finished in an earlier session is still waiting to be installed.
  if (i.downloadStatus === 'ready') return true;
  return i.release !== null && i.release.version !== i.skippedVersion && i.downloadStatus === 'idle';
}

const number1 = { fr: new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }), en: new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }) };
const number0 = { fr: new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }), en: new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }) };
const SIZE_UNITS = { fr: { mb: 'Mo', kb: 'ko', b: 'o' }, en: { mb: 'MB', kb: 'kB', b: 'B' } };

/** "12,4 Mo", "850 ko" in French, "12.4 MB", "850 kB" in English (1 MB = 1 000 000 bytes). */
export function formatSize(bytes: number, lang: 'fr' | 'en' = 'fr'): string {
  const u = SIZE_UNITS[lang];
  if (!Number.isFinite(bytes) || bytes < 0) return `0 ${u.b}`;
  if (bytes >= 1_000_000) return `${number1[lang].format(bytes / 1_000_000)} ${u.mb}`;
  if (bytes >= 1000) return `${number0[lang].format(bytes / 1000)} ${u.kb}`;
  return `${number0[lang].format(bytes)} ${u.b}`;
}

/** Whole percent 0 to 100, or null when the total is not known. */
export function progressPercent(bytes: number, total: number): number | null {
  if (!(total > 0)) return null;
  return Math.min(100, Math.max(0, Math.floor((bytes / total) * 100)));
}
