package com.rayneo.customai;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * SharedPreferences-backed configuration for Custom LLM API integration.
 */
public final class CustomAiConfig {

    public static final String PREF_NAME = "rayneo_custom_ai_prefs";
    public static final String KEY_SYNC_LYRICS_TELEPROMPTER = "sync_lyrics_teleprompter";
    public static final String KEY_LYRICS_OUTPUT_TARGET = "lyrics_output_target";
    public static final String KEY_LYRICS_DISPLAY_MODE = "lyrics_display_mode";
    public static final String KEY_LYRICS_APP_SCOPE = "lyrics_app_scope";
    public static final String KEY_LYRICS_ALLOWED_PACKAGES = "lyrics_allowed_packages";
    public static final String KEY_ENABLE_SING_ALONG = "enable_sing_along_lyrics";
    public static final String KEY_SING_ALONG_ROLE_SCOPE = "sing_along_role_scope";
    private static final String KEY_SING_ALONG_ROLE_SCOPE_V2 = "sing_along_role_scope_v2";
    public static final String KEY_SING_ALONG_LLM_FALLBACK = "sing_along_llm_fallback";
    public static final String KEY_SING_ALONG_FAST_REALTIME = "sing_along_fast_realtime";
    public static final String KEY_CUSTOM_AMAP_API_KEY = "custom_amap_api_key";

    public static final String SING_ALONG_ROLE_HOST = "host";
    public static final String SING_ALONG_ROLE_ALL = "all";

    public static final String LYRICS_OUTPUT_RAPP = "rapp";
    public static final String LYRICS_OUTPUT_TELEPROMPTER = "teleprompter";

    public static final String LYRICS_MODE_ORIGINAL = "original";
    public static final String LYRICS_MODE_BILINGUAL = "bilingual";
    public static final String LYRICS_MODE_ROMAJI = "romaji";
    public static final String LYRICS_MODE_TRILINGUAL = "trilingual";

    public static final String LYRICS_APP_SCOPE_SELECTED = "selected";
    public static final String LYRICS_APP_SCOPE_ALL = "all";

    /**
     * Default pre-selected music apps (excludes video/short-video/podcast apps like Bilibili/Douyin/Ximalaya
     * unless manually checked by the user).
     */
    public static final String DEFAULT_LYRICS_ALLOWED_PACKAGES =
            "com.netease.cloudmusic,"
            + "com.tencent.qqmusic,"
            + "com.luna.music,"
            + "com.kugou.android,"
            + "cn.kuwo.player,"
            + "com.apple.android.music,"
            + "com.spotify.music,"
            + "com.google.android.apps.youtube.music,"
            + "cmccwm.mobilemusic,"
            + "cn.wenyu.bodian,"
            + "com.salt.music,"
            + "cn.toside.music.mobile,"
            + "io.github.echomusic,"
            + "fun.upup.musicfree,"
            + "com.miui.player,"
            + "com.huawei.music,"
            + "com.heytap.music,"
            + "com.android.bbkmusic";

    public static final String SUBTEXT_SCOPE_BOTH = "both";
    public static final String SUBTEXT_SCOPE_PROACTIVE = "proactive";
    public static final String SUBTEXT_SCOPE_CAPTION = "caption";

    public static final String SUBTEXT_SCENE_AUTO = "auto";
    public static final String SUBTEXT_SCENE_WORK = "work";
    public static final String SUBTEXT_SCENE_LOVE = "love";
    public static final String SUBTEXT_SCENE_SOCIAL = "social";

    public static final String SUBTEXT_STYLE_DISCO = "disco";
    public static final String SUBTEXT_STYLE_CLEAN = "clean";

    private static final String FLUTTER_PREF_NAME = "FlutterSharedPreferences";
    private static final String FLUTTER_ASK_AI_OVERRIDE_KEY = "flutter.dev_ask_ai_transport_mode_override";

    public static final String DEFAULT_SYSTEM_PROMPT =
            "你是雷鸟智能眼镜的语音与随身 AI 助手。请用自然、简洁、口语化的中文回答，适合语音播报与眼镜屏幕快速阅读，避免冗长的 Markdown 符号和表格。";

