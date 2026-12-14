import { App } from '@capacitor/app';
import { useSyncExternalStore } from 'react';
import { isAndroidApp } from '../native.ts';
import { navigate } from '../router.ts';
import { updaterConfig } from './config.ts';
import { AppUpdater, errorCode, type BuildInfo, type DownloadState } from './plugin.ts';
import { fetchLatestRelease, shouldAutoCheck, type AvailableRelease } from './release.ts';
import { appName, notificationTexts, type UpdateErrorCode } from './texts.ts';

// The updater's state and side effects (ADR 0005). Every call is fire-and-forget inside try/catch: the updater never blocks
// the app, and an automatic check never shows an error.

export interface UpdaterState {
  /** Android and not a debug build. */
  enabled: boolean;
  build: BuildInfo | null;
  check:
    | { status: 'idle' | 'checking' | 'up-to-date' }
    | { status: 'available'; release: AvailableRelease }
    | { status: 'error'; code: UpdateErrorCode };
  /** The last check was started by the user: only then are errors shown. */
  manual: boolean;
  download: DownloadState;
  canInstall: boolean;
  notificationsDenied: boolean;
  /** An error from a download or install action. */
  actionError: UpdateErrorCode | null;
  waitingForInstallPermission: boolean;
  promptedThisSession: boolean;
  /** The update screen was opened by itself (from home) or from a notification: its back arrow goes home. */
  autoOpened: boolean;
}

let state: UpdaterState = {
  enabled: false,
  build: null,
  check: { status: 'idle' },
  manual: false,
  download: { status: 'idle' },
  canInstall: true,
  notificationsDenied: false,
  actionError: null,
  waitingForInstallPermission: false,
  promptedThisSession: false,
  autoOpened: false,
};
const listeners = new Set<() => void>();
let autoInstallAfterDownload = false;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let started = false;
let verifyingSince: number | null = null;
/** A verification takes a second or two: past this, the native side is stuck and the state is dropped. */
const VERIFY_TIMEOUT_MS = 60_000;

function update(patch: Partial<UpdaterState>): void {
  state = { ...state, ...patch };
  if (state.download.status === 'verifying') verifyingSince ??= Date.now();
  else verifyingSince = null;
  listeners.forEach((l) => l());
  syncPolling();
}

export function useUpdater(): UpdaterState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(`${updaterConfig.storagePrefix}${key}`);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(`${updaterConfig.storagePrefix}${key}`, value);
  } catch {
    // Storage unavailable: the update just gets checked more often.
  }
}

function lastCheckAt(): number | null {
  const raw = storageGet('lastCheckAt');
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function asErrorCode(code: string | undefined): UpdateErrorCode {
  return (code ?? 'unknown') as UpdateErrorCode;
}

/** Polls the native state once a second while a download or its verification runs and the app is on screen. */
function syncPolling(): void {
  const busy = state.download.status === 'downloading' || state.download.status === 'verifying';
  const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
  if (busy && visible) {
    if (pollTimer === undefined) pollTimer = setInterval(tick, 1000);
  } else if (pollTimer !== undefined) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }
}

function tick(): void {
  if (verifyingSince !== null && Date.now() - verifyingSince > VERIFY_TIMEOUT_MS) {
    verifyingSince = null;
    void cancelDownload();
    return;
  }
  void refreshDownload();
}

async function refreshDownload(): Promise<void> {
  try {
    onDownloadState(await AppUpdater.getDownloadState());
  } catch {
    // The native side did not answer: keep the last known state.
  }
}

async function refreshCanInstall(): Promise<void> {
  try {
    update({ canInstall: (await AppUpdater.canInstall()).allowed });
  } catch {
    // Keep the last known answer.
  }
}

function onDownloadState(next: DownloadState): void {
  const was = state.download.status;
  const patch: Partial<UpdaterState> = { download: next };
  update(patch);
  if (next.status === 'ready' && was !== 'ready' && autoInstallAfterDownload && document.visibilityState === 'visible') {
    // "Mettre à jour" was the only tap: the install starts as soon as the file is checked.
    autoInstallAfterDownload = false;
    void install();
  } else if (next.status !== 'ready' && next.status !== 'downloading' && next.status !== 'verifying') {
    autoInstallAfterDownload = false;
  }
  // Ready while the app was in the background: the install starts when the user comes back (onResume).
}

export function initUpdater(): void {
  if (!isAndroidApp || started) return;
  started = true;
  void (async () => {
    try {
      const build = await AppUpdater.getBuildInfo();
      update({ build, enabled: !build.debuggable });
    } catch {
      return;
    }
    try {
      await AppUpdater.addListener('downloadStateChanged', onDownloadState);
      await AppUpdater.addListener('installRequested', () => void installFromNotification());
      void App.addListener('resume', () => void onResume()).catch(() => undefined);
      document.addEventListener('visibilitychange', syncPolling);
    } catch {
      // Without the listeners the screen still polls.
    }
    await refreshDownload();
    await refreshCanInstall();
    try {
      if ((await AppUpdater.takeInstallRequest()).requested) void installFromNotification();
    } catch {
      // Nothing to install.
    }
    if (state.enabled && shouldAutoCheck(Date.now(), lastCheckAt(), updaterConfig.checkIntervalMs)) void checkNow(false);
  })().catch(() => undefined);
}

