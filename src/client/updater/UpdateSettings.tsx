import { useT } from '../i18n.ts';
import { isAndroidApp } from '../native.ts';
import { checkNow, updateNow, useUpdater } from './store.ts';
import { updateErrorText } from './texts.ts';

/** The "Application" block of Réglages: the version and the manual check for an update (ADR 0005). */
export function UpdateSettings() {
  const UI = useT().updater;
  const u = useUpdater();
  const version = u.build?.versionName ?? '';

  if (!isAndroidApp) {
    return (
      <section>
        <h2>{UI.settingsTitle}</h2>
        <p>{UI.settingsWeb}</p>
      </section>
    );
  }

  if (u.build?.debuggable) {
    return (
      <section>
        <h2>{UI.settingsTitle}</h2>
        <p>{UI.settingsTest(version)}</p>
        <button type="button" className="button button-block" disabled>
          {UI.check}
        </button>
        <p className="field-hint">{UI.testHint}</p>
      </section>
    );
  }

  const checking = u.check.status === 'checking';
  const busy = u.download.status !== 'idle' && u.download.status !== 'failed';
  const release = u.check.status === 'available' ? u.check.release : null;

  return (
    <section>
      <h2>{UI.settingsTitle}</h2>
      {version ? <p>{UI.settingsVersion(version)}</p> : null}
      <button type="button" className="button button-block" disabled={checking || !u.enabled} onClick={() => void checkNow(true)}>
        {checking ? UI.checking : UI.check}
      </button>
      {!u.enabled && !checking ? <p className="field-hint">{UI.unavailable}</p> : null}
      <div role="status">
        {u.check.status === 'up-to-date' && !busy ? <p className="banner banner-ok">{UI.latest}</p> : null}
        {u.check.status === 'error' ? <p className="banner banner-error">{updateErrorText(u.check.code)}</p> : null}
        {busy || release ? <p className="update-meta">{busy ? UI.inProgress : UI.available(release?.version ?? '')}</p> : null}
      </div>
      {busy || release ? (
        <button type="button" className="button button-primary button-block" onClick={updateNow}>
          {u.download.status === 'ready' ? UI.install : busy ? UI.seeProgress : UI.download}
        </button>
      ) : null}
    </section>
  );
}
