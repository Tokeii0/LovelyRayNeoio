package com.rayneo.airuntime.controller;

import java.util.LinkedHashMap;
import java.util.Map;

public final class RayNeoAlwaysOnConfig {
    private boolean envDebug = false;
    private RayNeoServerConfig serverConfig;
    private String userName = "";
    private String deviceName = "";
    private String deviceModel = "";
    private String dialogId = "";
    private String languageCode = "";
    private String inputAudioFormat = "pcm";
    private int inputAudioRate = 16000;
    private Map<String, Integer> channelRole = new LinkedHashMap<>();
    private String taskId = "";
    private int idleTimeoutSec = 300;

    public RayNeoAlwaysOnConfig() {}

    public final boolean getEnvDebug() { return envDebug; }
    public final void setEnvDebug(boolean v) { this.envDebug = v; }

    public final RayNeoServerConfig getServerConfig() { return serverConfig; }
    public final void setServerConfig(RayNeoServerConfig v) { this.serverConfig = v; }

    public final String getUserName() { return userName; }
    public final void setUserName(String v) { this.userName = v; }

    public final String getDeviceName() { return deviceName; }
    public final void setDeviceName(String v) { this.deviceName = v; }

    public final String getDeviceModel() { return deviceModel; }
    public final void setDeviceModel(String v) { this.deviceModel = v; }

    public final String getDialogId() { return dialogId; }
    public final void setDialogId(String v) { this.dialogId = v; }

    public final String getLanguageCode() { return languageCode; }
    public final void setLanguageCode(String v) { this.languageCode = v; }

    public final String getInputAudioFormat() { return inputAudioFormat; }
    public final void setInputAudioFormat(String v) { this.inputAudioFormat = v; }

    public final int getInputAudioRate() { return inputAudioRate; }
    public final void setInputAudioRate(int v) { this.inputAudioRate = v; }

    public final Map<String, Integer> getChannelRole() { return channelRole; }
    public final void setChannelRole(Map<String, Integer> v) { this.channelRole = v; }

    public final String getTaskId() { return taskId; }
    public final void setTaskId(String v) { this.taskId = v; }

    public final int getIdleTimeoutSec() { return idleTimeoutSec; }
    public final void setIdleTimeoutSec(int v) { this.idleTimeoutSec = v; }
}