    public boolean enabled = true;
    public boolean interceptGlassesVoice = true;
    public boolean interceptPhoneAskAi = true;
    public boolean keepLocalHardwareControl = true;
    public boolean showFloatingButton = true;
    public boolean showCallToast = true;
    public boolean autoContinueAfterTts = false;
    public boolean passThroughOfficialSkills = true;
    public boolean syncLyricsToTeleprompter = false;
    public String lyricsOutputTarget = LYRICS_OUTPUT_RAPP;
    public String lyricsDisplayMode = LYRICS_MODE_BILINGUAL;
    public String lyricsAppScope = LYRICS_APP_SCOPE_SELECTED;
    public String lyricsAllowedPackages = DEFAULT_LYRICS_ALLOWED_PACKAGES;
    public boolean enableSingAlongLyrics = true;
    public String singAlongRoleScope = SING_ALONG_ROLE_ALL;
    public boolean singAlongUseLlmFallback = true;
    public boolean singAlongFastRealtime = true;
    public int skillRouteTimeoutMs = 3500;

    public boolean enableMcpAndSkills = true;
    public boolean enableBuiltinSkills = true;
    public String mcpServersJson = "[]";
    public String customSkillsJson = "[]";

    public boolean enableSubtextMode = true;
    public String subtextScope = SUBTEXT_SCOPE_BOTH;
    public int subtextOptionCount = 2;
    public String subtextScene = SUBTEXT_SCENE_AUTO;
    public String subtextStyle = SUBTEXT_STYLE_DISCO;
    public String subtextContextNote = "";
    public String subtextFastModel = "";

    public String apiProtocol = OpenAiApiClient.PROTO_CHAT_COMPLETIONS;
    public String baseUrl = "https://api.openai.com/v1";
    public String apiKey = "";
    public String model = "gpt-6-luna";
    public String systemPrompt = DEFAULT_SYSTEM_PROMPT;
    public double temperature = 0.7;
    public int maxTokens = 1024;
    public boolean streamEnabled = true;
    public String reasoningEffort = "";
    public int maxHistoryTurns = 6;
    public int timeoutSeconds = 45;
    public String customHeadersJson = "{}";
    public String customAmapApiKey = "";

