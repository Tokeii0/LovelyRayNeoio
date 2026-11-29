package com.rayneo.customai;

import android.app.Application;
import android.content.Context;
import android.os.SystemClock;
import android.util.Log;

import com.rayneo.airuntime.controller.AlwaysOnController;
import com.rayneo.airuntime.controller.RayNeoAlwaysOnConfig;
import com.rayneo.airuntime.controller.RayNeoAlwaysOnResponse;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Passive Sing-Along / Humming-to-Lyrics Engine piggybacking on RayNeo's Always-On lifelog
 * channel ({@link AlwaysOnController}, MOD-08).
 *
 * Design:
 * - Zero extra glasses battery drain & zero microphone contention: observes AlwaysOn ASR text
 *   (default host-only so bystander speech doesn't trigger; optional guest/ambient toggle).
 * - Two-stage low-cost funnel:
 *   Stage 0: Local 0ms daily-speech filter + 8.5s sliding two-clause window + 0ms same-song check.
 *   Stage 1: Free QQ Music (t=7) + NetEase (type=1006) full-text lyric search + contiguous line
 *            fuzzy similarity scoring (handles homophone ASR errors at 0 LLM tokens, purifies
 *            podcasts/audiobooks).
 *   Stage 2: Optional fast-LLM verification ONLY for gray-zone candidates (42%~78% similarity or
 *            garbled foreign lyrics), followed by full .lrc cross-verification.
 * - Virtual-clock KTV auto-scroll: anchors at the exact matched line timestamp (first occurrence on
 *   repeated chorus ties), compensates for search + BLE handshake + 3s HUD countdown, and delegates
 *   to {@link LyricsTeleprompterBridge#startSingAlongSession}.
 */
public final class SingAlongLyricsEngine {

    private static final String TAG = "RayNeoSingAlong";

    public static final int CMD_NONE = 0;
    public static final int CMD_ENABLE = 1;
    public static final int CMD_DISABLE = 2;

    // Two-stage funnel thresholds
    public static final double STAGE1_HIGH_THRESHOLD = 0.78;
    public static final double STAGE1_SHORT_HIGH_THRESHOLD = 0.85;
    public static final double STAGE1_PARTIAL_THRESHOLD = 0.88;
    public static final double STAGE1_SWITCH_THRESHOLD = 0.84;
    public static final double STAGE1_GRAY_MIN_THRESHOLD = 0.42;
    public static final double SAME_SONG_HOLD_THRESHOLD = 0.48;
    public static final double STAGE2_VERIFY_MIN_THRESHOLD = 0.34;

    private static final int MIN_DIRECT_LYRIC_UNITS = 6;
    private static final int MIN_PARTIAL_LYRIC_UNITS = 8;
    private static final long CLAUSE_WINDOW_MS = 8500L;
    private static final long BURST_DEBOUNCE_MS = 180L;
    private static final long PARTIAL_PROBE_INTERVAL_MS = 2200L;
    private static final long MIN_SEARCH_INTERVAL_MS = 900L;
    private static final long SONG_SWITCH_COOLDOWN_MS = 6000L;
    private static final long MANUAL_STOP_COOLDOWN_MS = 35000L;
    private static final long ALWAYSON_ACTIVE_FRESH_MS = 5 * 60 * 1000L;
    private static final int HTTP_TIMEOUT_MS = 4500;

    private static final Pattern PAT_WAKE_PREFIX = Pattern.compile(
            "^(?:小雷小雷|小雷|嘿小雷|你好小雷)[，,、\\s]*");

    private static final Pattern PAT_HTML_TAGS = Pattern.compile("<[^>]+>");

    private static final Pattern PAT_PURE_FILLER = Pattern.compile(
            "^(?:嗯+|哦+|噢+|啊+|呃+|额+|哈+|嘿+|唔+|噢噢|好的*|好呀|好嘞|行+|可以|对+|是的*|没错|"
                    + "明白|收到|知道了|了解|谢谢|多谢|稍等|等一下|等会儿|喂+|你好|您好|再见|拜拜|没问题|不错|太好了)+$");

    private static final Pattern PAT_DAILY_LOGISTICS = Pattern.compile(
            "(?:开个会|开会|发你微信|发微信|发个邮件|写代码|改代码|提个pr|合并代码|多少钱|几块钱|"
                    + "几点钟|上午.{0,3}点|下午.{0,3}点|帮我查|提醒我|定个闹钟|设个提醒|导航去|"
                    + "外卖到了|快递到了|点个外卖|下班了没|吃饭了吗|吃了没|在干嘛|小雷小雷|"
                    + "打开歌词|关闭歌词|开启哼歌|关闭哼歌|潜台词模式|下一首|上一首|暂停播放|继续播放)",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern PAT_PODCAST_NOISE = Pattern.compile(
            "(?:\\(节目\\)|（节目）|本字幕由TME|有声书|有声小说|广播剧|评书|相声|故事屋|故事王国|儿童故事|睡前故事|绘本|课程|讲座|电台节目)",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern PAT_NON_ORIGINAL_VERSION = Pattern.compile(
            "(?:dj版|dj混音|伴奏|纯音乐|卡拉ok|消音|翻唱|cover|吉他弹唱|钢琴版|唢呐版|古筝版|变速|降调|升调|remix|live|现场)",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern PAT_META_LINE = Pattern.compile(
            "^(?:作词|作曲|编曲|词|曲|制作人|合声|和声|吉他|贝斯|鼓|录音|混音|母带|监制|出品|发行|版[权權]声明|OP|SP|Lyrics|Composed|Arranged)\\s*[:：]",
            Pattern.CASE_INSENSITIVE);

    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor(new java.util.concurrent.ThreadFactory() {
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "RayNeoSingAlong");
            t.setDaemon(true);
            return t;
        }
    });

    private static final ScheduledExecutorService BURST_SCHEDULER =
            Executors.newSingleThreadScheduledExecutor(new java.util.concurrent.ThreadFactory() {
                @Override
                public Thread newThread(Runnable r) {
                    Thread t = new Thread(r, "RayNeoSingAlongBurst");
                    t.setDaemon(true);
                    return t;
                }
            });

    private static final class PendingCandidate {
        final CustomAiConfig cfg;
        final String queryToSearch;
        final String curClause;
        final String combinedWindow;
        final long utteranceEndUptimeMs;
        final boolean ambientSource;

        PendingCandidate(CustomAiConfig cfg, String queryToSearch, String curClause,
                         String combinedWindow, long utteranceEndUptimeMs, boolean ambientSource) {
            this.cfg = cfg;
            this.queryToSearch = queryToSearch;
            this.curClause = curClause;
            this.combinedWindow = combinedWindow;
            this.utteranceEndUptimeMs = utteranceEndUptimeMs;
            this.ambientSource = ambientSource;
        }
    }

    private static final Object STATE_LOCK = new Object();
    private static volatile Application appContext;
    private static volatile CustomAiConfig testConfigOverride;

    private static volatile boolean alwaysOnRunning = false;
    private static volatile long lastAlwaysOnEventMs = 0L;
    private static volatile String lastStatusSummary = "等待全天智记通道…";

    // Sliding two-clause window, partial-frame fallback, and batch burst coalescing state
    private static String prevClause = "";
    private static String prevClauseRole = "";
    private static long prevClauseUptimeMs = 0L;
    private static String lastPartialRoundId = "";
    private static String lastPartialRole = "";
    private static String lastPartialText = "";
    private static long lastPartialLogUptimeMs = 0L;
    private static long lastPartialProbeUptimeMs = 0L;
    private static String lastPartialProbedCompact = "";
    private static final List<PendingCandidate> pendingBurst = new ArrayList<>();
    private static ScheduledFuture<?> pendingBurstTask = null;
    private static long lastSearchTriggeredUptimeMs = 0L;
    private static long lastSongStartedUptimeMs = 0L;
    private static String recentlyStoppedTrackKey = "";
    private static long recentlyStoppedUntilUptimeMs = 0L;
    private static final AtomicInteger SEARCH_SEQ = new AtomicInteger(0);

    private SingAlongLyricsEngine() {}

    // ==================== Data Models ====================

    public static final class LyricSearchHit {
        public final String platform;     // "QQ音乐" or "网易云音乐"
        public final String songId;       // QQ songmid or NetEase song id
        public final String title;
        public final String artist;
        public final double score;
        public final String matchedLine;
        public final boolean originalStudio;

        public LyricSearchHit(
                String platform,
                String songId,
                String title,
                String artist,
                double score,
                String matchedLine,
                boolean originalStudio
        ) {
            this.platform = safe(platform);
            this.songId = safe(songId);
            this.title = safe(title);
            this.artist = safe(artist);
            this.score = score;
            this.matchedLine = safe(matchedLine);
            this.originalStudio = originalStudio;
        }
    }

    public static final class LineMatch {
        public final int lineIndex;
        public final long lineTimeMs;
        public final long anchorSongMs;
        public final double score;
        public final String lineText;

        public LineMatch(int lineIndex, long lineTimeMs, long anchorSongMs, double score, String lineText) {
            this.lineIndex = lineIndex;
            this.lineTimeMs = lineTimeMs;
            this.anchorSongMs = anchorSongMs;
            this.score = score;
            this.lineText = safe(lineText);
        }
    }

    public static final class IdentificationResult {
        public final boolean matched;
        public final String via; // "0-Token QQ音乐" / "0-Token 网易云音乐" / "快模型灰区纠错"
        public final String title;
        public final String artist;
        public final double score;
        public final LyricsTeleprompterBridge.LyricsManuscript manuscript;
        public final LineMatch anchor;

        public IdentificationResult(
                boolean matched,
                String via,
                String title,
                String artist,
                double score,
                LyricsTeleprompterBridge.LyricsManuscript manuscript,
                LineMatch anchor
        ) {
            this.matched = matched;
            this.via = safe(via);
            this.title = safe(title);
            this.artist = safe(artist);
            this.score = score;
            this.manuscript = manuscript;
            this.anchor = anchor;
        }
    }

    // ==================== Lifecycle & Public Status ====================

    public static void init(Application app) {
        if (app != null) {
            appContext = app;
            AlwaysOnShadowAsr.init(app);
        }
    }

    public static void setTestConfigOverride(CustomAiConfig cfg) {
        testConfigOverride = cfg;
    }

    public static void clearStateForTest() {
        synchronized (STATE_LOCK) {
            prevClause = "";
            prevClauseRole = "";
            prevClauseUptimeMs = 0L;
            lastPartialRoundId = "";
            lastPartialRole = "";
            lastPartialText = "";
            lastPartialLogUptimeMs = 0L;
            lastPartialProbeUptimeMs = 0L;
            lastPartialProbedCompact = "";
            pendingBurst.clear();
            if (pendingBurstTask != null) {
                pendingBurstTask.cancel(false);
                pendingBurstTask = null;
            }
            lastSearchTriggeredUptimeMs = 0L;
            lastSongStartedUptimeMs = 0L;
            recentlyStoppedTrackKey = "";
            recentlyStoppedUntilUptimeMs = 0L;
            alwaysOnRunning = false;
            lastAlwaysOnEventMs = 0L;
        }
    }

    public static void onAlwaysOnInitWorkflow(AlwaysOnController ctrl, RayNeoAlwaysOnConfig config) {
        AlwaysOnShadowAsr.onAlwaysOnInitWorkflow(config);
    }

    public static void onAlwaysOnStart(AlwaysOnController ctrl) {
        alwaysOnRunning = true;
        lastAlwaysOnEventMs = System.currentTimeMillis();
        AlwaysOnShadowAsr.onAlwaysOnStart();
        lastStatusSummary = "🟢 全天智记通道在线 · 哼歌待命";
        safeLogI("AlwaysOn channel started -> sing-along listener active");
    }

    public static void onAlwaysOnStop(AlwaysOnController ctrl) {
        alwaysOnRunning = false;
        AlwaysOnShadowAsr.onAlwaysOnStop();
        synchronized (STATE_LOCK) {
            prevClause = "";
            prevClauseRole = "";
            prevClauseUptimeMs = 0L;
            lastPartialRoundId = "";
            lastPartialRole = "";
            lastPartialText = "";
            lastPartialLogUptimeMs = 0L;
            lastPartialProbeUptimeMs = 0L;
            lastPartialProbedCompact = "";
            pendingBurst.clear();
            if (pendingBurstTask != null) {
                pendingBurstTask.cancel(false);
                pendingBurstTask = null;
            }
        }
        lastStatusSummary = "⚪ 全天智记通道未开启（请在雷鸟 App 开启全天智记）";
        safeLogI("AlwaysOn channel stopped");
    }

    public static void onAlwaysOnStartResult(AlwaysOnController ctrl, boolean success, String msg) {
        alwaysOnRunning = success;
        lastAlwaysOnEventMs = System.currentTimeMillis();
        safeLogI("[AO-START-RESULT] success=" + success + " msg=" + safe(msg));
        if (!success) {
            lastStatusSummary = "⚠ 全天智记启动失败：" + safe(msg);
        }
    }

    public static void onAlwaysOnError(AlwaysOnController ctrl, int code, String msg) {
        safeLogW("[AO-ERROR] code=" + code + " msg=" + safe(msg));
    }

    /**
     * MOD-09: Intercepts AlwaysOn 0xA8 (phone_always_on_realtime_page_state) flag before BLE send.
     * When Sing-Along Fast Realtime is enabled, keeps inRealtimePage=true so glasses stream live A3
     * audio frames immediately (~2-4s latency) instead of 15-30s low-frequency background batching.
     */
    public static boolean resolveAlwaysOnRealtimeFlag(Object alwaysOnMgr, boolean origInRealtimePage) {
        CustomAiConfig cfg = loadConfig(appContext);
        if (cfg.enableSingAlongLyrics && cfg.singAlongFastRealtime) {
            if (!origInRealtimePage) {
                safeLogI("[A8-REALTIME] override inRealtimePage false -> true (fast sing-along mode)");
            }
            return true;
        }
        return origInRealtimePage;
    }

    /**
     * Piggybacks on real-time ASRTask streams (e.g. MOD-06 有问必答 venus_proactive_ai_asr) for
     * sub-2s real-time sing-along detection whenever those modes are active.
     */
    public static void onExternalRealtimeAsr(String taskName, String rawText, boolean finished) {
        String tn = safe(taskName).toLowerCase(Locale.ROOT);
        if (tn.contains("teleprompter")) return; // Never feed teleprompter's own voice-scroll ASR back
        if (AlwaysOnShadowAsr.SHADOW_TASK_NAME.equalsIgnoreCase(tn)) return;
        String clean = safe(rawText);
        if (clean.isEmpty()) return;
        long nowUp = SystemClock.uptimeMillis();
        if (finished) {
            safeLogI("[EXT-ASR-FINAL] src=" + tn + " text=" + clean);
            processFinalUtterance("host", clean, nowUp);
        } else {
            tryEarlyPartialStage1Probe("host", clean, nowUp);
        }
    }

    /**
     * Receives ultra-fast streaming ASR results from {@link AlwaysOnShadowAsr} while in standby
     * (全天智记 A3 音频流影子识别), bypassing AlwaysOn's 15~60s server batching delay.
     */
    public static void onShadowRealtimeAsr(String rawText, boolean finished, boolean recentVpu) {
        String clean = safe(rawText);
        if (clean.isEmpty()) return;
        alwaysOnRunning = true;
        lastAlwaysOnEventMs = System.currentTimeMillis();
        long nowUp = SystemClock.uptimeMillis();
        CustomAiConfig cfg = loadConfig(appContext);
        if (!cfg.enableSingAlongLyrics || !cfg.singAlongFastRealtime) return;

        // When user explicitly selected host-only scope, respect recent VPU flag; in default "all"
        // scope still allow ambient songs while applying stricter anti-TV/video gating when vpu=false.
        boolean ambientSource = !recentVpu;
        String effectiveRole = CustomAiConfig.SING_ALONG_ROLE_HOST.equals(
                CustomAiConfig.normalizeSingAlongRoleScope(cfg.singAlongRoleScope))
                ? (recentVpu ? "host" : "guest")
                : "host";

        if (finished) {
            safeLogI("[SHADOW-ASR-FINAL] vpu=" + recentVpu + " text=" + clean);
            processFinalUtterance(effectiveRole, clean, nowUp, ambientSource);
        } else {
            boolean shouldLog;
            synchronized (STATE_LOCK) {
                shouldLog = (nowUp - lastPartialLogUptimeMs) >= 1500L;
                if (shouldLog) lastPartialLogUptimeMs = nowUp;
            }
            if (shouldLog) {
                safeLogI("[SHADOW-ASR-PARTIAL] vpu=" + recentVpu + " text=" + clean);
            }
            tryEarlyPartialStage1Probe(effectiveRole, clean, nowUp, ambientSource);
        }
    }

    public static void onGlassesManuallyStopped(String trackKey) {
        synchronized (STATE_LOCK) {
            recentlyStoppedTrackKey = safe(trackKey);
            recentlyStoppedUntilUptimeMs = SystemClock.uptimeMillis() + MANUAL_STOP_COOLDOWN_MS;
        }
    }

    public static boolean isAlwaysOnChannelOnline() {
        if (alwaysOnRunning) return true;
        long last = lastAlwaysOnEventMs;
        return last > 0L && (System.currentTimeMillis() - last) < ALWAYSON_ACTIVE_FRESH_MS;
    }

    public static String getChannelStatusBanner(Context ctx) {
        CustomAiConfig cfg = loadConfig(ctx);
        if (!cfg.enableSingAlongLyrics) {
            return "⏸ 哼歌识词已关闭";
        }
        if (isAlwaysOnChannelOnline()) {
            String roleLabel = CustomAiConfig.SING_ALONG_ROLE_HOST.equals(
                    CustomAiConfig.normalizeSingAlongRoleScope(cfg.singAlongRoleScope))
                    ? "仅自己 (host)" : "全部含歌声";
            String badge = AlwaysOnShadowAsr.getDiagnosticBadge();
            String extra = badge.isEmpty() ? "" : (" · " + badge);
            return "🟢 全天智记在线（" + roleLabel + extra + "）· " + lastStatusSummary;
        }
        return "⚪ 暂未收到全天智记流 · 请确认雷鸟 App「全天智记」已开启";
    }

    // ==================== Voice Command Router ====================

    public static int matchVoiceCommand(String rawAsr) {
        if (rawAsr == null) return CMD_NONE;
        String clean = PAT_WAKE_PREFIX.matcher(rawAsr.trim()).replaceFirst("");
        clean = clean.replaceAll("[。！？!?，,、.\\s]+$", "").trim();
        if (clean.isEmpty() || clean.length() > 20) return CMD_NONE;

        if (clean.matches("^(?:请|帮我)?(?:打开|开启|启动|进入)(?:一下)?(?:哼歌|清唱|唱歌)(?:识词|出词|提词|歌词|模式)(?:功能)?(?:吧|呀|啊)?$")) {
            return CMD_ENABLE;
        }
        if (clean.matches("^(?:请|帮我)?(?:关闭|关掉|退出|停止)(?:一下)?(?:哼歌|清唱|唱歌)(?:识词|出词|提词|歌词|模式)(?:功能)?(?:吧|呀|啊)?$")) {
            return CMD_DISABLE;
        }
        return CMD_NONE;
    }

    public static String executeVoiceCommand(Context ctx, int cmd, long logId) {
        Context target = ctx != null ? ctx.getApplicationContext() : appContext;
        CustomAiConfig cfg = loadConfig(target);
        if (cmd == CMD_ENABLE) {
            cfg.enableSingAlongLyrics = true;
            if (target != null) cfg.save(target);
            if (logId > 0L) CustomAiCallLog.addEvent(logId, "SING_ALONG_ENABLED");
            return "已开启日常哼歌识词上屏，随口唱出歌词就会自动出现在眼镜上。";
        }
        if (cmd == CMD_DISABLE) {
            cfg.enableSingAlongLyrics = false;
            if (target != null) cfg.save(target);
            LyricsTeleprompterBridge.stopSingAlongSession("语音关闭哼歌识词");
            if (logId > 0L) CustomAiCallLog.addEvent(logId, "SING_ALONG_DISABLED");
            return "已关闭日常哼歌识词功能。";
        }
        return "";
    }

    // ==================== MOD-08 Entry Point ====================

    public static void onAlwaysOnResponse(AlwaysOnController ctrl, RayNeoAlwaysOnResponse resp) {
        if (resp == null) return;
        alwaysOnRunning = true;
        lastAlwaysOnEventMs = System.currentTimeMillis();

        final long nowUp = SystemClock.uptimeMillis();
        final String role = safe(resp.getRole()).toLowerCase(Locale.ROOT);
        final String roundId = safe(resp.getRoundId());
        final String incomingText = safe(resp.getText());
        final boolean finished = resp.getFinished();

        String flushedPrevRole = null;
        String flushedPrevText = null;
        String resolvedFinalText = null;

        synchronized (STATE_LOCK) {
            if (!finished) {
                // If a new roundId begins while an earlier round had non-empty partial text without a finished=true frame, flush it!
                if (!roundId.isEmpty() && !lastPartialRoundId.isEmpty()
                        && !roundId.equals(lastPartialRoundId) && !lastPartialText.isEmpty()) {
                    flushedPrevRole = lastPartialRole;
                    flushedPrevText = lastPartialText;
                    lastPartialRoundId = "";
                    lastPartialRole = "";
                    lastPartialText = "";
                }
                if (!incomingText.isEmpty()) {
                    boolean newRound = !roundId.equals(lastPartialRoundId);
                    lastPartialRoundId = roundId;
                    lastPartialRole = role;
                    lastPartialText = incomingText;
                    if (newRound || (nowUp - lastPartialLogUptimeMs) >= 1500L) {
                        lastPartialLogUptimeMs = nowUp;
                        safeLogI("[AO-PARTIAL] role=" + role + " round=" + roundId + " text=" + incomingText);
                    }
                }
            } else {
                // On finished=true, fall back to buffered partial text for this round if final frame omits text
                if (!incomingText.isEmpty()) {
                    resolvedFinalText = incomingText;
                } else if (!lastPartialText.isEmpty()
                        && (roundId.isEmpty() || lastPartialRoundId.isEmpty() || roundId.equals(lastPartialRoundId))) {
                    resolvedFinalText = lastPartialText;
                }
                lastPartialRoundId = "";
                lastPartialRole = "";
                lastPartialText = "";
            }
        }

        if (flushedPrevText != null && !flushedPrevText.isEmpty()) {
            safeLogI("[AO-ROUND-FLUSH] role=" + flushedPrevRole + " text=" + flushedPrevText);
            processFinalUtterance(flushedPrevRole, flushedPrevText, nowUp);
        }
        if (!finished && !incomingText.isEmpty()) {
            tryEarlyPartialStage1Probe(role, incomingText, nowUp);
        }
        if (finished) {
            safeLogI("[AO-FINAL] role=" + role + " round=" + roundId
                    + " text=" + (resolvedFinalText != null ? resolvedFinalText : ""));
            if (resolvedFinalText != null && !resolvedFinalText.isEmpty()) {
                processFinalUtterance(role, resolvedFinalText, nowUp);
            }
        }
    }

    /**
     * Strict 0-Token Stage-1-only probe on live streaming partial frames (finished=false) when
     * >= 8 lyric units are already recognized, letting glasses light up BEFORE the sentence ends.
     */
    private static void tryEarlyPartialStage1Probe(final String role, final String rawText, final long nowUp) {
        tryEarlyPartialStage1Probe(role, rawText, nowUp, false);
    }

    private static void tryEarlyPartialStage1Probe(
            final String role, final String rawText, final long nowUp, final boolean ambientSource) {
        final Application app = appContext;
        final CustomAiConfig cfg = loadConfig(app);
        if (!cfg.enableSingAlongLyrics || !cfg.singAlongFastRealtime) return;
        if (!isRoleAllowed(role, cfg.singAlongRoleScope)) return;
        if (app != null && LyricsTeleprompterBridge.isAllowedMusicPlaying(app)) return;
        if (LyricsTeleprompterBridge.getActiveSingAlongManuscript() != null) return;

        final String curClause = cleanUtteranceText(rawText);
        if (curClause.isEmpty() || looksLikeDailySpeechOrNoise(curClause)) return;
        int minPartialUnits = ambientSource ? (MIN_PARTIAL_LYRIC_UNITS + 2) : MIN_PARTIAL_LYRIC_UNITS;
        if (countEffectiveLyricUnits(curClause) < minPartialUnits) return;

        final String compact = compactForSimilarity(curClause);
        synchronized (STATE_LOCK) {
            if (nowUp - lastPartialProbeUptimeMs < PARTIAL_PROBE_INTERVAL_MS) return;
            if (!lastPartialProbedCompact.isEmpty()
                    && (compact.equals(lastPartialProbedCompact)
                    || (compact.startsWith(lastPartialProbedCompact)
                    && compact.length() - lastPartialProbedCompact.length() < 3))) {
                return;
            }
            lastPartialProbeUptimeMs = nowUp;
            lastPartialProbedCompact = compact;
        }

        final int seq = SEARCH_SEQ.incrementAndGet();
        WORKER.execute(new Runnable() {
            @Override
            public void run() {
                if (seq != SEARCH_SEQ.get()) return;
                try {
                    IdentificationResult result = identifyAndPrepareManuscriptInternal(
                            cfg, curClause, curClause, curClause,
                            false, STAGE1_PARTIAL_THRESHOLD, false, null, null);
                    if (seq != SEARCH_SEQ.get()) return;
                    if (result == null || !result.matched || result.manuscript == null || result.anchor == null) {
                        return;
                    }
                    if (app != null && LyricsTeleprompterBridge.isAllowedMusicPlaying(app)) return;
                    synchronized (STATE_LOCK) {
                        long curUp = SystemClock.uptimeMillis();
                        if (curUp < recentlyStoppedUntilUptimeMs
                                && !recentlyStoppedTrackKey.isEmpty()
                                && recentlyStoppedTrackKey.equals(result.manuscript.trackKey)) {
                            return;
                        }
                        if (LyricsTeleprompterBridge.getActiveSingAlongManuscript() != null) return;
                        lastSongStartedUptimeMs = curUp;
                    }
                    lastStatusSummary = "⚡ 极速命中《" + result.title + "》(" + result.via + ")";
                    recordCallLog(app, cfg, curClause, curClause, result);
                    safeLogI("[SING-ALONG-PARTIAL-HIT] via=" + result.via
                            + " song=" + result.title + " - " + result.artist
                            + " score=" + formatScore(result.score)
                            + " anchorLine=#" + result.anchor.lineIndex
                            + " (" + result.anchor.lineText + ") anchorMs=" + result.anchor.anchorSongMs);
                    AlwaysOnShadowAsr.onSingAlongLyricsStarted();
                    LyricsTeleprompterBridge.startSingAlongSession(
                            app, result.manuscript, result.anchor.anchorSongMs, nowUp);
                } catch (Throwable t) {
                    safeLogW("SingAlong partial probe error: " + t.getMessage());
                }
            }
        });
    }

    private static void processFinalUtterance(final String role, final String rawText, final long utteranceEndUptimeMs) {
        processFinalUtterance(role, rawText, utteranceEndUptimeMs, false);
    }

    private static void processFinalUtterance(
            final String role, final String rawText, final long utteranceEndUptimeMs, final boolean ambientSource) {
        final Application app = appContext;
        final CustomAiConfig cfg = loadConfig(app);
        if (!cfg.enableSingAlongLyrics) {
            safeLogI("[AO-SKIP] disabled");
            return;
        }

        String preview = rawText.length() > 16 ? rawText.substring(0, 16) + "…" : rawText;
        lastStatusSummary = "🎙 最近(" + (role.isEmpty() ? "?" : role) + ")：「" + preview + "」";

        if (!isRoleAllowed(role, cfg.singAlongRoleScope)) {
            safeLogI("[AO-SKIP] role_filtered role=" + role + " scope=" + cfg.singAlongRoleScope + " text=" + rawText);
            return;
        }

        // Stand down silently whenever an allowed music player is already actively playing
        if (app != null && LyricsTeleprompterBridge.isAllowedMusicPlaying(app)) {
            safeLogI("[AO-SKIP] allowed_music_playing text=" + rawText);
            return;
        }

        final String curClause = cleanUtteranceText(rawText);
        if (curClause.isEmpty() || looksLikeDailySpeechOrNoise(curClause)) {
            safeLogI("[AO-SKIP] daily_or_noise text=" + curClause);
            return;
        }

        final int curUnits = countEffectiveLyricUnits(curClause);
        if (ambientSource) {
            // Non-wearer ambient speech (e.g. TV / short videos where bone-conduction VPU is false):
            // require a longer >=8-unit lyric line so 6-char everyday dialogue never false-triggers.
            if (curUnits < 8) {
                safeLogI("[AO-SKIP] ambient_too_short units=" + curUnits + " text=" + curClause);
                return;
            }
        } else if (curUnits < 2) {
            safeLogI("[AO-SKIP] too_short units=" + curUnits + " text=" + curClause);
            return;
        }

        final String combinedWindow;
        final String queryToSearch;
        synchronized (STATE_LOCK) {
            boolean hasRecentPrev = !prevClause.isEmpty()
                    && (utteranceEndUptimeMs - prevClauseUptimeMs) <= CLAUSE_WINDOW_MS
                    && (prevClauseRole.isEmpty() || role.isEmpty() || prevClauseRole.equals(role));
            if (hasRecentPrev) {
                String merged = prevClause + " " + curClause;
                combinedWindow = merged.length() <= 42 ? merged : curClause;
            } else {
                combinedWindow = curClause;
            }

            // Update sliding clause buffer for next utterance:
            // Preserve stitched short sung fragments (e.g. "童话里" + "都是" + "骗人的") when slow-singing
            // so a multi-fragment verse triggers immediately once it reaches >= MIN_DIRECT_LYRIC_UNITS.
            prevClause = (!ambientSource && curUnits < 4) ? combinedWindow : curClause;
            prevClauseRole = role;
            prevClauseUptimeMs = utteranceEndUptimeMs;

            int windowUnits = countEffectiveLyricUnits(combinedWindow);
            if (curUnits < MIN_DIRECT_LYRIC_UNITS && windowUnits < MIN_DIRECT_LYRIC_UNITS) {
                // Short 2~5 unit phrase -> wait up to 8.5s for the following fragment/line to join it
                safeLogI("[AO-WAIT] short_clause units=" + curUnits + " winUnits=" + windowUnits + " text=" + combinedWindow);
                return;
            }
            queryToSearch = (curUnits >= MIN_DIRECT_LYRIC_UNITS) ? curClause : combinedWindow;
        }

        // Fast 0ms check: if a sing-along song is already scrolling on glasses and the user is still
        // singing lines from that exact song, do NOT fire network requests or risk switching songs!
        final LyricsTeleprompterBridge.LyricsManuscript activeSa =
                LyricsTeleprompterBridge.getActiveSingAlongManuscript();
        if (activeSa != null) {
            LineMatch sameHit = findBestLineMatchInManuscript(activeSa, curClause, combinedWindow);
            if (sameHit != null && sameHit.score >= SAME_SONG_HOLD_THRESHOLD) {
                safeLogI("[SAME-SONG-HOLD] Still singing " + activeSa.title
                        + " (score=" + formatScore(sameHit.score) + ", line=" + sameHit.lineText + ")");
                return;
            }
            synchronized (STATE_LOCK) {
                if (utteranceEndUptimeMs - lastSongStartedUptimeMs < SONG_SWITCH_COOLDOWN_MS) {
                    return;
                }
            }
        }

        // Debounced burst coalescing (180ms): AlwaysOn (全天智记) frequently flushes multi-clause
        // bursts (:d0-1, :d0-2, :d0-3) 5~15ms apart. Collecting the burst before searching prevents
        // an earlier chat clause from consuming the throttle and dropping the actual sung lyrics!
        synchronized (STATE_LOCK) {
            pendingBurst.add(new PendingCandidate(
                    cfg, queryToSearch, curClause, combinedWindow, utteranceEndUptimeMs, ambientSource));
            while (pendingBurst.size() > 4) {
                pendingBurst.remove(0);
            }
            if (pendingBurstTask != null) {
                pendingBurstTask.cancel(false);
            }
            pendingBurstTask = BURST_SCHEDULER.schedule(new Runnable() {
                @Override
                public void run() {
                    flushPendingBurst();
                }
            }, BURST_DEBOUNCE_MS, TimeUnit.MILLISECONDS);
        }
    }

    private static void flushPendingBurst() {
        final List<PendingCandidate> batch;
        synchronized (STATE_LOCK) {
            pendingBurstTask = null;
            if (pendingBurst.isEmpty()) return;
            long nowUp = SystemClock.uptimeMillis();
            if (nowUp - lastSearchTriggeredUptimeMs < MIN_SEARCH_INTERVAL_MS) {
                // Re-schedule slightly later rather than dropping the burst
                long delay = Math.max(120L, MIN_SEARCH_INTERVAL_MS - (nowUp - lastSearchTriggeredUptimeMs));
                pendingBurstTask = BURST_SCHEDULER.schedule(new Runnable() {
                    @Override
                    public void run() {
                        flushPendingBurst();
                    }
                }, delay, TimeUnit.MILLISECONDS);
                return;
            }
            lastSearchTriggeredUptimeMs = nowUp;
            batch = new ArrayList<>(pendingBurst);
            pendingBurst.clear();
        }

        final Application app = appContext;
        final int seq = SEARCH_SEQ.incrementAndGet();
        final LyricsTeleprompterBridge.LyricsManuscript activeSa =
                LyricsTeleprompterBridge.getActiveSingAlongManuscript();
        final boolean switchingMidSong = (activeSa != null);

        WORKER.execute(new Runnable() {
            @Override
            public void run() {
                if (seq != SEARCH_SEQ.get()) return;
                // Evaluate newest clauses first (at most 2 distinct queries per burst) so the latest
                // sung line wins immediately without spamming network requests on long chat bursts.
                int evaluated = 0;
                String lastCheckedQuery = "";
                for (int i = batch.size() - 1; i >= 0 && evaluated < 2; i--) {
                    if (seq != SEARCH_SEQ.get()) return;
                    PendingCandidate cand = batch.get(i);
                    if (cand.queryToSearch.equals(lastCheckedQuery)) continue;
                    lastCheckedQuery = cand.queryToSearch;
                    evaluated++;

                    try {
                        IdentificationResult result = cand.ambientSource
                                ? identifyAndPrepareManuscriptInternal(
                                        cand.cfg, cand.queryToSearch, cand.curClause, cand.combinedWindow,
                                        switchingMidSong, STAGE1_PARTIAL_THRESHOLD, false, null, null)
                                : identifyAndPrepareManuscript(
                                        cand.cfg, cand.queryToSearch, cand.curClause, cand.combinedWindow,
                                        switchingMidSong, null, null);
                        if (seq != SEARCH_SEQ.get()) return;
                        if (result == null || !result.matched || result.manuscript == null || result.anchor == null) {
                            continue;
                        }
                        if (app != null && LyricsTeleprompterBridge.isAllowedMusicPlaying(app)) {
                            return;
                        }
                        synchronized (STATE_LOCK) {
                            long nowUp = SystemClock.uptimeMillis();
                            if (nowUp < recentlyStoppedUntilUptimeMs
                                    && !recentlyStoppedTrackKey.isEmpty()
                                    && recentlyStoppedTrackKey.equals(result.manuscript.trackKey)) {
                                safeLogI("[COOLDOWN-SKIP] User recently exited " + result.title + " on temple");
                                return;
                            }
                            LyricsTeleprompterBridge.LyricsManuscript curLive =
                                    LyricsTeleprompterBridge.getActiveSingAlongManuscript();
                            if (curLive != null && curLive.trackKey.equals(result.manuscript.trackKey)) {
                                return;
                            }
                            lastSongStartedUptimeMs = nowUp;
                        }

                        lastStatusSummary = "🎤 已命中《" + result.title + "》(" + result.via + ")";
                        recordCallLog(app, cand.cfg, cand.curClause, cand.combinedWindow, result);
                        safeLogI("[SING-ALONG-HIT] via=" + result.via
                                + " song=" + result.title + " - " + result.artist
                                + " score=" + formatScore(result.score)
                                + " anchorLine=#" + result.anchor.lineIndex
                                + " (" + result.anchor.lineText + ") anchorMs=" + result.anchor.anchorSongMs);

                        AlwaysOnShadowAsr.onSingAlongLyricsStarted();
                        LyricsTeleprompterBridge.startSingAlongSession(
                                app, result.manuscript, result.anchor.anchorSongMs, cand.utteranceEndUptimeMs);
                        return;
                    } catch (Throwable t) {
                        safeLogW("SingAlong worker error: " + t.getMessage());
                    }
                }
            }
        });
    }

    // ==================== Two-Stage Funnel Core (Testable Pure Logic) ====================

    public static boolean isRoleAllowed(String role, String roleScope) {
        if (CustomAiConfig.SING_ALONG_ROLE_ALL.equals(
                CustomAiConfig.normalizeSingAlongRoleScope(roleScope))) {
            return true;
        }
        String r = safe(role).toLowerCase(Locale.ROOT);
        // Host-only mode: accept "host" (or empty if firmware doesn't tag role), strictly reject "guest"
        return r.isEmpty() || "host".equals(r) || "self".equals(r) || "me".equals(r);
    }

    public static boolean looksLikeDailySpeechOrNoise(String rawText) {
        String clean = cleanUtteranceText(rawText);
        if (clean.isEmpty()) return true;
        String compact = compactForSimilarity(clean);
        if (compact.isEmpty()) return true;
        if (PAT_PURE_FILLER.matcher(compact).matches()) return true;
        if (PAT_DAILY_LOGISTICS.matcher(clean).find()) return true;
        // Reject heavy digit/phone-number/time utterances (e.g. "2026年11月28号下午3点")
        int digits = 0;
        for (int i = 0; i < compact.length(); i++) {
            char ch = compact.charAt(i);
            if (ch >= '0' && ch <= '9') digits++;
        }
        return digits >= 4;
    }

    public static int countEffectiveLyricUnits(String text) {
        if (text == null || text.isEmpty()) return 0;
        int cjk = 0;
        int latinWords = 0;
        boolean inLatin = false;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (isCjkOrKanaOrHangul(ch)) {
                cjk++;
                inLatin = false;
            } else if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
                if (!inLatin) {
                    latinWords++;
                    inLatin = true;
                }
            } else {
                inLatin = false;
            }
        }
        return cjk + latinWords * 2;
    }

    /**
     * Runs Stage 1 (0-Token QQ + NetEase lyric search) and optional Stage 2 (Fast LLM gray-zone
     * verification), fetches the full LRC manuscript, and anchors the exact sung line.
     */
    public static IdentificationResult identifyAndPrepareManuscript(
            CustomAiConfig cfg,
            String searchQuery,
            String curClause,
            String combinedWindow,
            boolean switchingMidSong,
            String qqBaseOverride,
            String netEaseBaseOverride
    ) {
        return identifyAndPrepareManuscriptInternal(
                cfg, searchQuery, curClause, combinedWindow,
                switchingMidSong, -1.0, true, qqBaseOverride, netEaseBaseOverride);
    }

    private static IdentificationResult identifyAndPrepareManuscriptInternal(
            CustomAiConfig cfg,
            String searchQuery,
            String curClause,
            String combinedWindow,
            boolean switchingMidSong,
            double explicitThreshold,
            boolean allowStage2Llm,
            String qqBaseOverride,
            String netEaseBaseOverride
    ) {
        String cleanSearch = cleanUtteranceText(searchQuery);
        if (cleanSearch.isEmpty()) return null;

        int qUnits = countEffectiveLyricUnits(cleanSearch);
        double directThreshold;
        if (explicitThreshold > 0.0) {
            directThreshold = explicitThreshold;
        } else {
            directThreshold = switchingMidSong
                    ? STAGE1_SWITCH_THRESHOLD
                    : (qUnits <= MIN_DIRECT_LYRIC_UNITS ? STAGE1_SHORT_HIGH_THRESHOLD : STAGE1_HIGH_THRESHOLD);
        }
        String displayMode = cfg != null
                ? CustomAiConfig.normalizeLyricsMode(cfg.lyricsDisplayMode)
                : CustomAiConfig.LYRICS_MODE_BILINGUAL;

        // ---- Stage 1A: QQ Music Free Full-Text Lyric Search (t=7) ----
        List<LyricSearchHit> candidates = new ArrayList<>();
        List<LyricSearchHit> qqHits = searchQqByLyricSnippet(cleanSearch, curClause, combinedWindow, qqBaseOverride);
        candidates.addAll(qqHits);
        LyricSearchHit best = pickBestHit(candidates);

        // ---- Stage 1B: NetEase Free Lyric Search (type=1006) if QQ didn't reach strong hit ----
        int neCount = 0;
        if (best == null || best.score < directThreshold) {
            List<LyricSearchHit> neHits = searchNetEaseByLyricSnippet(cleanSearch, curClause, combinedWindow, netEaseBaseOverride);
            neCount = neHits.size();
            candidates.addAll(neHits);
            best = pickBestHit(candidates);
        }

        safeLogI("[STAGE1] q=" + cleanSearch
                + " qq=" + qqHits.size() + " ne=" + neCount
                + " best=" + (best != null ? (best.title + "-" + best.artist + "@" + formatScore(best.score) + "(" + best.platform + ")") : "none")
                + " thresh=" + formatScore(directThreshold));

        // ---- Stage 1 Direct Hit (0 LLM Tokens!) ----
        if (best != null && best.score >= directThreshold) {
            LyricsTeleprompterBridge.LyricsManuscript ms = fetchManuscriptForHit(
                    best, displayMode, qqBaseOverride, netEaseBaseOverride);
            if (ms != null && ms.hasSyncedLyrics) {
                LineMatch anchor = findBestLineMatchInManuscript(ms, curClause, combinedWindow);
                if (anchor != null && anchor.score >= 0.45) {
                    return new IdentificationResult(
                            true, "0-Token " + best.platform, best.title, best.artist,
                            Math.max(best.score, anchor.score), ms, anchor);
                } else {
                    safeLogI("[STAGE1-ANCHOR-MISS] song=" + best.title + " anchorScore=" + (anchor != null ? formatScore(anchor.score) : "null"));
                }
            } else {
                safeLogI("[STAGE1-LRC-MISS] song=" + best.title + " no synced LRC");
            }
        }

        // ---- Stage 2: Gray-Zone Fast LLM Verification (only when 0.42 <= best < directThreshold or foreign cue) ----
        double bestScore = best != null ? best.score : 0.0;
        boolean foreignLyricCue = looksLikeForeignLyric(cleanSearch);
        boolean inGrayZone = (bestScore >= STAGE1_GRAY_MIN_THRESHOLD) || foreignLyricCue;
        if (!allowStage2Llm || !inGrayZone || cfg == null || !cfg.singAlongUseLlmFallback || !cfg.hasApiKey()) {
            safeLogI("[STAGE2-SKIP] inGray=" + inGrayZone + " bestScore=" + formatScore(bestScore)
                    + " foreign=" + foreignLyricCue + " llmEnabled=" + (cfg != null && cfg.singAlongUseLlmFallback));
            return null;
        }

        String[] llmGuess = verifyGrayZoneWithFastLlm(cfg, combinedWindow, candidates);
        if (llmGuess == null || llmGuess.length < 2 || llmGuess[0].isEmpty()) {
            safeLogI("[STAGE2-MISS] LLM returned NO/unparseable for q=" + combinedWindow);
            return null;
        }
        String guessedTitle = llmGuess[0];
        String guessedArtist = llmGuess[1];
        safeLogI("[STAGE2-GUESS] " + guessedTitle + " | " + guessedArtist);

        LyricsTeleprompterBridge.LyricsManuscript llmMs = LyricsTeleprompterBridge.fetchLyricsManuscriptOnline(
                guessedTitle, guessedArtist, 0L, "", displayMode, netEaseBaseOverride, qqBaseOverride);
        if (llmMs == null || !llmMs.hasSyncedLyrics) {
            return null;
        }

        LineMatch verifiedAnchor = findBestLineMatchInManuscript(llmMs, curClause, combinedWindow);
        if (verifiedAnchor == null) {
            return null;
        }
        // Cross-verification prevents LLM hallucinations on daily speech
        double minVerify = foreignLyricCue ? 0.24 : STAGE2_VERIFY_MIN_THRESHOLD;
        if (verifiedAnchor.score < minVerify) {
            safeLogI("[STAGE2-REJECT] LLM guessed " + guessedTitle + " - " + guessedArtist
                    + " but LRC cross-verify score too low (" + formatScore(verifiedAnchor.score) + ")");
            return null;
        }
        return new IdentificationResult(
                true, "快模型灰区纠错", llmMs.title, llmMs.artist,
                verifiedAnchor.score, llmMs, verifiedAnchor);
    }

    // ==================== Stage 1: QQ & NetEase Lyric Snippet Search ====================

    public static List<LyricSearchHit> searchQqByLyricSnippet(
            String query, String curClause, String combinedWindow, String qqBaseOverride) {
        List<LyricSearchHit> out = new ArrayList<>();
        String base = (qqBaseOverride != null && !qqBaseOverride.isEmpty())
                ? stripTrailingSlash(qqBaseOverride) : "https://c.y.qq.com";
        try {
            String compactQ = trimSearchQuery(query, 28);
            if (compactQ.isEmpty()) return out;
            String url = base + "/soso/fcgi-bin/client_search_cp?w=" + urlEncode(compactQ)
                    + "&t=7&p=1&n=6&format=json";
            Map<String, String> headers = new HashMap<>();
            headers.put("Referer", "https://y.qq.com/");
            String body = stripJsonpWrapper(httpGet(url, headers));
            if (body.isEmpty()) return out;

            Map<String, Object> root = JsonMini.parseObject(body);
            Map<String, Object> data = JsonMini.getMap(root, "data");
            Map<String, Object> lyric = JsonMini.getMap(data, "lyric");
            List<Object> list = JsonMini.getList(lyric, "list");
            if (list == null) return out;

            for (Object obj : list) {
                Map<String, Object> item = JsonMini.asMap(obj);
                if (item == null) continue;
                String title = safe(JsonMini.getString(item, "songname"));
                String mid = safe(JsonMini.getString(item, "songmid"));
                String album = safe(JsonMini.getString(item, "albumname"));
                String rawContent = safe(JsonMini.getString(item, "content"));
                if (title.isEmpty() || mid.isEmpty() || rawContent.isEmpty()) continue;

                // Purify podcasts / audiobooks / AI-transcribed talk shows
                if (isPodcastOrNonMusic(title, album, rawContent)) continue;

                StringBuilder artistSb = new StringBuilder();
                List<Object> singers = JsonMini.getList(item, "singer");
                if (singers != null) {
                    for (Object so : singers) {
                        Map<String, Object> sm = JsonMini.asMap(so);
                        String sn = safe(JsonMini.getString(sm, "name"));
                        if (!sn.isEmpty()) {
                            if (artistSb.length() > 0) artistSb.append('/');
                            artistSb.append(sn);
                        }
                    }
                }
                String artist = artistSb.toString();

                List<String> lines = extractCleanContentLines(rawContent);
                BestSpanScore span = scoreLinesAgainstQuery(lines, curClause, combinedWindow);
                if (span.score <= 0.15) continue;

                boolean orig = !PAT_NON_ORIGINAL_VERSION.matcher(title + " " + album).find();
                out.add(new LyricSearchHit("QQ音乐", mid, title, artist, span.score, span.matchedText, orig));
            }
        } catch (Throwable t) {
            safeLogW("searchQqByLyricSnippet error: " + t.getMessage());
        }
        return out;
    }

    public static List<LyricSearchHit> searchNetEaseByLyricSnippet(
            String query, String curClause, String combinedWindow, String netEaseBaseOverride) {
        List<LyricSearchHit> out = new ArrayList<>();
        String base = (netEaseBaseOverride != null && !netEaseBaseOverride.isEmpty())
                ? stripTrailingSlash(netEaseBaseOverride) : "https://music.163.com";
        try {
            String compactQ = trimSearchQuery(query, 28);
            if (compactQ.isEmpty()) return out;
            String url = base + "/api/cloudsearch/pc?s=" + urlEncode(compactQ) + "&type=1006&limit=5";
            Map<String, String> headers = new HashMap<>();
            headers.put("Referer", "https://music.163.com/");
            String body = httpGet(url, headers);
            if (body.isEmpty()) return out;

            Map<String, Object> root = JsonMini.parseObject(body);
            Map<String, Object> result = JsonMini.getMap(root, "result");
            List<Object> songs = JsonMini.getList(result, "songs");
            if (songs == null) return out;

            for (Object obj : songs) {
                Map<String, Object> sm = JsonMini.asMap(obj);
                if (sm == null) continue;
                Object idObj = sm.get("id");
                String songId = idObj instanceof Number
                        ? String.valueOf(((Number) idObj).longValue())
                        : safe(JsonMini.getString(sm, "id"));
                String title = safe(JsonMini.getString(sm, "name"));
                if (songId.isEmpty() || title.isEmpty()) continue;

                Map<String, Object> al = JsonMini.getMap(sm, "al");
                String album = safe(JsonMini.getString(al, "name"));

                StringBuilder artistSb = new StringBuilder();
                List<Object> ars = JsonMini.getList(sm, "ar");
                if (ars != null) {
                    for (Object ao : ars) {
                        Map<String, Object> am = JsonMini.asMap(ao);
                        String an = safe(JsonMini.getString(am, "name"));
                        if (!an.isEmpty()) {
                            if (artistSb.length() > 0) artistSb.append('/');
                            artistSb.append(an);
                        }
                    }
                }
                String artist = artistSb.toString();

                List<String> lines = new ArrayList<>();
                List<Object> rawLyrics = JsonMini.getList(sm, "lyrics");
                if (rawLyrics != null) {
                    for (Object lo : rawLyrics) {
                        if (lo instanceof String) {
                            lines.addAll(extractCleanContentLines((String) lo));
                        }
                    }
                }
                if (lines.isEmpty()) continue;
                if (isPodcastOrNonMusic(title, album, lines.get(0))) continue;

                BestSpanScore span = scoreLinesAgainstQuery(lines, curClause, combinedWindow);
                if (span.score <= 0.15) continue;

                boolean orig = !PAT_NON_ORIGINAL_VERSION.matcher(title + " " + album).find();
                out.add(new LyricSearchHit("网易云音乐", songId, title, artist, span.score, span.matchedText, orig));
            }
        } catch (Throwable t) {
            safeLogW("searchNetEaseByLyricSnippet error: " + t.getMessage());
        }
        return out;
    }

    private static LyricsTeleprompterBridge.LyricsManuscript fetchManuscriptForHit(
            LyricSearchHit hit,
            String displayMode,
            String qqBaseOverride,
            String netEaseBaseOverride
    ) {
        if ("QQ音乐".equals(hit.platform) && !hit.songId.isEmpty()) {
            LyricsTeleprompterBridge.LrcBundle qqBundle = LyricsTeleprompterBridge.fetchQqLrcBundle(
                    hit.title, hit.artist, 0L, hit.songId, qqBaseOverride);
            if (qqBundle != null && qqBundle.hasMainLrc()) {
                return LyricsTeleprompterBridge.parseLrcBundleAndBuildManuscript(
                        hit.title, hit.artist, qqBundle, displayMode, "QQ音乐");
            }
        } else if ("网易云音乐".equals(hit.platform) && !hit.songId.isEmpty()) {
            LyricsTeleprompterBridge.LrcBundle neBundle = LyricsTeleprompterBridge.fetchNetEaseLrcBundle(
                    hit.title, hit.artist, 0L, hit.songId, netEaseBaseOverride);
            if (neBundle != null && neBundle.hasMainLrc()) {
                return LyricsTeleprompterBridge.parseLrcBundleAndBuildManuscript(
                        hit.title, hit.artist, neBundle, displayMode, "网易云音乐");
            }
        }
        return LyricsTeleprompterBridge.fetchLyricsManuscriptOnline(
                hit.title, hit.artist, 0L, "", displayMode, netEaseBaseOverride, qqBaseOverride);
    }

    // ==================== Stage 2: Fast LLM Gray-Zone Classifier ====================

    private static String[] verifyGrayZoneWithFastLlm(
            CustomAiConfig cfg,
            String utterance,
            List<LyricSearchHit> stage1Candidates
    ) {
        try {
            String sysPrompt = "你是歌词识别判断器。用户开启了眼镜日常语音记录，下面可能是日常聊天，也可能是用户在清唱/哼唱某首歌的歌词（可能存在同音错字、漏字或外语空耳）。"
                    + "严格遵守：1) 如果是日常聊天/工作对话/无法确定具体歌名，只输出：NO  "
                    + "2) 只有当你非常确定这是一首真实歌曲的歌词片段时，才只输出一行：歌名|歌手（例如：晴天|周杰伦）。"
                    + "严禁解释，严禁加引号或多余文字。";
            StringBuilder userSb = new StringBuilder();
            userSb.append("语音转写：").append(utterance);
            if (stage1Candidates != null && !stage1Candidates.isEmpty()) {
                userSb.append("\n参考候选：");
                int n = Math.min(3, stage1Candidates.size());
                for (int i = 0; i < n; i++) {
                    LyricSearchHit h = stage1Candidates.get(i);
                    if (i > 0) userSb.append("；");
                    userSb.append(h.title).append("-").append(h.artist);
                }
            }
            OpenAiApiClient.EndpointConfig ep = cfg.toSingAlongFastEndpointConfig(sysPrompt);
            String raw = OpenAiApiClient.streamChat(ep, null, userSb.toString(), null, null);
            return parseLlmSongGuess(raw);
        } catch (Throwable t) {
            safeLogW("verifyGrayZoneWithFastLlm error: " + t.getMessage());
            return null;
        }
    }

    public static String[] parseLlmSongGuess(String rawReply) {
        if (rawReply == null) return null;
        String clean = rawReply.trim();
        if (clean.isEmpty()) return null;
        // Take first non-empty line
        String[] lines = clean.split("[\\r\\n]+");
        String first = "";
        for (String l : lines) {
            String t = l.trim();
            if (!t.isEmpty()) {
                first = t;
                break;
            }
        }
        if (first.isEmpty()) return null;
        String upper = first.toUpperCase(Locale.ROOT);
        if ("NO".equals(upper) || upper.startsWith("NO ") || upper.startsWith("NO.")
                || upper.startsWith("不是") || upper.startsWith("无法")) {
            return null;
        }
        first = first.replace("｜", "|").replace("《", "").replace("》", "").trim();
        int sep = first.indexOf('|');
        if (sep <= 0) return null;
        String title = first.substring(0, sep).trim();
        String artist = first.substring(sep + 1).trim();
        if (title.isEmpty() || title.length() > 40 || "NO".equalsIgnoreCase(title)) {
            return null;
        }
        if (artist.length() > 40) artist = artist.substring(0, 40).trim();
        return new String[]{title, artist};
    }

    // ==================== Exact Line Matching & Anchoring ====================

    /**
     * Finds the exact primary lyric line in {@code ms} corresponding to what the user just sang.
     * Uses {@code combinedWindow} to disambiguate repeated choruses, and breaks ties in favor of
     * the FIRST occurrence so auto-scroll doesn't end prematurely at the final chorus.
     */
    public static LineMatch findBestLineMatchInManuscript(
            LyricsTeleprompterBridge.LyricsManuscript ms,
            String curClause,
            String combinedWindow
    ) {
        if (ms == null || ms.lines == null || ms.lines.length == 0 || ms.lineTimesMs == null) {
            return null;
        }
        // Collect primary (non-companion, non-header/meta) line indices
        List<Integer> primaryIdx = new ArrayList<>();
        for (int i = 0; i < ms.lines.length; i++) {
            if (ms.companionFlags != null && i < ms.companionFlags.length && ms.companionFlags[i]) {
                continue;
            }
            String line = safe(ms.lines[i]);
            if (line.isEmpty() || line.startsWith("♪") || PAT_META_LINE.matcher(line).find()) {
                continue;
            }
            primaryIdx.add(i);
        }
        if (primaryIdx.isEmpty()) return null;

        String normCur = compactForSimilarity(curClause);
        String normWin = compactForSimilarity(combinedWindow);
        if (normCur.isEmpty()) return null;
        boolean hasContextWindow = normWin.length() > normCur.length() + 2;

        int bestPrimaryPos = -1;
        double bestScore = 0.0;
        double bestRank = 0.0;

        for (int p = 0; p < primaryIdx.size(); p++) {
            int idx = primaryIdx.get(p);
            String single = ms.lines[idx];
            double s1 = computeLyricSimilarity(normCur, single);
            double rawHere = s1;
            double rankHere = s1;

            if (p > 0) {
                String prevLine = ms.lines[primaryIdx.get(p - 1)];
                String twoLines = prevLine + single;
                // Case 1: curClause itself spans two consecutive LRC lines (ending at p)
                int prevCompactLen = compactForSimilarity(prevLine).length();
                if (s1 >= 0.25 && normCur.length() >= prevCompactLen + 2) {
                    double s2Cur = computeLyricSimilarity(normCur, twoLines);
                    if (s2Cur > rawHere) {
                        rawHere = s2Cur;
                        rankHere = Math.max(rankHere, s2Cur);
                    }
                }
                // Case 2: combinedWindow (prevClause + curClause) disambiguates repeated choruses
                if (hasContextWindow && rawHere >= 0.40) {
                    double s2Win = computeLyricSimilarity(normWin, twoLines);
                    if (s2Win > rawHere) {
                        rawHere = s2Win;
                    }
                    rankHere = Math.max(rankHere, rawHere + s2Win * 0.25);
                }
            }

            // Strict > (with 0.02 tie tolerance) keeps the FIRST occurrence on identical repeated choruses!
            if (rankHere > bestRank + 0.02) {
                bestRank = rankHere;
                bestScore = Math.min(1.0, rawHere);
                bestPrimaryPos = p;
            }
        }

        if (bestPrimaryPos < 0 || bestScore <= 0.15) {
            return null;
        }

        int matchedIdx = primaryIdx.get(bestPrimaryPos);
        long lineStartMs = (matchedIdx < ms.lineTimesMs.length) ? ms.lineTimesMs[matchedIdx] : 0L;

        // Estimate end-of-line offset since AlwaysOn fires finished=true right as user finishes singing matchedIdx
        long nextStartMs = -1L;
        if (bestPrimaryPos + 1 < primaryIdx.size()) {
            int nextIdx = primaryIdx.get(bestPrimaryPos + 1);
            if (nextIdx < ms.lineTimesMs.length) {
                nextStartMs = ms.lineTimesMs[nextIdx];
            }
        }
        long endOffsetMs;
        if (nextStartMs > lineStartMs) {
            long gap = nextStartMs - lineStartMs;
            endOffsetMs = Math.min(2500L, Math.max(800L, (gap * 7L) / 10L));
        } else {
            endOffsetMs = 1500L;
        }
        long anchorSongMs = lineStartMs + endOffsetMs;
        return new LineMatch(matchedIdx, lineStartMs, anchorSongMs, bestScore, ms.lines[matchedIdx]);
    }

    // ==================== Fuzzy Lyric Similarity Algorithm ====================

    private static final class BestSpanScore {
        final double score;
        final String matchedText;
        BestSpanScore(double score, String matchedText) {
            this.score = score;
            this.matchedText = matchedText;
        }
    }

    private static BestSpanScore scoreLinesAgainstQuery(List<String> lines, String curClause, String combinedWindow) {
        if (lines == null || lines.isEmpty()) return new BestSpanScore(0.0, "");
        String normCur = compactForSimilarity(curClause);
        String normWin = compactForSimilarity(combinedWindow);
        double best = 0.0;
        String bestText = "";

        for (int i = 0; i < lines.size(); i++) {
            String l1 = lines.get(i);
            double s1 = Math.max(
                    computeLyricSimilarity(normCur, l1),
                    normWin.isEmpty() ? 0.0 : computeLyricSimilarity(normWin, l1));
            if (s1 > best) {
                best = s1;
                bestText = l1;
            }
            if (i + 1 < lines.size()) {
                String l2 = l1 + lines.get(i + 1);
                double s2 = Math.max(
                        computeLyricSimilarity(normCur, l2),
                        normWin.isEmpty() ? 0.0 : computeLyricSimilarity(normWin, l2));
                if (s2 > best) {
                    best = s2;
                    bestText = l1 + " / " + lines.get(i + 1);
                }
            }
            if (i + 2 < lines.size() && normWin.length() >= 14) {
                String l3 = l1 + lines.get(i + 1) + lines.get(i + 2);
                double s3 = computeLyricSimilarity(normWin, l3);
                if (s3 > best) {
                    best = s3;
                    bestText = l1 + " / " + lines.get(i + 1);
                }
            }
        }
        return new BestSpanScore(best, bestText);
    }

    /**
     * Computes contiguous fuzzy lyric similarity in [0.0, 1.0].
     * Blends best sliding-window Levenshtein similarity (tolerates ASR homophone substitutions)
     * with consecutive bigram recall (rejects random scattered character collisions in daily speech).
     */
    public static double computeLyricSimilarity(String rawQuery, String rawCandidate) {
        String q = compactForSimilarity(rawQuery);
        String c = compactForSimilarity(rawCandidate);
        if (q.isEmpty() || c.isEmpty()) return 0.0;
        int qLen = q.length();
        int cLen = c.length();
        if (qLen < 4 || cLen < 3) return 0.0;

        // Exact containment fast path (when query is a full lyric line inside a 2-line span)
        if (c.contains(q)) {
            return 1.0;
        }
        if (q.contains(c) && cLen >= 6 && (double) cLen / (double) qLen >= 0.65) {
            return 0.90 * ((double) cLen / (double) qLen) + 0.08;
        }

        // Find best-matching substring window of candidate when candidate is longer than query
        double bestEditSim;
        if (cLen <= qLen + 3) {
            int d = levenshteinDistance(q, c);
            bestEditSim = 1.0 - ((double) d / (double) Math.max(qLen, cLen));
        } else {
            bestEditSim = 0.0;
            int winLen = Math.min(cLen, qLen);
            int maxStart = cLen - winLen;
            for (int st = 0; st <= maxStart; st++) {
                String sub = c.substring(st, st + winLen);
                int d = levenshteinDistance(q, sub);
                double sim = 1.0 - ((double) d / (double) qLen);
                if (sim > bestEditSim) {
                    bestEditSim = sim;
                    if (bestEditSim >= 0.99) break;
                }
            }
        }

        // Bigram recall: consecutive 2-char pairs in q that also appear in c
        double bigramRecall = computeBigramRecall(q, c);
        // Combined score: 65% sliding-window edit similarity + 35% bigram continuity
        double combined = bestEditSim * 0.65 + bigramRecall * 0.35;
        return Math.max(0.0, Math.min(1.0, combined));
    }

    private static double computeBigramRecall(String q, String c) {
        if (q.length() < 2 || c.length() < 2) return 0.0;
        int total = q.length() - 1;
        int hits = 0;
        for (int i = 0; i < total; i++) {
            String bg = q.substring(i, i + 2);
            if (c.indexOf(bg) >= 0) {
                hits++;
            }
        }
        return (double) hits / (double) total;
    }

    private static int levenshteinDistance(String a, String b) {
        int m = a.length();
        int n = b.length();
        if (m == 0) return n;
        if (n == 0) return m;
        int[] prev = new int[n + 1];
        int[] curr = new int[n + 1];
        for (int j = 0; j <= n; j++) prev[j] = j;
        for (int i = 1; i <= m; i++) {
            curr[0] = i;
            char ca = a.charAt(i - 1);
            for (int j = 1; j <= n; j++) {
                int cost = (ca == b.charAt(j - 1)) ? 0 : 1;
                int del = prev[j] + 1;
                int ins = curr[j - 1] + 1;
                int sub = prev[j - 1] + cost;
                curr[j] = Math.min(Math.min(del, ins), sub);
            }
            int[] tmp = prev;
            prev = curr;
            curr = tmp;
        }
        return prev[n];
    }

    private static LyricSearchHit pickBestHit(List<LyricSearchHit> hits) {
        if (hits == null || hits.isEmpty()) return null;
        LyricSearchHit best = null;
        double bestRank = -1.0;
        for (LyricSearchHit h : hits) {
            // Prefer original studio version over Live/Cover/DJ when lyric similarity is close
            double rank = h.score + (h.originalStudio ? 0.05 : -0.06);
            if (best == null || rank > bestRank) {
                best = h;
                bestRank = rank;
            }
        }
        return best;
    }

    // ==================== Text Normalization & Helpers ====================

    private static List<String> extractCleanContentLines(String rawContent) {
        List<String> out = new ArrayList<>();
        if (rawContent == null || rawContent.isEmpty()) return out;
        String unescaped = rawContent.replace("\\n", "\n").replace("\\r", "\n");
        unescaped = PAT_HTML_TAGS.matcher(unescaped).replaceAll("");
        // Strip any trailing incomplete HTML tag truncated by QQ snippet cutoff (e.g. "</em")
        unescaped = unescaped.replaceAll("<[^>]*$", "");
        String[] parts = unescaped.split("[\\r\\n]+");
        for (String p : parts) {
            String t = p.trim();
            if (t.isEmpty()) continue;
            if (PAT_META_LINE.matcher(t).find()) continue;
            if (t.contains("版权声明") || t.contains("版權聲明") || t.contains("未经著作权人")) continue;
            // Skip "歌名 - 歌手" title header line on line 0
            if (out.isEmpty() && t.contains(" - ")) continue;
            out.add(t);
        }
        return out;
    }

    private static boolean isPodcastOrNonMusic(String title, String album, String content) {
        String combined = safe(title) + " " + safe(album);
        if (PAT_PODCAST_NOISE.matcher(combined).find()) return true;
        String head = content != null && content.length() > 140 ? content.substring(0, 140) : safe(content);
        return PAT_PODCAST_NOISE.matcher(head).find();
    }

    private static boolean looksLikeForeignLyric(String text) {
        if (text == null || text.length() < 10) return false;
        int latin = 0;
        int kanaOrHangul = 0;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
                latin++;
            } else if ((ch >= 0x3040 && ch <= 0x30FF) || (ch >= 0xAC00 && ch <= 0xD7AF)) {
                kanaOrHangul++;
            }
        }
        return latin >= 12 || kanaOrHangul >= 5;
    }

    public static String cleanUtteranceText(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        s = PAT_WAKE_PREFIX.matcher(s).replaceFirst("");
        s = s.replaceAll("[\\r\\n\\t]+", " ");
        s = s.replaceAll("^[，。！？、,.!?~～“”\"'‘’（）()【】\\[\\]\\s]+", "")
                .replaceAll("[，。！？、,.!?~～“”\"'‘’（）()【】\\[\\]\\s]+$", "");
        return s.trim();
    }

    public static String compactForSimilarity(String s) {
        if (s == null || s.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char ch = Character.toLowerCase(s.charAt(i));
            if (isCjkOrKanaOrHangul(ch) || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) {
                sb.append(ch);
            }
        }
        return sb.toString();
    }

    private static boolean isCjkOrKanaOrHangul(char ch) {
        return (ch >= 0x4E00 && ch <= 0x9FFF)
                || (ch >= 0x3400 && ch <= 0x4DBF)
                || (ch >= 0x3040 && ch <= 0x30FF)
                || (ch >= 0xAC00 && ch <= 0xD7AF);
    }

    private static String trimSearchQuery(String raw, int maxChars) {
        String s = cleanUtteranceText(raw).replaceAll("[，。！？、,.!?]+", " ").replaceAll("\\s+", " ").trim();
        if (s.length() > maxChars) {
            return s.substring(0, maxChars).trim();
        }
        return s;
    }

    private static void recordCallLog(
            Context ctx,
            CustomAiConfig cfg,
            String curClause,
            String combinedWindow,
            IdentificationResult result
    ) {
        try {
            long logId = CustomAiCallLog.startCall(
                    ctx,
                    "🎤 日常哼歌识词 (" + result.via + ")",
                    cfg,
                    combinedWindow.equals(curClause) ? curClause : (curClause + " [窗:" + combinedWindow + "]"),
                    "always_on_sing_along",
                    false,
                    false);
            String summary = "命中《" + result.title + "》"
                    + (result.artist.isEmpty() ? "" : (" - " + result.artist))
                    + " | 相似度=" + formatScore(result.score)
                    + " | 锚定行#" + result.anchor.lineIndex + "「" + result.anchor.lineText + "」"
                    + " (" + (result.anchor.anchorSongMs / 1000L) + "s)";
            CustomAiCallLog.finishSuccess(ctx, logId, summary);
        } catch (Throwable ignored) {}
    }

    private static CustomAiConfig loadConfig(Context ctx) {
        CustomAiConfig ov = testConfigOverride;
        if (ov != null) return ov;
        Context target = ctx != null ? ctx : appContext;
        return target != null ? CustomAiConfig.load(target) : new CustomAiConfig();
    }

    private static String httpGet(String urlStr, Map<String, String> headers) {
        HttpURLConnection conn = null;
        try {
            URL u = new URL(urlStr);
            conn = (HttpURLConnection) u.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(HTTP_TIMEOUT_MS);
            conn.setReadTimeout(HTTP_TIMEOUT_MS);
            conn.setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36");
            if (headers != null) {
                for (Map.Entry<String, String> e : headers.entrySet()) {
                    conn.setRequestProperty(e.getKey(), e.getValue());
                }
            }
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return "";
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                char[] buf = new char[4096];
                int n;
                while ((n = br.read(buf)) != -1) {
                    sb.append(buf, 0, n);
                    if (sb.length() > 262144) break;
                }
            }
            return sb.toString();
        } catch (Throwable t) {
            return "";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String stripJsonpWrapper(String body) {
        if (body == null) return "";
        String t = body.trim();
        if (t.startsWith("{")) return t;
        int lp = t.indexOf('(');
        int rp = t.lastIndexOf(')');
        if (lp > 0 && rp > lp) {
            return t.substring(lp + 1, rp).trim();
        }
        return t;
    }

    private static String stripTrailingSlash(String s) {
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s;
    }

    private static String urlEncode(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8");
        } catch (Throwable ignored) {
            return s;
        }
    }

    private static String formatScore(double score) {
        return String.format(Locale.US, "%.0f%%", score * 100.0);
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