export async function checkNow(manual: boolean): Promise<void> {
  if (!state.enabled || !state.build || state.check.status === 'checking') return;
  update({ check: { status: 'checking' }, manual });
  try {
    const result = await fetchLatestRelease(fetch, updaterConfig, state.build.versionName);
    if (result.kind === 'available') {
      storageSet('lastCheckAt', String(Date.now()));
      update({ check: { status: 'available', release: result.release } });
    } else if (result.kind === 'up-to-date') {
      storageSet('lastCheckAt', String(Date.now()));
      update({ check: { status: 'up-to-date' } });
    } else {
      // An offline check is not recorded, so the next opening tries again.
      if (result.code === 'rate-limited') storageSet('lastCheckAt', String(Date.now()));
      update({ check: manual ? { status: 'error', code: result.code } : { status: 'idle' } });
    }
  } catch {
    update({ check: manual ? { status: 'error', code: 'unknown' } : { status: 'idle' } });
  }
}

export async function startDownload(): Promise<void> {
  if (!state.enabled || state.check.status !== 'available') return;
  const release = state.check.release;
  update({ actionError: null });
  try {
    // Ask right when the user taps "Mettre à jour", so the question makes sense; the download goes on whatever the answer.
    try {
      const permission = await AppUpdater.getNotificationPermission();
      if (permission.state === 'prompt') {
        const asked = await AppUpdater.requestNotificationPermission();
        update({ notificationsDenied: asked.state !== 'granted' });
      } else {
        update({ notificationsDenied: permission.state !== 'granted' });
      }
    } catch {
      // Continue without notifications.
    }
    autoInstallAfterDownload = true;
    await AppUpdater.startDownload({
      version: release.version,
      apkUrl: release.apk.url,
      sha256Url: release.sha256Url,
      fileName: release.apk.name,
      texts: notificationTexts(appName(), release.version),
    });
    await refreshDownload();
  } catch (e) {
    autoInstallAfterDownload = false;
    update({ actionError: asErrorCode(errorCode(e)) });
  }
}

export async function cancelDownload(): Promise<void> {
  autoInstallAfterDownload = false;
  try {
    await AppUpdater.cancelDownload();
  } catch {
    // The state is refreshed below either way.
  }
  update({ download: { status: 'idle' }, actionError: null });
}

export async function install(): Promise<void> {
  try {
    if (!(await AppUpdater.canInstall()).allowed) {
      update({ canInstall: false, waitingForInstallPermission: true });
      return;
    }
    update({ canInstall: true, waitingForInstallPermission: false, actionError: null });
    await AppUpdater.install();
  } catch (e) {
    const code = asErrorCode(errorCode(e));
    if (code === 'install-not-allowed') update({ canInstall: false, waitingForInstallPermission: true });
    else update({ actionError: code });
  }
}

export async function openInstallSettings(): Promise<void> {
  try {
    await AppUpdater.openInstallSettings();
  } catch (e) {
    update({ actionError: asErrorCode(errorCode(e)) });
  }
}

async function onResume(): Promise<void> {
  try {
    await refreshCanInstall();
    await refreshDownload();
    if (state.waitingForInstallPermission && state.canInstall && state.download.status === 'ready') {
      // Back from Android's settings page with the permission given: go on with the install.
      update({ waitingForInstallPermission: false });
      void install();
    } else if (autoInstallAfterDownload && state.download.status === 'ready') {
      // The download ended while the app was in the background: finish the one-tap update now.
      autoInstallAfterDownload = false;
      void install();
    }
    if (state.enabled && shouldAutoCheck(Date.now(), lastCheckAt(), updaterConfig.checkIntervalMs)) void checkNow(false);
  } catch {
    // Nothing to do: the next resume tries again.
  }
}

async function installFromNotification(): Promise<void> {
  try {
    update({ autoOpened: true });
    navigate(updaterConfig.screenPath);
    await refreshDownload();
    if (state.download.status === 'ready') await install();
  } catch {
    // The screen is open: the user can tap "Installer".
  }
}

export function skipVersion(version: string): void {
  storageSet('skippedVersion', version);
}

export function skippedVersion(): string | null {
  return storageGet('skippedVersion');
}

/** The screen was shown this session; `auto` when it opened by itself, so its back arrow goes home. */
export function markPrompted(auto = false): void {
  if (!state.promptedThisSession || (auto && !state.autoOpened)) {
    update({ promptedThisSession: true, ...(auto ? { autoOpened: true } : {}) });
  }
}

/** Opens the update screen from Réglages: its back arrow goes back to Réglages. */
export function openFromSettings(): void {
  update({ autoOpened: false });
  navigate(updaterConfig.screenPath);
}

/** "Mettre à jour" outside the update screen: opens it to show the progress, and starts what comes next. */
export function updateNow(): void {
  openFromSettings();
  const status = state.download.status;
  if (status === 'ready') void install();
  else if (status === 'idle' || status === 'failed') void startDownload();
}

export function dismissActionError(): void {
  update({ actionError: null });
}
