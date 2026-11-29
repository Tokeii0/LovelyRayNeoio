package com.rayneo.customai;

import android.app.Application;
import android.os.SystemClock;
import android.util.Log;

import com.rayneo.airuntime.AiRuntimeNative;
import com.rayneo.airuntime.bridge.AudioRecorderBridge;
import com.rayneo.airuntime.controller.ASRController;
import com.rayneo.airuntime.controller.ASRResultListener;
import com.rayneo.airuntime.controller.ASRTask;
import com.rayneo.airuntime.controller.RayNeoASRConfig;
import com.rayneo.airuntime.controller.RayNeoAlwaysOnConfig;
import com.rayneo.airuntime.controller.RayNeoProactiveHint;
import com.rayneo.airuntime.controller.RayNeoServerConfig;
import com.rayneo.airuntime.utils.OpusDecoder;

import java.lang.reflect.Method;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * Standby Fast Streaming Shadow ASR for Sing-Along Lyrics.
 *
 * Why this exists:
 * - RayNeo's AlwaysOn ("全天智记") backend server buffers audio for 15~60s (and emits zero partial
 *   results), making standby sing-along slow or unresponsive even with 0xA8 inRealtimePage=true.
 * - Meanwhile, the glasses ALREADY stream live 0xA3 Opus frames to the phone via
 *   {@link AudioRecorderBridge.AudioRecorderAdapter#notifyRecordDataWithVpuVad} /
 *   {@link AudioRecorderBridge.AudioRecorderAdapter#notifyRecordDataWithVpu}.
 * - This module taps a read-only copy of those 0xA3 frames (0 extra glasses battery, 0 new BLE
 *   channels), decodes Opus -> 16kHz mono PCM using RayNeo's bundled {@link OpusDecoder},
 *   maintains a 1.5s rolling pre-roll buffer, and lazily spins up an isolated {@link ASRTask}
 *   ("custom_sing_along_shadow") ONLY while voice/singing energy or VAD is active.
 * - Automatically tears down after 9s of silence and immediately yields whenever any stock
 *   ASRTask (有问必答/提词板/语音指令/AskAI), 小雷语音助手, music player, or sing-along lyrics
 *   session is active.
 */
public final class AlwaysOnShadowAsr {

    private static final String TAG = "RayNeoSingAlong";

    public static final String SHADOW_TASK_NAME = "custom_sing_along_shadow";

    private static final int DEFAULT_SAMPLE_RATE = 16000;
    private static final int QUEUE_CAPACITY = 80;           // ~4.8s raw queue (60ms/frame A3 Opus)
    private static final int PREROLL_MAX_FRAMES = 25;       // ~1.5s pre-roll while idle (25 x 60ms)
    private static final int STARTING_MAX_FRAMES = 65;      // ~3.9s buffer while connecting (65 x 60ms)
    private static final int VOICE_RMS_THRESHOLD = 260;     // ~-42 dBFS (ambient ~40-140, singing ~300-4000)
    private static final int VOICE_TRIGGER_CONSEC_FRAMES = 3; // 180ms sustained energy to open ASRTask
    private static final long IDLE_TEARDOWN_MS = 9000L;     // Close shadow ASR after 9s of silence
    private static final long START_TIMEOUT_MS = 6000L;     // Abort starting if no onStartResult in 6s
    private static final long MAX_SESSION_MS = 240000L;     // Recycle after 4 min continuous audio
    private static final long VPU_RECENT_WINDOW_MS = 2500L; // Recent VPU flag window for host-only scope
    private static final long CONFIG_CACHE_MS = 2000L;
    private static final long HEARTBEAT_LOG_MS = 15000L;

    // Fallback profiles tried automatically if RayNeo cloud gateway rejects a format/bizType combo
    private static final int MODE_TELEPROMPTER_PCM = 0;
    private static final int MODE_MEETING_PCM = 1;
    private static final int MODE_TELEPROMPTER_OPUS = 2;
    private static final int MODE_COUNT = 3;

    private static final int STATE_IDLE = 0;
    private static final int STATE_STARTING = 1;
    private static final int STATE_RUNNING = 2;

    private static final class AudioPacket {
        final byte[] data;
        final boolean vpuOn;
        final boolean vadStart;
        final boolean hasVad;
        final long uptimeMs;

        AudioPacket(byte[] data, boolean vpuOn, boolean vadStart, boolean hasVad, long uptimeMs) {
            this.data = data;
            this.vpuOn = vpuOn;
            this.vadStart = vadStart;
            this.hasVad = hasVad;
            this.uptimeMs = uptimeMs;
        }
    }

    private static final class AlwaysOnConfigSnapshot {
        final RayNeoServerConfig serverConfig;
        final String userName;
        final String deviceName;
        final String deviceModel;
        final String languageCode;
        final String inputAudioFormat;
        final int inputAudioRate;
        final boolean envDebug;

        AlwaysOnConfigSnapshot(RayNeoAlwaysOnConfig src) {
            this.serverConfig = src.getServerConfig();
            this.userName = safe(src.getUserName());
            this.deviceName = safe(src.getDeviceName());
            this.deviceModel = safe(src.getDeviceModel());
            String lang = safe(src.getLanguageCode());
            this.languageCode = lang.isEmpty() ? "zh-CN" : lang;
            String fmt = safe(src.getInputAudioFormat());
            this.inputAudioFormat = fmt.isEmpty() ? "opus" : fmt.toLowerCase(Locale.ROOT);
            int rate = src.getInputAudioRate();
            this.inputAudioRate = rate > 0 ? rate : DEFAULT_SAMPLE_RATE;
            this.envDebug = src.getEnvDebug();
        }
    }

    private static final class ShadowRecorderAdapter extends AudioRecorderBridge.AudioRecorderAdapter {
        volatile boolean started = false;

        @Override
        public boolean onCreate() {
            return true;
        }

        @Override
        public boolean onDestroy() {
            started = false;
            notifyRecordStop();
            return true;
        }

        @Override
        public boolean onStart() {
            started = true;
            notifyRecordStart();
            return true;
        }

        @Override
        public boolean onPause() {
            started = false;
            notifyRecordStop();
            return true;
        }

        @Override
        public boolean onResume() {
            started = true;
            notifyRecordStart();
            return true;
        }

        @Override
        public boolean onStop() {
            started = false;
            notifyRecordStop();
            return true;
        }
    }

    private static final Object LOCK = new Object();
    private static final ArrayBlockingQueue<AudioPacket> INBOX = new ArrayBlockingQueue<>(QUEUE_CAPACITY);
    private static final Set<String> ACTIVE_EXTERNAL_ASR_TASKS = new HashSet<>();

    private static volatile Application appContext;
    private static volatile AlwaysOnConfigSnapshot savedConfig;
    private static volatile boolean alwaysOnRunning = false;
    private static volatile boolean voiceAssistantActive = false;
    private static volatile boolean externalAsrActive = false;
    private static volatile boolean workerStarted = false;

    // Config cache (avoids touching SharedPreferences on every 60ms audio frame)
    private static volatile boolean cachedEnabled = false;
    private static volatile boolean cachedFastRealtime = false;
    private static volatile boolean cachedHostOnly = false;
    private static volatile long cachedConfigUptimeMs = 0L;

    // Telemetry exposed to Settings UI & logs
    private static volatile long totalA3Frames = 0L;
    private static volatile long totalA3Bytes = 0L;
    private static volatile long lastA3UptimeMs = 0L;
    private static volatile long lastVoiceUptimeMs = 0L;
    private static volatile long lastVpuUptimeMs = 0L;
    private static volatile int shadowState = STATE_IDLE;
    private static volatile int activeMode = MODE_TELEPROMPTER_PCM;
    private static volatile String lastShadowStateNote = "";

    // Worker-owned state (synchronized with LOCK only around task lifecycle changes)
    private static ASRTask currentTask;
    private static ShadowRecorderAdapter currentAdapter;
    private static int currentTaskGen = 0;
    private static long taskStartReqUptimeMs = 0L;
    private static long taskConnectedUptimeMs = 0L;
    private static boolean taskEmittedAnyResult = false;
    private static long backoffUntilUptimeMs = 0L;
    private static int consecutiveErrors = 0;

    private static OpusDecoder opusDecoder;
    private static int opusDecoderChannels = 0;
    private static int opusDecoderRate = 0;
    private static boolean opusDecodeFailedPermanently = false;
    private static Method cachedOpusInitMethod;
    private static boolean opusInitMethodSearched = false;

    private static final ArrayDeque<byte[]> preRollFrames = new ArrayDeque<>();
    private static int consecutiveActiveFrames = 0;
    private static long lastHeartbeatUptimeMs = 0L;
    private static long periodFrames = 0L;
    private static long periodVpuFrames = 0L;
    private static long periodVadFrames = 0L;
    private static int periodPeakRms = 0;

    private AlwaysOnShadowAsr() {}

    // ==================== Lifecycle & Hooks ====================

    public static void init(Application app) {
        if (app != null) {
            appContext = app;
        }
    }

    public static void onAlwaysOnInitWorkflow(RayNeoAlwaysOnConfig config) {
        if (config == null) return;
        AlwaysOnConfigSnapshot snap = new AlwaysOnConfigSnapshot(config);
        savedConfig = snap;
        Map<String, Integer> chRole = config.getChannelRole();
        safeLogI("[SHADOW-CFG] captured AlwaysOnConfig fmt=" + snap.inputAudioFormat
                + " rate=" + snap.inputAudioRate
                + " lang=" + snap.languageCode
                + " hasServer=" + (snap.serverConfig != null)
                + " chRole=" + (chRole != null ? chRole.toString() : "{}"));
    }

    public static void onAlwaysOnStart() {
        alwaysOnRunning = true;
        refreshConfigCache(true);
        ensureWorkerStarted();
    }

    public static void onAlwaysOnStop() {
        alwaysOnRunning = false;
        INBOX.clear();
        requestTeardownAsync("always_on_stopped");
    }

    public static void onVoiceAssistantActive(boolean active) {
        voiceAssistantActive = active;
        if (active) {
            requestTeardownAsync("voice_assistant_active");
        }
    }

    public static void onExternalAsrTaskActive(String taskName, boolean active) {
        String name = safe(taskName);
        if (name.isEmpty() || SHADOW_TASK_NAME.equals(name)) return;
        synchronized (ACTIVE_EXTERNAL_ASR_TASKS) {
            if (active) {
                ACTIVE_EXTERNAL_ASR_TASKS.add(name);
            } else {
                ACTIVE_EXTERNAL_ASR_TASKS.remove(name);
            }
            externalAsrActive = !ACTIVE_EXTERNAL_ASR_TASKS.isEmpty();
        }
        if (active) {
            requestTeardownAsync("external_asr:" + name);
        }
    }

    public static void onSingAlongLyricsStarted() {
        requestTeardownAsync("lyrics_started");
    }

    public static void onConfigChanged() {
        refreshConfigCache(true);
        if (!cachedEnabled || !cachedFastRealtime) {
            requestTeardownAsync("config_disabled");
        }
    }

    /**
     * MOD-10 hot-path audio frame tap called from AlwaysOn's AudioRecorderAdapter.
     * Must NEVER block or perform I/O on the caller thread.
     */
    public static void onAlwaysOnAudioFrame(byte[] audio, boolean vpuOn, boolean vadStart, boolean hasVad) {
        if (audio == null || audio.length == 0) return;

        long nowUp = SystemClock.uptimeMillis();
        alwaysOnRunning = true;
        totalA3Frames++;
        totalA3Bytes += audio.length;
        lastA3UptimeMs = nowUp;
        if (vpuOn) {
            lastVpuUptimeMs = nowUp;
        }

        if (nowUp - cachedConfigUptimeMs >= CONFIG_CACHE_MS) {
            refreshConfigCache(false);
        }
        if (!cachedEnabled || !cachedFastRealtime) {
            return;
        }
        if (voiceAssistantActive || externalAsrActive) {
            return;
        }
        if (LyricsTeleprompterBridge.getActiveSingAlongManuscript() != null) {
            return;
        }

        ensureWorkerStarted();
        byte[] copy = Arrays.copyOf(audio, audio.length);
        AudioPacket pkt = new AudioPacket(copy, vpuOn, vadStart, hasVad, nowUp);
        if (!INBOX.offer(pkt)) {
            INBOX.poll();
            INBOX.offer(pkt);
        }
    }

    public static boolean isA3StreamFresh() {
        long last = lastA3UptimeMs;
        return last > 0L && (SystemClock.uptimeMillis() - last) < 30000L;
    }

    public static boolean isShadowRunning() {
        return shadowState == STATE_RUNNING;
    }

    public static long getTotalA3Frames() {
        return totalA3Frames;
    }

    public static String getDiagnosticBadge() {
        if (shadowState == STATE_RUNNING) {
            return "⚡影子快流识别中";
        }
        if (shadowState == STATE_STARTING) {
            return "⚡影子快流连接中";
        }
        if (isA3StreamFresh()) {
            return "🎧A3音流待命(" + totalA3Frames + "帧)";
        }
        return lastShadowStateNote;
    }

    // ==================== Worker Loop ====================

    private static void ensureWorkerStarted() {
        if (workerStarted) return;
        synchronized (LOCK) {
            if (workerStarted) return;
            workerStarted = true;
            Thread t = new Thread(new Runnable() {
                @Override
                public void run() {
                    workerLoop();
                }
            }, "RayNeoShadowAsr");
            t.setDaemon(true);
            t.start();
        }
    }

    private static void workerLoop() {
        while (true) {
            try {
                AudioPacket pkt = INBOX.poll(500L, TimeUnit.MILLISECONDS);
                long nowUp = SystemClock.uptimeMillis();
                if (pkt != null) {
                    handlePacket(pkt);
                }
                maintainTaskLifecycle(nowUp);
            } catch (InterruptedException ignored) {
                // Keep daemon alive
            } catch (Throwable t) {
                safeLogW("[SHADOW-ERR] worker loop exception: " + t.getMessage());
            }
        }
    }

    private static void handlePacket(AudioPacket pkt) {
        long nowUp = pkt.uptimeMs;

        // Yield immediately if anything higher-priority became active
        if (!alwaysOnRunning || !cachedEnabled || !cachedFastRealtime
                || voiceAssistantActive || externalAsrActive
                || LyricsTeleprompterBridge.getActiveSingAlongManuscript() != null
                || (appContext != null && LyricsTeleprompterBridge.isAllowedMusicPlaying(appContext))) {
            synchronized (LOCK) {
                if (shadowState != STATE_IDLE) {
                    teardownTaskLocked("yield_foreground");
                } else {
                    preRollFrames.clear();
                    consecutiveActiveFrames = 0;
                }
            }
            return;
        }

        AlwaysOnConfigSnapshot cfg = savedConfig;
        if (cfg == null || cfg.serverConfig == null) {
            if (totalA3Frames == 1L || (nowUp - lastHeartbeatUptimeMs) >= HEARTBEAT_LOG_MS) {
                lastHeartbeatUptimeMs = nowUp;
                safeLogI("[SHADOW-A3] frames=" + totalA3Frames + " bytes=" + totalA3Bytes
                        + " waiting_for_AlwaysOnConfig");
            }
            return;
        }

        boolean inputIsPcm = "pcm".equalsIgnoreCase(cfg.inputAudioFormat);
        boolean wantRawOpus = (activeMode == MODE_TELEPROMPTER_OPUS) || opusDecodeFailedPermanently;

        int toc = pkt.data[0] & 0xFF;
        boolean tocStereo = (toc & 0x04) != 0;
        byte[] feedBytes = null;
        int rms = 0;
        int rmsL = 0;
        int rmsR = 0;
        int decodedSamples = 0;

        if (inputIsPcm) {
            feedBytes = pkt.data;
            rms = computePcm16LeRms(pkt.data);
            decodedSamples = pkt.data.length / 2;
        } else if (!wantRawOpus) {
            DecodeResult dr = decodeOpusFrameToMonoPcm(pkt.data, cfg.inputAudioRate, tocStereo);
            if (dr != null && dr.monoPcm != null && dr.monoPcm.length > 0) {
                feedBytes = dr.monoPcm;
                rms = dr.rms;
                rmsL = dr.rmsL;
                rmsR = dr.rmsR;
                decodedSamples = dr.samples;
            } else {
                // Opus decode unavailable on this frame -> fall back to raw opus mode
                if (!opusDecodeFailedPermanently && totalA3Frames >= 5L) {
                    opusDecodeFailedPermanently = true;
                    activeMode = MODE_TELEPROMPTER_OPUS;
                    safeLogW("[SHADOW-OPUS] OpusDecoder returned null -> switching shadow ASR to raw opus mode");
                }
                feedBytes = pkt.data;
            }
        } else {
            feedBytes = pkt.data;
        }

        // Update periodic diagnostic stats
        periodFrames++;
        if (pkt.vpuOn) periodVpuFrames++;
        if (pkt.vadStart) periodVadFrames++;
        if (rms > periodPeakRms) periodPeakRms = rms;

        if (totalA3Frames == 1L || totalA3Frames == 50L || (nowUp - lastHeartbeatUptimeMs) >= HEARTBEAT_LOG_MS) {
            lastHeartbeatUptimeMs = nowUp;
            safeLogI("[SHADOW-A3] total=" + totalA3Frames
                    + " winFrames=" + periodFrames
                    + " rawLen=" + pkt.data.length
                    + " toc=0x" + Integer.toHexString(toc)
                    + " stereo=" + tocStereo
                    + " pcmSamples=" + decodedSamples
                    + " rms=" + rms + "(L=" + rmsL + ",R=" + rmsR + ",peak=" + periodPeakRms + ")"
                    + " vpu=" + periodVpuFrames + " vad=" + periodVadFrames
                    + " state=" + stateName(shadowState)
                    + " mode=" + modeName(activeMode));
            periodFrames = 0L;
            periodVpuFrames = 0L;
            periodVadFrames = 0L;
            periodPeakRms = 0;
        }

        // Determine voice/singing activity
        // When user explicitly restricts scope to "仅自己 (host)", gate shadow ASR strictly on
        // the glasses' bone-conduction VPU signal so TV/short-videos never wake cloud ASR!
        boolean hostOnly = cachedHostOnly;
        boolean frameActive;
        if (hostOnly) {
            frameActive = pkt.vpuOn;
        } else if (inputIsPcm || (!wantRawOpus && decodedSamples > 0)) {
            frameActive = pkt.vadStart || pkt.vpuOn || (rms >= VOICE_RMS_THRESHOLD);
        } else {
            // Raw opus fallback: glasses A3 frames themselves or vad/vpu indicate activity
            frameActive = pkt.vadStart || pkt.vpuOn || (pkt.data.length >= 20);
        }

        if (frameActive) {
            consecutiveActiveFrames++;
            lastVoiceUptimeMs = nowUp;
        } else {
            consecutiveActiveFrames = 0;
        }

        // Buffer or stream strictly serialized with STATE_STARTING -> STATE_RUNNING pre-roll flush
        boolean shouldStart = false;
        ShadowRecorderAdapter liveAdapter = null;
        synchronized (LOCK) {
            if (shadowState == STATE_RUNNING) {
                liveAdapter = currentAdapter;
            } else if (shadowState == STATE_STARTING) {
                enqueuePreRollLocked(feedBytes, STARTING_MAX_FRAMES);
            } else {
                // STATE_IDLE: keep 1.5s pre-roll so opening syllables of a song are never clipped
                enqueuePreRollLocked(feedBytes, PREROLL_MAX_FRAMES);
                boolean triggerWake = hostOnly
                        ? pkt.vpuOn
                        : (pkt.vadStart || pkt.vpuOn || (consecutiveActiveFrames >= VOICE_TRIGGER_CONSEC_FRAMES));
                if (triggerWake && nowUp >= backoffUntilUptimeMs) {
                    shouldStart = true;
                }
            }
        }
        if (liveAdapter != null) {
            try {
                liveAdapter.notifyRecordData(feedBytes);
            } catch (Throwable t) {
                safeLogW("[SHADOW-ASR] notifyRecordData failed: " + t.getMessage());
            }
        } else if (shouldStart) {
            startShadowTask(cfg, nowUp);
        }
    }

    private static void maintainTaskLifecycle(long nowUp) {
        int st = shadowState;
        if (st == STATE_IDLE) return;

        if (!alwaysOnRunning || !cachedEnabled || !cachedFastRealtime
                || voiceAssistantActive || externalAsrActive
                || LyricsTeleprompterBridge.getActiveSingAlongManuscript() != null) {
            teardownTask("state_guard");
            return;
        }

        if (st == STATE_STARTING && (nowUp - taskStartReqUptimeMs) >= START_TIMEOUT_MS) {
            safeLogW("[SHADOW-ASR] startTask timeout (" + START_TIMEOUT_MS + "ms) mode=" + modeName(activeMode));
            handleTaskFailure("start_timeout", nowUp);
            return;
        }

        if (st == STATE_RUNNING) {
            long silentMs = nowUp - lastVoiceUptimeMs;
            long noA3Ms = nowUp - lastA3UptimeMs;
            if (silentMs >= IDLE_TEARDOWN_MS || noA3Ms >= IDLE_TEARDOWN_MS) {
                safeLogI("[SHADOW-ASR] idle silence (" + Math.min(silentMs, noA3Ms) + "ms) -> releasing task");
                teardownTask("idle_silence");
                return;
            }
            if (taskConnectedUptimeMs > 0L && (nowUp - taskConnectedUptimeMs) >= MAX_SESSION_MS) {
                safeLogI("[SHADOW-ASR] recycling after " + (MAX_SESSION_MS / 1000L) + "s");
                teardownTask("session_refresh");
            }
        }
    }

    private static void enqueuePreRollLocked(byte[] frame, int maxFrames) {
        if (frame == null || frame.length == 0) return;
        preRollFrames.addLast(frame);
        while (preRollFrames.size() > maxFrames) {
            preRollFrames.pollFirst();
        }
    }

    // ==================== ASRTask Management ====================

    private static void startShadowTask(AlwaysOnConfigSnapshot snap, long nowUp) {
        synchronized (LOCK) {
            if (shadowState != STATE_IDLE) return;
            try {
                ASRController ctrl = AiRuntimeNative.INSTANCE.getAsrController();
                if (ctrl == null) {
                    safeLogW("[SHADOW-ASR] ASRController is null");
                    backoffUntilUptimeMs = nowUp + 10000L;
                    return;
                }
                // Idempotent nativeInit (returns true immediately)
                ctrl.init();

                // Ensure no stale task with our name exists
                try {
                    ctrl.destroyTask(SHADOW_TASK_NAME);
                } catch (Throwable ignored) {}

                final int gen = ++currentTaskGen;
                final int mode = activeMode;
                RayNeoASRConfig asrCfg = buildShadowAsrConfig(snap, mode);
                ShadowRecorderAdapter adapter = new ShadowRecorderAdapter();
                ASRResultListener listener = new ASRResultListener() {
                    @Override
                    public void onAsrResult(String asr, boolean finished) {
                        onShadowCallbackResult(gen, asr, finished);
                    }

                    @Override
                    public void onStartResult(boolean success, String message) {
                        onShadowCallbackStartResult(gen, success, message);
                    }

                    @Override
                    public void onError(int errorCode, String errorMessage) {
                        onShadowCallbackError(gen, errorCode, errorMessage);
                    }

                    @Override public void onAudioRecordStart() {}
                    @Override public void onAudioRecordEnd() {}
                    @Override public void onProactiveHint(RayNeoProactiveHint hint) {}
                    @Override public void onVadStatusChange(int status) {}
                };

                ASRTask task = ctrl.createTask(SHADOW_TASK_NAME);
                if (task == null) {
                    safeLogW("[SHADOW-ASR] createTask returned null");
                    backoffUntilUptimeMs = nowUp + 8000L;
                    return;
                }
                boolean initOk = task.initTask(asrCfg, adapter, listener);
                if (!initOk) {
                    safeLogW("[SHADOW-ASR] initTask failed mode=" + modeName(mode));
                    try { ctrl.destroyTask(SHADOW_TASK_NAME); } catch (Throwable ignored) {}
                    handleTaskFailure("init_failed", nowUp);
                    return;
                }
                boolean startOk = task.startTask();
                if (!startOk) {
                    safeLogW("[SHADOW-ASR] startTask failed mode=" + modeName(mode));
                    try { task.releaseTask(); } catch (Throwable ignored) {}
                    try { ctrl.destroyTask(SHADOW_TASK_NAME); } catch (Throwable ignored) {}
                    handleTaskFailure("start_failed", nowUp);
                    return;
                }

                currentTask = task;
                currentAdapter = adapter;
                taskStartReqUptimeMs = nowUp;
                taskConnectedUptimeMs = 0L;
                taskEmittedAnyResult = false;
                shadowState = STATE_STARTING;
                lastShadowStateNote = "⚡影子快流启动(" + modeName(mode) + ")";
                safeLogI("[SHADOW-ASR] starting gen=" + gen + " mode=" + modeName(mode)
                        + " preRoll=" + preRollFrames.size() + " frames");
            } catch (Throwable t) {
                safeLogW("[SHADOW-ASR] startShadowTask exception: " + t.getMessage());
                teardownTask("start_exception");
                handleTaskFailure("start_exception", nowUp);
            }
        }
    }

    private static RayNeoASRConfig buildShadowAsrConfig(AlwaysOnConfigSnapshot snap, int mode) {
        RayNeoASRConfig cfg = new RayNeoASRConfig();
        cfg.setEnvDebug(snap.envDebug);
        cfg.setServerConfig(snap.serverConfig);
        cfg.setUserName(snap.userName);
        cfg.setDeviceName(snap.deviceName);
        cfg.setDeviceModel(snap.deviceModel);
        cfg.setLanguageCode(snap.languageCode);
        cfg.setInputAudioRate(snap.inputAudioRate);

        if (mode == MODE_TELEPROMPTER_OPUS) {
            cfg.setInputAudioFormat("opus");
            cfg.setBizType("TELEPROMPTER");
        } else if (mode == MODE_MEETING_PCM) {
            cfg.setInputAudioFormat("pcm");
            cfg.setBizType("MEETING_ASSISTANT");
            Map<String, Integer> roleMap = cfg.getChannelRole();
            if (roleMap != null) {
                roleMap.put("host", 0);
            }
        } else {
            // Primary: MODE_TELEPROMPTER_PCM (16kHz mono PCM, continuous streaming, 0 ProactiveHint cost)
            cfg.setInputAudioFormat("pcm");
            cfg.setBizType("TELEPROMPTER");
        }
        return cfg;
    }

    private static void onShadowCallbackStartResult(final int gen, final boolean success, final String msg) {
        long nowUp = SystemClock.uptimeMillis();
        synchronized (LOCK) {
            if (gen != currentTaskGen) return;
            if (!success) {
                safeLogW("[SHADOW-ASR] onStartResult FAILED gen=" + gen
                        + " mode=" + modeName(activeMode) + " msg=" + safe(msg));
                teardownTaskLocked("start_result_failed");
                handleTaskFailure("start_result_failed", nowUp);
                return;
            }
            shadowState = STATE_RUNNING;
            taskConnectedUptimeMs = nowUp;
            consecutiveErrors = 0;
            lastVoiceUptimeMs = nowUp;
            int flushed = preRollFrames.size();
            ShadowRecorderAdapter ad = currentAdapter;
            if (ad != null) {
                while (!preRollFrames.isEmpty()) {
                    byte[] f = preRollFrames.pollFirst();
                    if (f != null && f.length > 0) {
                        try {
                            ad.notifyRecordData(f);
                        } catch (Throwable ignored) {}
                    }
                }
            }
            lastShadowStateNote = "⚡影子快流在线(" + modeName(activeMode) + ")";
            safeLogI("[SHADOW-ASR] connected gen=" + gen + " mode=" + modeName(activeMode)
                    + " flushedPreRoll=" + flushed + " frames");
        }
    }

    private static void onShadowCallbackResult(int gen, String asr, boolean finished) {
        if (gen != currentTaskGen || shadowState != STATE_RUNNING) return;
        String clean = safe(asr);
        if (clean.isEmpty()) return;
        taskEmittedAnyResult = true;
        long nowUp = SystemClock.uptimeMillis();
        lastVoiceUptimeMs = nowUp;
        boolean recentVpu = (nowUp - lastVpuUptimeMs) <= VPU_RECENT_WINDOW_MS;
        SingAlongLyricsEngine.onShadowRealtimeAsr(clean, finished, recentVpu);
    }

    private static void onShadowCallbackError(int gen, int code, String msg) {
        long nowUp = SystemClock.uptimeMillis();
        synchronized (LOCK) {
            if (gen != currentTaskGen) return;
            safeLogW("[SHADOW-ASR] onError gen=" + gen + " mode=" + modeName(activeMode)
                    + " code=" + code + " msg=" + safe(msg));
            boolean hadResult = taskEmittedAnyResult;
            teardownTaskLocked("on_error_" + code);
            if (!hadResult) {
                handleTaskFailure("error_" + code, nowUp);
            } else {
                // Normal session timeout / transient disconnect after working fine: brief 1.5s cooldown
                backoffUntilUptimeMs = nowUp + 1500L;
            }
        }
    }

    private static void handleTaskFailure(String reason, long nowUp) {
        consecutiveErrors++;
        if (!taskEmittedAnyResult) {
            int nextMode = (activeMode + 1) % MODE_COUNT;
            if (nextMode == MODE_TELEPROMPTER_OPUS && opusDecodeFailedPermanently) {
                activeMode = MODE_TELEPROMPTER_OPUS;
            } else {
                activeMode = nextMode;
            }
            safeLogI("[SHADOW-ASR] rotating fallback mode -> " + modeName(activeMode) + " (reason=" + reason + ")");
        }
        long waitMs = Math.min(30000L, 2500L * Math.min(12, consecutiveErrors));
        backoffUntilUptimeMs = nowUp + waitMs;
        lastShadowStateNote = "⚠影子快流退避(" + reason + ")";
    }

    private static void feedFrameToAdapter(byte[] frame) {
        if (frame == null || frame.length == 0) return;
        ShadowRecorderAdapter ad = currentAdapter;
        if (ad == null) return;
        try {
            ad.notifyRecordData(frame);
        } catch (Throwable t) {
            safeLogW("[SHADOW-ASR] notifyRecordData failed: " + t.getMessage());
        }
    }

    private static void requestTeardownAsync(final String reason) {
        if (shadowState == STATE_IDLE && currentTask == null) return;
        synchronized (LOCK) {
            teardownTaskLocked(reason);
        }
    }

    private static void teardownTask(String reason) {
        synchronized (LOCK) {
            teardownTaskLocked(reason);
        }
    }

    private static void teardownTaskLocked(String reason) {
        ASRTask task = currentTask;
        currentTask = null;
        currentAdapter = null;
        shadowState = STATE_IDLE;
        currentTaskGen++;
        preRollFrames.clear();
        consecutiveActiveFrames = 0;
        if (task != null) {
            safeLogI("[SHADOW-ASR] teardown reason=" + reason);
            try { task.stopTask(); } catch (Throwable ignored) {}
            try { task.releaseTask(); } catch (Throwable ignored) {}
            try {
                ASRController ctrl = AiRuntimeNative.INSTANCE.getAsrController();
                if (ctrl != null) {
                    ctrl.destroyTask(SHADOW_TASK_NAME);
                }
            } catch (Throwable ignored) {}
        }
    }

    // ==================== Opus -> 16kHz Mono PCM Decoder ====================

    private static final class DecodeResult {
        final byte[] monoPcm;
        final int samples;
        final int rms;
        final int rmsL;
        final int rmsR;

        DecodeResult(byte[] monoPcm, int samples, int rms, int rmsL, int rmsR) {
            this.monoPcm = monoPcm;
            this.samples = samples;
            this.rms = rms;
            this.rmsL = rmsL;
            this.rmsR = rmsR;
        }
    }

    private static DecodeResult decodeOpusFrameToMonoPcm(byte[] opusFrame, int sampleRate, boolean tocStereo) {
        int preferredCh = tocStereo ? 2 : 1;
        short[] pcm = tryDecodeWithChannels(opusFrame, sampleRate, preferredCh);
        int usedCh = preferredCh;
        if (pcm == null || pcm.length == 0) {
            int altCh = (preferredCh == 2) ? 1 : 2;
            pcm = tryDecodeWithChannels(opusFrame, sampleRate, altCh);
            usedCh = altCh;
        }
        if (pcm == null || pcm.length == 0) {
            return null;
        }

        if (usedCh == 1) {
            long sumSq = 0L;
            byte[] out = new byte[pcm.length * 2];
            for (int i = 0; i < pcm.length; i++) {
                short s = pcm[i];
                sumSq += (long) s * (long) s;
                out[i * 2] = (byte) (s & 0xFF);
                out[i * 2 + 1] = (byte) ((s >>> 8) & 0xFF);
            }
            int rms = (int) Math.sqrt((double) sumSq / pcm.length);
            return new DecodeResult(out, pcm.length, rms, rms, 0);
        } else {
            int frames = pcm.length / 2;
            if (frames <= 0) return null;
            long sumSqL = 0L;
            long sumSqR = 0L;
            for (int i = 0; i < frames; i++) {
                int l = pcm[i * 2];
                int r = pcm[i * 2 + 1];
                sumSqL += (long) l * (long) l;
                sumSqR += (long) r * (long) r;
            }
            int rmsL = (int) Math.sqrt((double) sumSqL / frames);
            int rmsR = (int) Math.sqrt((double) sumSqR / frames);
            // If one hardware channel is near-silent (e.g. VPU inactive while air-mic carries singing),
            // forward the active channel at full gain instead of halving it.
            int pickMode = 0; // 0 = average (L+R)/2, 1 = L only, 2 = R only
            if (rmsR >= 220 && rmsR > rmsL * 3) {
                pickMode = 2;
            } else if (rmsL >= 220 && rmsL > rmsR * 3) {
                pickMode = 1;
            }
            byte[] out = new byte[frames * 2];
            for (int i = 0; i < frames; i++) {
                int sample;
                if (pickMode == 1) {
                    sample = pcm[i * 2];
                } else if (pickMode == 2) {
                    sample = pcm[i * 2 + 1];
                } else {
                    sample = (pcm[i * 2] + pcm[i * 2 + 1]) >> 1;
                }
                if (sample > 32767) sample = 32767;
                else if (sample < -32768) sample = -32768;
                out[i * 2] = (byte) (sample & 0xFF);
                out[i * 2 + 1] = (byte) ((sample >>> 8) & 0xFF);
            }
            int rms = Math.max(rmsL, rmsR);
            return new DecodeResult(out, frames, rms, rmsL, rmsR);
        }
    }

    private static short[] tryDecodeWithChannels(byte[] opusFrame, int sampleRate, int channels) {
        try {
            if (opusDecoder == null || opusDecoderChannels != channels || opusDecoderRate != sampleRate) {
                releaseOpusDecoder();
                OpusDecoder dec = new OpusDecoder();
                if (!invokeOpusInit(dec, sampleRate, channels)) {
                    try { dec.release(); } catch (Throwable ignored) {}
                    return null;
                }
                opusDecoder = dec;
                opusDecoderChannels = channels;
                opusDecoderRate = sampleRate;
            }
            return opusDecoder.decode(opusFrame);
        } catch (Throwable t) {
            safeLogW("[SHADOW-OPUS] decode error ch=" + channels + ": " + t.getMessage());
            releaseOpusDecoder();
            return null;
        }
    }

    private static boolean invokeOpusInit(OpusDecoder dec, int sampleRate, int channels) {
        try {
            Method m = cachedOpusInitMethod;
            if (m == null && !opusInitMethodSearched) {
                opusInitMethodSearched = true;
                for (Method cand : OpusDecoder.class.getDeclaredMethods()) {
                    String n = cand.getName();
                    Class<?>[] pts = cand.getParameterTypes();
                    if ((n.equals("init") || n.startsWith("init-"))
                            && pts.length == 2
                            && pts[0] == int.class && pts[1] == int.class
                            && cand.getReturnType() == boolean.class) {
                        cand.setAccessible(true);
                        m = cand;
                        break;
                    }
                }
                cachedOpusInitMethod = m;
                if (m != null) {
                    safeLogI("[SHADOW-OPUS] bound OpusDecoder." + m.getName() + "(int, int)");
                } else {
                    safeLogW("[SHADOW-OPUS] could not find OpusDecoder.init(int, int)");
                }
            }
            if (m == null) return false;
            Object res = m.invoke(dec, sampleRate, channels);
            return Boolean.TRUE.equals(res);
        } catch (Throwable t) {
            safeLogW("[SHADOW-OPUS] invokeOpusInit failed: " + t.getMessage());
            return false;
        }
    }

    private static void releaseOpusDecoder() {
        OpusDecoder dec = opusDecoder;
        opusDecoder = null;
        opusDecoderChannels = 0;
        opusDecoderRate = 0;
        if (dec != null) {
            try { dec.release(); } catch (Throwable ignored) {}
        }
    }

    private static int computePcm16LeRms(byte[] pcm) {
        int samples = pcm.length / 2;
        if (samples <= 0) return 0;
        long sumSq = 0L;
        for (int i = 0; i < samples; i++) {
            int lo = pcm[i * 2] & 0xFF;
            int hi = pcm[i * 2 + 1];
            short s = (short) ((hi << 8) | lo);
            sumSq += (long) s * (long) s;
        }
        return (int) Math.sqrt((double) sumSq / samples);
    }

    // ==================== Helpers ====================

    private static void refreshConfigCache(boolean force) {
        long nowUp = SystemClock.uptimeMillis();
        if (!force && (nowUp - cachedConfigUptimeMs) < CONFIG_CACHE_MS) return;
        cachedConfigUptimeMs = nowUp;
        Application app = appContext;
        if (app == null) return;
        try {
            CustomAiConfig cfg = CustomAiConfig.load(app);
            cachedEnabled = cfg.enableSingAlongLyrics;
            cachedFastRealtime = cfg.singAlongFastRealtime;
            cachedHostOnly = CustomAiConfig.SING_ALONG_ROLE_HOST.equals(
                    CustomAiConfig.normalizeSingAlongRoleScope(cfg.singAlongRoleScope));
        } catch (Throwable ignored) {}
    }

    private static String stateName(int s) {
        if (s == STATE_RUNNING) return "RUNNING";
        if (s == STATE_STARTING) return "STARTING";
        return "IDLE";
    }

    private static String modeName(int m) {
        if (m == MODE_MEETING_PCM) return "MEETING_PCM";
        if (m == MODE_TELEPROMPTER_OPUS) return "TELEPROMPTER_OPUS";
        return "TELEPROMPTER_PCM";
    }

    private static String safe(String s) {
        return s == null ? "" : s.trim();
    }

    private static void safeLogI(String msg) {
        try { Log.i(TAG, msg); } catch (Throwable ignored) {}
    }

    private static void safeLogW(String msg) {
        try { Log.w(TAG, msg); } catch (Throwable ignored) {}
    }
}
