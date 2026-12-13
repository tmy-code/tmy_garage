import { useEffect, useLayoutEffect, useState } from 'react';
import { DesktopOnlyPage, LanguageSwitch, Layout, NotFound } from './components.tsx';
import { useT } from './i18n.ts';
import { Dashboard, ManageGaragePage } from './pages/Dashboard.tsx';
import { CataloguePage, PartForm } from './pages/Catalogue.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { catalogueOf } from '../shared/catalogue.ts';
import { ReadingForm, ServiceForm } from './pages/ServiceForm.tsx';
import { CopyTasks, SellForm, TaskForm, VehicleForm } from './pages/SetupForms.tsx';
import { FillupForm } from './pages/Fuel.tsx';
import { VehiclePage } from './pages/Vehicle.tsx';
import { ItemsPage, VehicleItemForm } from './pages/Items.tsx';
import { SpecsPage, TaskPage, ToolsPage, WorkshopPage } from './pages/Workshop.tsx';
import { desktopOnlyRoute, legacyRoute, navigate, scrollForNewRoute, useRoute } from './router.ts';
import { isAndroidApp } from './native.ts';
import { ServerAddress } from './pages/Server.tsx';
import { needsServerAddress, sync, useStore } from './store.ts';
import { updaterConfig } from './updater/config.ts';
import { shouldOpenUpdateScreen } from './updater/release.ts';
import { markPrompted, skippedVersion, useUpdater } from './updater/store.ts';
import { UpdateScreen } from './updater/UpdateScreen.tsx';

/** True while the user is typing: a field has the focus, or a text field on screen has text. */
function userIsTyping(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLElement) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || el.isContentEditable) return true;
  }
  return Array.from(document.querySelectorAll('main input, main textarea')).some(
    (field) => (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.type !== 'checkbox' && field.type !== 'radio' && field.value.trim() !== '',
  );
}

/**
 * Opens the "New version" screen by itself, only from the home screen and once per session (ADR 0012). Home has no leave
 * guard (the unsaved-edit guards are in the Specs editor, a different screen); typing is checked here: it waits until
 * nothing is focused and no field holds text, so it never interrupts the owner.
 */
function useAutoUpdatePrompt(route: string[], ready: boolean) {
  const updater = useUpdater();
  const [, setTick] = useState(0);
  const release = updater.check.status === 'available' ? updater.check.release : null;
  const open = shouldOpenUpdateScreen({
    route,
    release,
    // A failure of an earlier session must not hide a new release.
    downloadStatus: updater.download.status === 'failed' ? 'idle' : updater.download.status,
    skippedVersion: skippedVersion(),
    promptedThisSession: updater.promptedThisSession,
    // Not while the app is still loading or asking for the server's address.
    leaveGuarded: !ready,
  });

  // Look again when the focus leaves a field or the text changes.
  useEffect(() => {
    if (!open) return;
    const again = () => setTimeout(() => setTick((n) => n + 1), 0);
    document.addEventListener('focusout', again);
    document.addEventListener('input', again);
    return () => {
      document.removeEventListener('focusout', again);
      document.removeEventListener('input', again);
    };
  }, [open]);

  useEffect(() => {
    if (!open || userIsTyping()) return;
    markPrompted(true);
    navigate(updaterConfig.screenPath);
  });
}

