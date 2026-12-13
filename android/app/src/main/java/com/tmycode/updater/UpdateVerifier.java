package com.tmycode.updater;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.os.Build;
import androidx.core.content.pm.PackageInfoCompat;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.Set;

/** Checks the downloaded APK before it is offered for install. */
final class UpdateVerifier {
    private UpdateVerifier() {}

    /** A failed check; `code` is the error code that the TS side turns into a French message. */
    static final class Failure extends Exception {
        final String code;

        Failure(String code) {
            super(code);
            this.code = code;
        }
    }

    static String sha256Hex(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            return hex(md.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    /** Returns the archive's versionCode when every check passes. Deletes the file when one fails. */
    static long verify(Context c, File apk, String expectedSha256) throws Failure {
        try {
            return check(c, apk, expectedSha256);
        } catch (Failure f) {
            //noinspection ResultOfMethodCallIgnored
            apk.delete();
            throw f;
        }
    }

    @SuppressWarnings("deprecation")
    private static long check(Context c, File apk, String expectedSha256) throws Failure {
        try {
            if (!sha256Hex(apk).equalsIgnoreCase(expectedSha256.trim())) throw new Failure("checksum-mismatch");
        } catch (IOException e) {
            throw new Failure("invalid-apk");
        }

        PackageManager pm = c.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (archive == null) throw new Failure("invalid-apk");
        if (!c.getPackageName().equals(archive.packageName)) throw new Failure("invalid-apk");

        PackageInfo installed;
        try {
            installed = pm.getPackageInfo(c.getPackageName(), flags);
        } catch (PackageManager.NameNotFoundException e) {
            throw new Failure("invalid-apk");
        }
        long archiveCode = PackageInfoCompat.getLongVersionCode(archive);
        if (archiveCode <= PackageInfoCompat.getLongVersionCode(installed)) throw new Failure("not-newer");

        Set<String> a = signerDigests(archive);
        Set<String> b = signerDigests(installed);
        if (a.isEmpty() || b.isEmpty() || !a.equals(b)) throw new Failure("signature-mismatch");
        return archiveCode;
    }

    @SuppressWarnings("deprecation")
    private static Set<String> signerDigests(PackageInfo info) {
        Signature[] signers = null;
        if (Build.VERSION.SDK_INT >= 28) {
            SigningInfo si = info.signingInfo;
            if (si != null) signers = si.getApkContentsSigners();
        } else {
            signers = info.signatures;
        }
        Set<String> digests = new HashSet<>();
        if (signers == null) return digests;
        try {
            for (Signature s : signers) {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                digests.add(hex(md.digest(s.toByteArray())));
            }
        } catch (NoSuchAlgorithmException e) {
            digests.clear();
        }
        return digests;
    }
}