    public static CustomAiConfig load(Context ctx) {
        CustomAiConfig c = new CustomAiConfig();
        if (ctx == null) return c;
        SharedPreferences sp = ctx.getApplicationContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        c.enabled = sp.getBoolean("enabled", true);
        c.interceptGlassesVoice = sp.getBoolean("interceptGlassesVoice", true);
        c.interceptPhoneAskAi = sp.getBoolean("interceptPhoneAskAi", true);
        c.keepLocalHardwareControl = sp.getBoolean("keepLocalHardwareControl", true);
        c.showFloatingButton = sp.getBoolean("showFloatingButton", true);
        c.showCallToast = sp.getBoolean("showCallToast", true);
        c.autoContinueAfterTts = sp.getBoolean("autoContinueAfterTts", false);
        c.passThroughOfficialSkills = sp.getBoolean("passThroughOfficialSkills", true);
        c.syncLyricsToTeleprompter = sp.getBoolean(KEY_SYNC_LYRICS_TELEPROMPTER, false);
        c.lyricsOutputTarget = normalizeLyricsOutputTarget(
                sp.getString(KEY_LYRICS_OUTPUT_TARGET, LYRICS_OUTPUT_RAPP));
        c.lyricsDisplayMode = normalizeLyricsMode(sp.getString(KEY_LYRICS_DISPLAY_MODE, LYRICS_MODE_BILINGUAL));
        c.lyricsAppScope = normalizeLyricsAppScope(sp.getString(KEY_LYRICS_APP_SCOPE, LYRICS_APP_SCOPE_SELECTED));
        c.lyricsAllowedPackages = sp.contains(KEY_LYRICS_ALLOWED_PACKAGES)
                ? normalizePackageCsv(sp.getString(KEY_LYRICS_ALLOWED_PACKAGES, ""))
                : DEFAULT_LYRICS_ALLOWED_PACKAGES;
        c.enableSingAlongLyrics = sp.getBoolean(KEY_ENABLE_SING_ALONG, true);
        // V2 default migration: RayNeo 全天智记 VPU frequently labels sung vocals as "guest", so default to ALL
        if (sp.contains(KEY_SING_ALONG_ROLE_SCOPE_V2)) {
            c.singAlongRoleScope = normalizeSingAlongRoleScope(
                    sp.getString(KEY_SING_ALONG_ROLE_SCOPE_V2, SING_ALONG_ROLE_ALL));
        } else {
            c.singAlongRoleScope = SING_ALONG_ROLE_ALL;
        }
        c.singAlongUseLlmFallback = sp.getBoolean(KEY_SING_ALONG_LLM_FALLBACK, true);
        c.singAlongFastRealtime = sp.getBoolean(KEY_SING_ALONG_FAST_REALTIME, true);
        c.enableMcpAndSkills = sp.getBoolean("enableMcpAndSkills", true);
        c.enableBuiltinSkills = sp.getBoolean("enableBuiltinSkills", true);
        c.mcpServersJson = sp.getString("mcpServersJson", "[]");
        c.customSkillsJson = sp.getString("customSkillsJson", "[]");
        c.enableSubtextMode = sp.getBoolean("enableSubtextMode", true);
        c.subtextScope = normalizeSubtextScope(sp.getString("subtextScope", SUBTEXT_SCOPE_BOTH));
        c.subtextOptionCount = normalizeSubtextOptionCount(sp.getInt("subtextOptionCount", 2));
        c.subtextScene = normalizeSubtextScene(sp.getString("subtextScene", SUBTEXT_SCENE_AUTO));
        c.subtextStyle = normalizeSubtextStyle(sp.getString("subtextStyle", SUBTEXT_STYLE_DISCO));
        c.subtextContextNote = sp.getString("subtextContextNote", "");
        c.subtextFastModel = sp.getString("subtextFastModel", "");
        int rawRouteMs = sp.getInt("skillRouteTimeoutMs", 3500);
        if (rawRouteMs == 2000 && !sp.contains("skillRouteTimeoutUpgradedV2")) {
            rawRouteMs = 3500;
            sp.edit().putInt("skillRouteTimeoutMs", 3500).putBoolean("skillRouteTimeoutUpgradedV2", true).apply();
        }
        c.skillRouteTimeoutMs = rawRouteMs;
        c.apiProtocol = sp.getString("apiProtocol", OpenAiApiClient.PROTO_CHAT_COMPLETIONS);
        c.baseUrl = sp.getString("baseUrl", "https://api.openai.com/v1");
        c.apiKey = sp.getString("apiKey", "");
        c.model = sp.getString("model", "gpt-6-luna");
        c.systemPrompt = sp.getString("systemPrompt", DEFAULT_SYSTEM_PROMPT);
        c.temperature = Double.longBitsToDouble(
                sp.getLong("temperatureBits", Double.doubleToLongBits(0.7)));
        c.maxTokens = sp.getInt("maxTokens", 1024);
        c.streamEnabled = sp.getBoolean("streamEnabled", true);
        c.reasoningEffort = sp.getString("reasoningEffort", "");
        c.maxHistoryTurns = sp.getInt("maxHistoryTurns", 6);
        c.timeoutSeconds = sp.getInt("timeoutSeconds", 45);
        c.customHeadersJson = sp.getString("customHeadersJson", "{}");
        c.customAmapApiKey = normalizeAmapKey(sp.getString(KEY_CUSTOM_AMAP_API_KEY, ""));
        return c;
    }