export function App() {
  const t = useT();
  const store = useStore();
  const { view: snapshot, loaded, reachable, syncing } = store;
  const route = useRoute();
  const path = route.join('/');
  useAutoUpdatePrompt(route, loaded && !needsServerAddress(store) && snapshot !== null);

  // A new screen opens at the top; going back returns to where the previous one was scrolled.
  useLayoutEffect(() => {
    window.scrollTo(0, scrollForNewRoute());
  }, [path]);

  // A bookmark from before Vehicle Part became Vehicle Item (#/parts...) moves to its new address.
  const legacy = legacyRoute(route);
  useEffect(() => {
    if (legacy) navigate(legacy, { replace: true });
  }, [legacy]);
  if (legacy) return null;

  if (!loaded) {
    return (
      <Layout title={t.garage}>
        <p className="empty loading">{t.startup.loading}</p>
      </Layout>
    );
  }
  if (needsServerAddress(store)) {
    return (
      <Layout title={t.garage}>
        <section className="card">
          <h2>{t.server.welcome}</h2>
          <p className="muted">{t.server.intro}</p>
          <ServerAddress />
        </section>
        <LanguageSwitch />
      </Layout>
    );
  }
  if (!snapshot) {
    return (
      <Layout title={t.garage}>
        <div className="empty">
          {syncing ? (
            <p>{t.startup.loading}</p>
          ) : (
            <>
              <p>{reachable ? t.startup.loading : t.startup.unreachable}</p>
              <p className="muted">{t.startup.openOnce}</p>
              <button type="button" className="button" onClick={() => void sync()}>
                {t.startup.tryAgain}
              </button>
            </>
          )}
        </div>
        <LanguageSwitch />
      </Layout>
    );
  }

  // On the phone, screens that only change the garage's setup give way to a note (ADR 0009).
  if (isAndroidApp && desktopOnlyRoute(route)) return <DesktopOnlyPage />;

  const [section, id, sub, subId] = route;
  const vehicle = section === 'vehicles' && id ? snapshot.vehicles.find((v) => v.id === id) : undefined;

  if (section === undefined) return <Dashboard snapshot={snapshot} />;
  if (section === 'workshop') return <WorkshopPage snapshot={snapshot} />;
  if (section === 'tools') return <ToolsPage snapshot={snapshot} />;
  if (section === 'items') {
    if (id === undefined) return <ItemsPage snapshot={snapshot} />;
    if (id === 'vehicle' && sub) return <ItemsPage key={sub} snapshot={snapshot} vehicleId={sub} />;
    if (id === 'new') return <VehicleItemForm key={sub ?? 'new'} snapshot={snapshot} vehicleId={sub} />;
    const item = id === 'item' ? snapshot.vehicleItems.find((p) => p.id === sub) : undefined;
    return item ? <VehicleItemForm key={item.id} snapshot={snapshot} existing={item} /> : <NotFound what="page" />;
  }
  if (section === 'settings' && id === 'parts') {
    if (sub === undefined) return <CataloguePage snapshot={snapshot} />;
    if (sub === 'new' && (subId === 'car' || subId === 'motorcycle')) return <PartForm key={subId} kind={subId} />;
    const part = catalogueOf(snapshot).known(sub);
    return part ? <PartForm key={part.code} part={part} kind={part.kind} /> : <NotFound what="page" />;
  }
  if (section === 'settings' && id === 'update' && sub === undefined) return <UpdateScreen />;
  if (section === 'settings') return <SettingsPage />;
  if (section === 'vehicles' && id === 'new') return <VehicleForm />;
  if (section === 'vehicles' && id === 'manage') {
    if (sub === undefined) return <ManageGaragePage snapshot={snapshot} />;
    const edited = snapshot.vehicles.find((v) => v.id === sub);
    return edited ? <VehicleForm key={edited.id} existing={edited} returnTo="/vehicles/manage" /> : <NotFound what="vehicle" />;
  }
  if (section === 'vehicles') {
    if (!vehicle) return <NotFound what="vehicle" />;
    switch (sub) {
      case undefined:
        return <VehiclePage vehicle={vehicle} snapshot={snapshot} />;
      case 'setup':
        return <VehiclePage vehicle={vehicle} snapshot={snapshot} openSetup />;
      case 'edit':
        return <VehicleForm existing={vehicle} />;
      case 'sell':
        return <SellForm vehicle={vehicle} />;
      case 'service':
        return <ServiceForm key={subId} vehicle={vehicle} snapshot={snapshot} preselect={subId} />;
      case 'reading':
        return <ReadingForm vehicle={vehicle} snapshot={snapshot} />;
      case 'fillup':
        return <FillupForm vehicle={vehicle} snapshot={snapshot} />;
      case 'copy-tasks':
        return <CopyTasks vehicle={vehicle} snapshot={snapshot} />;
      case 'specs':
        return <SpecsPage vehicle={vehicle} snapshot={snapshot} />;
      case 'items':
        return <ItemsPage key={vehicle.id} snapshot={snapshot} vehicleId={vehicle.id} />;
      case 'tasks':
        if (subId === 'new') return <TaskForm vehicle={vehicle} snapshot={snapshot} />;
    }
  }
  if (section === 'tasks') {
    const task = snapshot.tasks.find((t) => t.id === id);
    const owner = task && snapshot.vehicles.find((v) => v.id === task.vehicleId);
    if (!task || !owner) return <NotFound what="task" />;
    if (sub === undefined) return <TaskPage key={task.id} task={task} vehicle={owner} snapshot={snapshot} />;
    if (sub === 'edit') return <TaskForm key={task.id} vehicle={owner} snapshot={snapshot} existing={task} />;
  }
  if (section === 'readings' && sub === 'edit') {
    const reading = snapshot.readings.find((r) => r.id === id);
    const owner = reading && snapshot.vehicles.find((v) => v.id === reading.vehicleId);
    if (reading && owner) return <ReadingForm key={reading.id} vehicle={owner} snapshot={snapshot} existing={reading} />;
    return <NotFound what="page" />;
  }
  if (section === 'fillups' && sub === 'edit') {
    const fillup = snapshot.fillups.find((f) => f.id === id);
    const owner = fillup && snapshot.vehicles.find((v) => v.id === fillup.vehicleId);
    if (fillup && owner) return <FillupForm key={fillup.id} vehicle={owner} snapshot={snapshot} existing={fillup} />;
    return <NotFound what="page" />;
  }
  if (section === 'services' && sub === 'edit') {
    const service = snapshot.services.find((s) => s.id === id);
    const owner = service && snapshot.vehicles.find((v) => v.id === service.vehicleId);
    if (service && owner) return <ServiceForm key={service.id} vehicle={owner} snapshot={snapshot} existing={service} />;
    return <NotFound what="service" />;
  }
  return <NotFound what="page" />;
}
