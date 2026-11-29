package com.rayneo.airuntime.controller;

import com.rayneo.airuntime.bridge.AudioRecorderBridge;

public final class ASRTask {
    private final String name;

    public ASRTask(String name) {
        this.name = name;
    }

    public final String getName$airuntime_release() {
        return name;
    }

    public final boolean initTask(
            RayNeoASRConfig config,
            AudioRecorderBridge.AudioRecorderAdapter recorderAdapter,
            ASRResultListener listener) {
        return false;
    }

    public final boolean startTask() {
        return false;
    }

    public final boolean stopTask() {
        return false;
    }

    public final boolean releaseTask() {
        return false;
    }
}
