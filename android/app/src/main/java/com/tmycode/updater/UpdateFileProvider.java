package com.tmycode.updater;

import androidx.core.content.FileProvider;

/** Its own FileProvider, so its authority (applicationId + ".updater") sits next to Capacitor's. */
public class UpdateFileProvider extends FileProvider {}