    public void save(Context ctx) {
        if (ctx == null) return;
        Context app = ctx.getApplicationContext();
        SharedPreferences sp = app.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        sp.edit()
                .putBoolean("enabled", enabled)
                .putBoolean("interceptGlassesVoice", interceptGlassesVoice)
                .putBoolean("interceptPhoneAskAi", interceptPhoneAskAi)
                .putBoolean("keepLocalHardwareControl", keepLocalHardwareControl)
                .putBoolean("showFloatingButton", showFloatingButton)
                .putBoolean("showCallToast", showCallToast)
                .putBoolean("autoContinueAfterTts", autoContinueAfterTts)
                .putBoolean("passThroughOfficialSkills", passThroughOfficialSkills)
                .putBoolean(KEY_SYNC_LYRICS_TELEPROMPTER, syncLyricsToTeleprompter)
                .putString(KEY_LYRICS_OUTPUT_TARGET, normalizeLyricsOutputTarget(lyricsOutputTarget))
                .putString(KEY_LYRICS_DISPLAY_MODE, normalizeLyricsMode(lyricsDisplayMode))
                .putString(KEY_LYRICS_APP_SCOPE, normalizeLyricsAppScope(lyricsAppScope))
                .putString(KEY_LYRICS_ALLOWED_PACKAGES, normalizePackageCsv(lyricsAllowedPackages))
                .putBoolean(KEY_ENABLE_SING_ALONG, enableSingAlongLyrics)
                .putString(KEY_SING_ALONG_ROLE_SCOPE, normalizeSingAlongRoleScope(singAlongRoleScope))
                .putString(KEY_SING_ALONG_ROLE_SCOPE_V2, normalizeSingAlongRoleScope(singAlongRoleScope))
                .putBoolean(KEY_SING_ALONG_LLM_FALLBACK, singAlongUseLlmFallback)
                .putBoolean(KEY_SING_ALONG_FAST_REALTIME, singAlongFastRealtime)
                .putBoolean("enableMcpAndSkills", enableMcpAndSkills)
                .putBoolean("enableBuiltinSkills", enableBuiltinSkills)
                .putString("mcpServersJson", safe(mcpServersJson, "[]"))
                .putString("customSkillsJson", safe(customSkillsJson, "[]"))
                .putBoolean("enableSubtextMode", enableSubtextMode)
                .putString("subtextScope", normalizeSubtextScope(subtextScope))
                .putInt("subtextOptionCount", normalizeSubtextOptionCount(subtextOptionCount))
                .putString("subtextScene", normalizeSubtextScene(subtextScene))
                .putString("subtextStyle", normalizeSubtextStyle(subtextStyle))
                .putString("subtextContextNote", subtextContextNote == null ? "" : subtextContextNote.trim())
                .putString("subtextFastModel", subtextFastModel == null ? "" : subtextFastModel.trim())
                .putInt("skillRouteTimeoutMs", Math.max(500, Math.min(10000, skillRouteTimeoutMs)))
                .putBoolean("skillRouteTimeoutUpgradedV2", true)
                .putString("apiProtocol", safe(apiProtocol, OpenAiApiClient.PROTO_CHAT_COMPLETIONS))
                .putString("baseUrl", safe(baseUrl, "https://api.openai.com/v1"))
                .putString("apiKey", apiKey == null ? "" : apiKey.trim())
                .putString("model", safe(model, "gpt-6-luna"))
                .putString("systemPrompt", systemPrompt == null ? "" : systemPrompt)
                .putLong("temperatureBits", Double.doubleToLongBits(temperature))
                .putInt("maxTokens", maxTokens)
                .putBoolean("streamEnabled", streamEnabled)
                .putString("reasoningEffort", reasoningEffort == null ? "" : reasoningEffort.trim())
                .putInt("maxHistoryTurns", maxHistoryTurns)
                .putInt("timeoutSeconds", timeoutSeconds)
                .putString("customHeadersJson", safe(customHeadersJson, "{}"))
                .putString(KEY_CUSTOM_AMAP_API_KEY, normalizeAmapKey(customAmapApiKey))
                .apply();
        syncFlutterAskAiOverride(app);
    }

