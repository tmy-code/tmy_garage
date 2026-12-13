// The updater's strings live in shared/messages.ts (`updater`), in French and English, like the rest of the app (ADR 0012).
import { messages } from '../i18n.ts';

export type UpdateErrorCode =
  | 'offline'
  | 'rate-limited'
  | 'server'
  | 'no-update-file'
  | 'no-checksum'
  | 'download-failed'
  | 'checksum-mismatch'
  | 'signature-mismatch'
  | 'invalid-apk'
  | 'not-newer'
  | 'storage'
  | 'install-not-allowed'
  | 'install-failed'
  | 'not-ready'
  | 'bad-url'
  | 'unknown';

/** The message, in the app's language, for an error code from the native side or the checker; an unknown code gets the generic one. */
export function updateErrorText(code: string | undefined): string {
  const errors: Record<string, string> = messages().updater.errors;
  if (code !== undefined && Object.hasOwn(errors, code)) return errors[code]!;
  return messages().updater.errors.unknown;
}

/** The texts of the Android notifications; the native side has no strings of its own. */
export interface NotificationTexts {
  channelName: string;
  downloadTitle: string;
  downloadText: string;
  readyTitle: string;
  readyText: string;
  failedTitle: string;
  failedText: string;
}

/** In the language the app is in when the download starts. */
export function notificationTexts(appName: string, version: string): NotificationTexts {
  const n = messages().updater.notifications;
  return {
    channelName: n.channelName,
    downloadTitle: `${appName} ${version}`,
    downloadText: n.downloadText,
    readyTitle: n.readyTitle,
    readyText: n.readyText(version),
    failedTitle: n.failedTitle,
    failedText: n.failedText,
  };
}

/** The app's name on screen. */
export function appName(): string {
  return messages().garage;
}
