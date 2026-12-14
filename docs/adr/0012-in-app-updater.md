---
status: accepted
---

# In-app updater, ported from tmy_todo

The Android app updates itself from GitHub Releases: it checks for a newer release, shows what is new, downloads the APK and hands it to Android's installer. The design, the alternatives that were rejected and the security checks are in **tmy_todo's ADR 0005** (`tmy_todo/docs/adr/0005-in-app-updater.md`); this ADR only records what is specific to the garage. It builds on ADR 0006, where updates came only through Obtainium. Obtainium still works.

## What is the same

The Java plugin (`android/app/src/main/java/com/tmycode/updater/`), the manifest block, the `registerPlugin` line in `MainActivity` and the TypeScript module (`src/client/updater/`) are copies. The release workflow also publishes `tmy_garage-1.N.apk.sha256` next to the APK, which the app checks before the installer opens, and writes the pull request titles since the previous release as the release notes.

## What is specific to the garage

- **Settings:** `src/client/updater/config.ts` points at `tmy-code/tmy_garage`, the asset `tmy_garage-1.N.apk` and the screen `#/settings/update`. The "Application" block with the version and "Check for updates" is always the last block of Settings, below the language switch, as in every TMY app. The app had no version display before.
- **Two languages:** every updater string is in `src/shared/messages.ts` (`updater`), in English and French, like the rest of the app. The French is tmy_todo's wording, switched to "vous" like the rest of garage's French. The Android notifications use the language the app is in when the download starts.
- **Automatic opening:** the "New version" screen opens by itself only from the home screen, once per session, and never while a field has the focus or a text field on screen has text. Unsaved edits live on other screens (the Specs editor), so home needs no leave guard.
- **Release notes** are the merged pull request titles, shown as written. The rule that titles are French is tmy_todo's only.
- **Release title** stays `TMY Garage 1.N`.
- **One tap:** « Mettre à jour » downloads, checks the SHA-256 and installs with no other tap in the app. The install goes through a `PackageInstaller` session (`UpdateInstaller.java`, result in `UpdateInstallReceiver.java`) with `USER_ACTION_NOT_REQUIRED` and the `UPDATE_PACKAGES_WITHOUT_USER_ACTION` permission. A session makes the app its own installer of record, so from Android 12 the next updates need no Android confirmation window; the first session install, while the system installer is still the installer of record, shows it once. If a session cannot be created, the app falls back to `ACTION_VIEW`. If the download ends while the app is in the background, the install starts when the user comes back. Same code as tmy_fitness (verified there, 1.87 → 1.89). The English label is "Update".

## Consequences

- The release workflow must keep publishing `tmy_garage-1.N.apk` and its `.sha256`; a release without them is ignored by the app.
- The first release that contains the updater still has to be installed through Obtainium or adb.
- Losing the signing key means no update can be installed over the existing app (same as ADR 0006).