    public void syncFlutterAskAiOverride(Context ctx) {
        if (ctx == null) return;
        try {
            SharedPreferences flutterPrefs = ctx.getApplicationContext()
                    .getSharedPreferences(FLUTTER_PREF_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor ed = flutterPrefs.edit();
            if (enabled && interceptPhoneAskAi) {
                ed.putString(FLUTTER_ASK_AI_OVERRIDE_KEY, "airuntime");
            } else {
                String cur = flutterPrefs.getString(FLUTTER_ASK_AI_OVERRIDE_KEY, null);
                if ("airuntime".equals(cur)) {
                    ed.remove(FLUTTER_ASK_AI_OVERRIDE_KEY);
                }
            }
            ed.apply();
        } catch (Throwable ignored) {}
    }

    public boolean hasApiKey() {
        return apiKey != null && !apiKey.trim().isEmpty();
    }

    public OpenAiApiClient.EndpointConfig toEndpointConfig() {
        OpenAiApiClient.EndpointConfig ec = new OpenAiApiClient.EndpointConfig();
        ec.protocol = apiProtocol;
        ec.baseUrl = baseUrl;
        ec.apiKey = apiKey;
        ec.model = model;
        ec.systemPrompt = systemPrompt;
        ec.temperature = temperature;
        ec.maxTokens = maxTokens;
        ec.streamEnabled = streamEnabled;
        ec.reasoningEffort = reasoningEffort;
        ec.timeoutSeconds = timeoutSeconds;
        ec.customHeadersJson = customHeadersJson;
        return ec;
    }

    public boolean isSubtextEnabledForProactive() {
        if (!enabled || !enableSubtextMode || !hasApiKey()) return false;
        String sc = normalizeSubtextScope(subtextScope);
        return SUBTEXT_SCOPE_BOTH.equals(sc) || SUBTEXT_SCOPE_PROACTIVE.equals(sc);
    }

    public boolean isSubtextEnabledForCaption() {
        if (!enabled || !enableSubtextMode || !hasApiKey()) return false;
        String sc = normalizeSubtextScope(subtextScope);
        return SUBTEXT_SCOPE_BOTH.equals(sc) || SUBTEXT_SCOPE_CAPTION.equals(sc);
    }

    public OpenAiApiClient.EndpointConfig toSubtextEndpointConfig(String subtextSystemPrompt) {
        OpenAiApiClient.EndpointConfig ec = toEndpointConfig();
        String fast = subtextFastModel == null ? "" : subtextFastModel.trim();
        if (!fast.isEmpty()) {
            ec.model = fast;
            ec.reasoningEffort = "";
        } else if (OpenAiApiClient.isResponsesProtocol(ec.protocol)
                && reasoningEffort != null && !reasoningEffort.trim().isEmpty()) {
            // On /v1/responses reasoning models, downgrade medium/high -> low for minimal latency without HTTP 400
            ec.reasoningEffort = "low";
        } else {
            ec.reasoningEffort = "";
        }
        ec.systemPrompt = subtextSystemPrompt;
        ec.temperature = -1.0; // Omit temperature so reasoning/Gemini-4/GPT-5+ models never reject with HTTP 400
        ec.maxTokens = Math.max(512, maxTokens);
        ec.streamEnabled = true;
        ec.timeoutSeconds = Math.min(20, Math.max(8, timeoutSeconds));
        ec.toolExecutor = null;
        return ec;
    }

    public String toJsonString() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("enabled", enabled);
        m.put("interceptGlassesVoice", interceptGlassesVoice);
        m.put("interceptPhoneAskAi", interceptPhoneAskAi);
        m.put("keepLocalHardwareControl", keepLocalHardwareControl);
        m.put("showFloatingButton", showFloatingButton);
        m.put("showCallToast", showCallToast);
        m.put("autoContinueAfterTts", autoContinueAfterTts);
        m.put("passThroughOfficialSkills", passThroughOfficialSkills);
        m.put(KEY_SYNC_LYRICS_TELEPROMPTER, syncLyricsToTeleprompter);
        m.put(KEY_LYRICS_OUTPUT_TARGET, normalizeLyricsOutputTarget(lyricsOutputTarget));
        m.put(KEY_LYRICS_DISPLAY_MODE, normalizeLyricsMode(lyricsDisplayMode));
        m.put(KEY_LYRICS_APP_SCOPE, normalizeLyricsAppScope(lyricsAppScope));
        m.put(KEY_LYRICS_ALLOWED_PACKAGES, normalizePackageCsv(lyricsAllowedPackages));
        m.put(KEY_ENABLE_SING_ALONG, enableSingAlongLyrics);
        m.put(KEY_SING_ALONG_ROLE_SCOPE, normalizeSingAlongRoleScope(singAlongRoleScope));
        m.put(KEY_SING_ALONG_LLM_FALLBACK, singAlongUseLlmFallback);
        m.put(KEY_SING_ALONG_FAST_REALTIME, singAlongFastRealtime);
        m.put("enableMcpAndSkills", enableMcpAndSkills);
        m.put("enableBuiltinSkills", enableBuiltinSkills);
        m.put("mcpServersJson", safe(mcpServersJson, "[]"));
        m.put("customSkillsJson", safe(customSkillsJson, "[]"));
        m.put("enableSubtextMode", enableSubtextMode);
        m.put("subtextScope", normalizeSubtextScope(subtextScope));
        m.put("subtextOptionCount", normalizeSubtextOptionCount(subtextOptionCount));
        m.put("subtextScene", normalizeSubtextScene(subtextScene));
        m.put("subtextStyle", normalizeSubtextStyle(subtextStyle));
        m.put("subtextContextNote", subtextContextNote == null ? "" : subtextContextNote);
        m.put("subtextFastModel", subtextFastModel == null ? "" : subtextFastModel);
        m.put("skillRouteTimeoutMs", skillRouteTimeoutMs);
        m.put("apiProtocol", apiProtocol);
        m.put("baseUrl", baseUrl);
        m.put("apiKey", apiKey);
        m.put("model", model);
        m.put("systemPrompt", systemPrompt);
        m.put("temperature", temperature);
        m.put("maxTokens", maxTokens);
        m.put("streamEnabled", streamEnabled);
        m.put("reasoningEffort", reasoningEffort);
        m.put("maxHistoryTurns", maxHistoryTurns);
        m.put("timeoutSeconds", timeoutSeconds);
        m.put("customHeadersJson", customHeadersJson);
        m.put(KEY_CUSTOM_AMAP_API_KEY, normalizeAmapKey(customAmapApiKey));
        return JsonMini.stringify(m);
    }

