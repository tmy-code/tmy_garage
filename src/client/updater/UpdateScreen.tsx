import { useEffect } from 'react';
import { Layout } from '../components.tsx';
import { useT } from '../i18n.ts';
import { goBack } from '../router.ts';
import { formatSize, progressPercent } from './release.ts';
import { cancelDownload, checkNow, markPrompted, openInstallSettings, install, skipVersion, startDownload, useUpdater } from './store.ts';
import { updateErrorText } from './texts.ts';
import './updater.css';

/** The "Nouvelle version" screen: what is new, the download, then the install (ADR 0005). */
export function UpdateScreen() {
  const t = useT();
  const UI = t.updater;
  const lang = t.lang;
  const u = useUpdater();
  const release = u.check.status === 'available' ? u.check.release : null;
  const current = u.build?.versionName ?? '';
  const status = u.download.status;

  useEffect(() => {
    markPrompted();
  }, []);

  // Opened with nothing known (a link, or a restart): look for the release.
  useEffect(() => {
    if (u.enabled && u.check.status !== 'available' && u.check.status !== 'checking' && status === 'idle') void checkNow(true);
    // Only on opening, and when the updater becomes ready.
  }, [u.enabled]);

  // A failure left by an earlier session says nothing about a different, newer release.
  const staleFailure = status === 'failed' && release !== null && u.download.version !== undefined && u.download.version !== release.version;
  const errorCode = u.actionError ?? (status === 'failed' && !staleFailure ? (u.download.code ?? 'unknown') : null);
  const back = u.autoOpened ? '/' : '/settings';

  function retry() {
    if (release) void startDownload();
    else void cancelDownload().then(() => checkNow(true));
  }

  function later() {
    goBack('/');
  }

  const laterButton = (
    <button type="button" className="button" onClick={later}>
      {UI.later}
    </button>
  );

  if (status === 'downloading') {
    const { bytes = 0, total = 0 } = u.download;
    const percent = progressPercent(bytes, total);
    const line =
      percent === null ? UI.downloading : UI.downloadingProgress(UI.percent(percent), formatSize(bytes, lang), formatSize(total, lang));
    return (
      <Layout title={UI.screenTitle} back={back}>
        <progress className="update-progress" value={percent === null ? undefined : percent} max={100} aria-label={UI.downloadingLabel} />
        <p className="update-meta">{line}</p>
        {u.download.waitingForNetwork ? <p className="update-meta">{UI.waitingForNetwork}</p> : null}
        <p className="update-meta">{u.notificationsDenied ? UI.hintNoNotifications : UI.hintNotifications}</p>
        <div className="sticky-actions">
          <div className="actions">
            <button type="button" className="button" onClick={() => void cancelDownload()}>
              {UI.cancelDownload}
            </button>
            <button type="button" className="button button-primary" onClick={later}>
              {UI.keepUsing}
            </button>
          </div>
        </div>
      </Layout>
    );
  }

  if (status === 'verifying') {
    return (
      <Layout title={UI.screenTitle} back={back}>
        <p role="status">{UI.verifying}</p>
      </Layout>
    );
  }

  if (status === 'ready') {
    const version = u.download.version ?? release?.version ?? '';
    return (
      <Layout title={UI.screenTitle} back={back}>
        {version ? <p className="update-meta">{UI.version(version)}</p> : null}
        {u.actionError && u.actionError !== 'install-not-allowed' ? (
          <p className="banner banner-error" role="alert">
            {updateErrorText(u.actionError)}
          </p>
        ) : null}
        {u.waitingForInstallPermission ? (
          <div className="banner banner-info" role="status">
            <p>{updateErrorText('install-not-allowed')}</p>
            <p>{UI.installPermissionHint}</p>
          </div>
        ) : null}
        <div className="sticky-actions">
          <div className="actions">
            {u.waitingForInstallPermission ? (
              <button type="button" className="button button-primary" onClick={() => void openInstallSettings()}>
                {UI.openAndroidSettings}
              </button>
            ) : (
              <button type="button" className="button button-primary" onClick={() => void install()}>
                {UI.install}
              </button>
            )}
            {laterButton}
          </div>
        </div>
      </Layout>
    );
  }

  // Idle or failed.
  const errorBanner = errorCode ? (
    <p className="banner banner-error" role="alert">
      {updateErrorText(errorCode)}
    </p>
  ) : null;
  const canRetry = errorCode !== 'signature-mismatch';

  if (release) {
    return (
      <Layout title={UI.screenTitle} back={back}>
        {errorBanner}
        <p className="update-meta">{UI.versionAndSize(release.version, formatSize(release.apk.size, lang))}</p>
        {current ? <p className="update-meta">{UI.currentVersion(current)}</p> : null}
        <h2>{UI.notesTitle}</h2>
        <div className="update-notes">{release.notes === '' ? UI.noNotes : release.notes}</div>
        <div className="sticky-actions">
          <div className="actions">
            {canRetry ? (
              <button type="button" className="button button-primary" onClick={() => void startDownload()}>
                {errorCode ? UI.retry : UI.download}
              </button>
            ) : null}
            {laterButton}
          </div>
          <button
            type="button"
            className="button button-block update-skip"
            onClick={() => {
              skipVersion(release.version);
              goBack('/');
            }}
          >
            {UI.skip}
          </button>
          <p className="update-meta">{UI.skipHint}</p>
        </div>
      </Layout>
    );
  }

  if (errorCode || u.check.status === 'error') {
    const code = errorCode ?? (u.check.status === 'error' ? u.check.code : 'unknown');
    return (
      <Layout title={UI.screenTitle} back={back}>
        <p className="banner banner-error" role="alert">
          {updateErrorText(code)}
        </p>
        <div className="actions">
          {code !== 'signature-mismatch' ? (
            <button type="button" className="button button-primary" onClick={retry}>
              {UI.retry}
            </button>
          ) : null}
          {laterButton}
        </div>
      </Layout>
    );
  }

  if (u.check.status === 'up-to-date') {
    return (
      <Layout title={UI.screenTitle} back={back}>
        <p className="banner banner-ok" role="status">
          {UI.upToDate(current)}
        </p>
      </Layout>
    );
  }

  return (
    <Layout title={UI.screenTitle} back={back}>
      <p className="empty loading" role="status">
        {UI.loading}
      </p>
    </Layout>
  );
}