    public static CustomAiConfig fromJsonString(String json) {
        Map<String, Object> m = JsonMini.parseObject(json);
        CustomAiConfig c = new CustomAiConfig();
        c.enabled = readBool(m, "enabled", c.enabled);
        c.interceptGlassesVoice = readBool(m, "interceptGlassesVoice", c.interceptGlassesVoice);
        c.interceptPhoneAskAi = readBool(m, "interceptPhoneAskAi", c.interceptPhoneAskAi);
        c.keepLocalHardwareControl = readBool(m, "keepLocalHardwareControl", c.keepLocalHardwareControl);
        c.showFloatingButton = readBool(m, "showFloatingButton", c.showFloatingButton);
        c.showCallToast = readBool(m, "showCallToast", c.showCallToast);
        c.autoContinueAfterTts = readBool(m, "autoContinueAfterTts", c.autoContinueAfterTts);
        c.passThroughOfficialSkills = readBool(m, "passThroughOfficialSkills", c.passThroughOfficialSkills);
        c.syncLyricsToTeleprompter = readBool(m, KEY_SYNC_LYRICS_TELEPROMPTER,
                readBool(m, "syncLyricsToTeleprompter", c.syncLyricsToTeleprompter));
        c.lyricsOutputTarget = normalizeLyricsOutputTarget(readStr(m, KEY_LYRICS_OUTPUT_TARGET,
                readStr(m, "lyricsOutputTarget", c.lyricsOutputTarget)));
        c.lyricsDisplayMode = normalizeLyricsMode(readStr(m, KEY_LYRICS_DISPLAY_MODE,
                readStr(m, "lyricsDisplayMode", c.lyricsDisplayMode)));
        c.lyricsAppScope = normalizeLyricsAppScope(readStr(m, KEY_LYRICS_APP_SCOPE,
                readStr(m, "lyricsAppScope", c.lyricsAppScope)));
        if (m.containsKey(KEY_LYRICS_ALLOWED_PACKAGES) || m.containsKey("lyricsAllowedPackages")) {
            String rawPkgs = m.containsKey(KEY_LYRICS_ALLOWED_PACKAGES)
                    ? readStr(m, KEY_LYRICS_ALLOWED_PACKAGES, "")
                    : readStr(m, "lyricsAllowedPackages", "");
            c.lyricsAllowedPackages = normalizePackageCsv(rawPkgs);
        }
        c.enableSingAlongLyrics = readBool(m, KEY_ENABLE_SING_ALONG,
                readBool(m, "enableSingAlongLyrics", c.enableSingAlongLyrics));
        c.singAlongRoleScope = normalizeSingAlongRoleScope(readStr(m, KEY_SING_ALONG_ROLE_SCOPE,
                readStr(m, "singAlongRoleScope", c.singAlongRoleScope)));
        c.singAlongUseLlmFallback = readBool(m, KEY_SING_ALONG_LLM_FALLBACK,
                readBool(m, "singAlongUseLlmFallback", c.singAlongUseLlmFallback));
        c.singAlongFastRealtime = readBool(m, KEY_SING_ALONG_FAST_REALTIME,
                readBool(m, "singAlongFastRealtime", c.singAlongFastRealtime));
        c.enableMcpAndSkills = readBool(m, "enableMcpAndSkills", c.enableMcpAndSkills);
        c.enableBuiltinSkills = readBool(m, "enableBuiltinSkills", c.enableBuiltinSkills);
        c.mcpServersJson = readStr(m, "mcpServersJson", c.mcpServersJson);
        c.customSkillsJson = readStr(m, "customSkillsJson", c.customSkillsJson);
        c.enableSubtextMode = readBool(m, "enableSubtextMode", c.enableSubtextMode);
        c.subtextScope = normalizeSubtextScope(readStr(m, "subtextScope", c.subtextScope));
        c.subtextOptionCount = normalizeSubtextOptionCount(readInt(m, "subtextOptionCount", c.subtextOptionCount));
        c.subtextScene = normalizeSubtextScene(readStr(m, "subtextScene", c.subtextScene));
        c.subtextStyle = normalizeSubtextStyle(readStr(m, "subtextStyle", c.subtextStyle));
        c.subtextContextNote = readStr(m, "subtextContextNote", c.subtextContextNote);
        c.subtextFastModel = readStr(m, "subtextFastModel", c.subtextFastModel);
        c.skillRouteTimeoutMs = readInt(m, "skillRouteTimeoutMs", c.skillRouteTimeoutMs);
        c.apiProtocol = readStr(m, "apiProtocol", c.apiProtocol);
        c.baseUrl = readStr(m, "baseUrl", c.baseUrl);
        c.apiKey = readStr(m, "apiKey", c.apiKey);
        c.model = readStr(m, "model", c.model);
        c.systemPrompt = readStr(m, "systemPrompt", c.systemPrompt);
        c.temperature = readDouble(m, "temperature", c.temperature);
        c.maxTokens = readInt(m, "maxTokens", c.maxTokens);
        c.streamEnabled = readBool(m, "streamEnabled", c.streamEnabled);
        c.reasoningEffort = readStr(m, "reasoningEffort", c.reasoningEffort);
        c.maxHistoryTurns = readInt(m, "maxHistoryTurns", c.maxHistoryTurns);
        c.timeoutSeconds = readInt(m, "timeoutSeconds", c.timeoutSeconds);
        c.customHeadersJson = readStr(m, "customHeadersJson", c.customHeadersJson);
        c.customAmapApiKey = normalizeAmapKey(readStr(m, KEY_CUSTOM_AMAP_API_KEY,
                readStr(m, "customAmapApiKey", c.customAmapApiKey)));
        return c;
    }

    public Set<String> getAllowedLyricsPackageSet() {
        if (LYRICS_APP_SCOPE_ALL.equals(normalizeLyricsAppScope(lyricsAppScope))) {
            return null;
        }
        return parsePackageCsvToSet(lyricsAllowedPackages);
    }

    public boolean isPackageAllowedForLyrics(String packageName) {
        if (LYRICS_APP_SCOPE_ALL.equals(normalizeLyricsAppScope(lyricsAppScope))) {
            return true;
        }
        if (packageName == null) return false;
        String norm = packageName.trim().toLowerCase(Locale.ROOT);
        if (norm.isEmpty()) return false;
        return parsePackageCsvToSet(lyricsAllowedPackages).contains(norm);
    }

    public static String normalizeLyricsAppScope(String raw) {
        if (raw == null) return LYRICS_APP_SCOPE_SELECTED;
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if (LYRICS_APP_SCOPE_ALL.equals(s)) return LYRICS_APP_SCOPE_ALL;
        return LYRICS_APP_SCOPE_SELECTED;
    }

    public static String normalizeSingAlongRoleScope(String raw) {
        if (raw == null) return SING_ALONG_ROLE_ALL;
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if (SING_ALONG_ROLE_HOST.equals(s)) return SING_ALONG_ROLE_HOST;
        return SING_ALONG_ROLE_ALL;
    }

    public OpenAiApiClient.EndpointConfig toSingAlongFastEndpointConfig(String sysPrompt) {
        OpenAiApiClient.EndpointConfig ec = toSubtextEndpointConfig(sysPrompt);
        boolean useResp = OpenAiApiClient.isResponsesProtocol(ec.protocol);
        // Responses API / reasoning models need headroom for hidden reasoning tokens and SSE stream compatibility
        ec.maxTokens = useResp ? Math.max(512, maxTokens) : 128;
        ec.streamEnabled = useResp;
        ec.timeoutSeconds = 10;
        return ec;
    }

    public static Set<String> parsePackageCsvToSet(String raw) {
        LinkedHashSet<String> set = new LinkedHashSet<>();
        if (raw == null || raw.trim().isEmpty()) {
            return set;
        }
        String[] parts = raw.split("[,;\\s\\n\\r]+");
        for (String p : parts) {
            if (p == null) continue;
            String clean = p.trim().toLowerCase(Locale.ROOT);
            if (!clean.isEmpty() && clean.contains(".")) {
                set.add(clean);
            }
        }
        return set;
    }

    public static String normalizePackageCsv(String raw) {
        Set<String> set = parsePackageCsvToSet(raw);
        if (set.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        for (String p : set) {
            if (sb.length() > 0) sb.append(',');
            sb.append(p);
        }
        return sb.toString();
    }

    public boolean isLyricsOutputRapp() {
        return LYRICS_OUTPUT_RAPP.equals(normalizeLyricsOutputTarget(lyricsOutputTarget));
    }

    public static String normalizeLyricsOutputTarget(String raw) {
        if (raw == null) return LYRICS_OUTPUT_RAPP;
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if (LYRICS_OUTPUT_TELEPROMPTER.equals(s)) return LYRICS_OUTPUT_TELEPROMPTER;
        return LYRICS_OUTPUT_RAPP;
    }

    public static String normalizeLyricsMode(String raw) {
        if (raw == null) return LYRICS_MODE_BILINGUAL;
        String s = raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (LYRICS_MODE_ORIGINAL.equals(s)) return LYRICS_MODE_ORIGINAL;
        if (LYRICS_MODE_BILINGUAL.equals(s)) return LYRICS_MODE_BILINGUAL;
        if (LYRICS_MODE_ROMAJI.equals(s)) return LYRICS_MODE_ROMAJI;
        if (LYRICS_MODE_TRILINGUAL.equals(s)) return LYRICS_MODE_TRILINGUAL;
        return LYRICS_MODE_BILINGUAL;
    }

    public static String normalizeSubtextScope(String raw) {
        if (raw == null) return SUBTEXT_SCOPE_BOTH;
        String s = raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (SUBTEXT_SCOPE_PROACTIVE.equals(s)) return SUBTEXT_SCOPE_PROACTIVE;
        if (SUBTEXT_SCOPE_CAPTION.equals(s)) return SUBTEXT_SCOPE_CAPTION;
        return SUBTEXT_SCOPE_BOTH;
    }

    public static int normalizeSubtextOptionCount(int count) {
        return count == 3 ? 3 : 2;
    }

    public static String normalizeSubtextScene(String raw) {
        if (raw == null) return SUBTEXT_SCENE_AUTO;
        String s = raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (SUBTEXT_SCENE_WORK.equals(s)) return SUBTEXT_SCENE_WORK;
        if (SUBTEXT_SCENE_LOVE.equals(s)) return SUBTEXT_SCENE_LOVE;
        if (SUBTEXT_SCENE_SOCIAL.equals(s)) return SUBTEXT_SCENE_SOCIAL;
        return SUBTEXT_SCENE_AUTO;
    }

    public static String normalizeSubtextStyle(String raw) {
        if (raw == null) return SUBTEXT_STYLE_DISCO;
        String s = raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (SUBTEXT_STYLE_CLEAN.equals(s)) return SUBTEXT_STYLE_CLEAN;
        return SUBTEXT_STYLE_DISCO;
    }

    public static String normalizeAmapKey(String raw) {
        if (raw == null) return "";
        return raw.replaceAll("\\s+", "").trim();
    }

    public static boolean isLikelyValidAmapKey(String raw) {
        String clean = normalizeAmapKey(raw);
        if (clean.length() != 32) return false;
        for (int i = 0; i < clean.length(); i++) {
            char ch = clean.charAt(i);
            boolean hex = (ch >= '0' && ch <= '9')
                    || (ch >= 'a' && ch <= 'f')
                    || (ch >= 'A' && ch <= 'F');
            if (!hex) return false;
        }
        return true;
    }

    @SuppressWarnings("deprecation")
    public static String getCurrentSigningSha1(Context ctx) {
        if (ctx == null) return "";
        try {
            PackageManager pm = ctx.getPackageManager();
            String pkg = ctx.getPackageName();
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= 28) {
                PackageInfo pi = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
                if (pi != null && pi.signingInfo != null) {
                    sigs = pi.signingInfo.hasMultipleSigners()
                            ? pi.signingInfo.getApkContentsSigners()
                            : pi.signingInfo.getSigningCertificateHistory();
                }
            }
            if (sigs == null || sigs.length == 0) {
                PackageInfo pi = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES);
                if (pi != null) {
                    sigs = pi.signatures;
                }
            }
            if (sigs == null || sigs.length == 0 || sigs[0] == null) return "";
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(sigs[0].toByteArray());
            StringBuilder sb = new StringBuilder(digest.length * 3);
            for (int i = 0; i < digest.length; i++) {
                if (i > 0) sb.append(':');
                sb.append(String.format(Locale.US, "%02X", digest[i] & 0xFF));
            }
            return sb.toString();
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static boolean readBool(Map<String, Object> m, String k, boolean def) {
        Object v = m.get(k);
        return (v instanceof Boolean) ? (Boolean) v : def;
    }

    private static String readStr(Map<String, Object> m, String k, String def) {
        Object v = m.get(k);
        return (v instanceof String) ? (String) v : def;
    }

    private static double readDouble(Map<String, Object> m, String k, double def) {
        Object v = m.get(k);
        return (v instanceof Number) ? ((Number) v).doubleValue() : def;
    }

    private static int readInt(Map<String, Object> m, String k, int def) {
        Object v = m.get(k);
        return (v instanceof Number) ? ((Number) v).intValue() : def;
    }

    private static String safe(String s, String def) {
        if (s == null) return def;
        String t = s.trim();
        return t.isEmpty() ? def : t;
    }
}
