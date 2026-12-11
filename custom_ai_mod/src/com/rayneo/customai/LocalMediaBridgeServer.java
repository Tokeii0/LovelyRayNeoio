package com.rayneo.customai;

import android.app.Application;
import android.content.Context;
import android.util.Log;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

/**
 * Ultra-lightweight loopback-only (127.0.0.1:28765) HTTP/1.1 JSON bridge for
 * LovelyLyrics RayNeo Park RApp.
 *
 * Exposes real-time Android MediaSession track metadata, millisecond interpolated
 * playback position, and reverse transport control (play/pause/toggle/next/prev)
 * directly to the local RApp sandbox without ever binding to LAN/Wi-Fi interfaces.
 */
public final class LocalMediaBridgeServer {

    private static final String TAG = "RayNeoMediaBridge";
    public static final String BIND_HOST = "127.0.0.1";
    public static final int PORT = 28765;
    private static final int SOCKET_TIMEOUT_MS = 3500;
    private static final int MAX_REQUEST_BYTES = 16 * 1024;
    private static final long HINT_MAX_AGE_MS = 15 * 60 * 1000L;

    private static volatile Application appContext;
    private static volatile ServerSocket serverSocket;
    private static volatile boolean running = false;
    private static volatile ExecutorService workerPool;
    private static volatile String lastError = "";

    public static final class HttpResponse {
        public final int statusCode;
        public final String statusText;
        public final String jsonBody;

        public HttpResponse(int statusCode, String statusText, String jsonBody) {
            this.statusCode = statusCode;
            this.statusText = statusText;
            this.jsonBody = jsonBody;
        }
    }

    public interface BridgeDataProvider {
        String getOutputTarget();
        boolean isBridgeEnabled();
        boolean hasNotificationAccess();
        SystemMediaBridge.TrackInfo queryCurrentTrack();
        SystemMediaBridge.SongHint querySongHint();
        boolean dispatchControl(String action);
    }

    private LocalMediaBridgeServer() {}

    public static synchronized void init(Application app) {
        if (app == null) return;
        appContext = app;
        if (running && serverSocket != null && !serverSocket.isClosed()) {
            return;
        }
        startServerLoop();
    }

    public static boolean isRunning() {
        return running && serverSocket != null && !serverSocket.isClosed();
    }

    public static int getPort() {
        return PORT;
    }

    public static String getStatusSummary(Context ctx) {
        boolean notif = SystemMediaBridge.isNotificationListenerEnabled(ctx);
        if (isRunning()) {
            return "🟢 本机桥接 127.0.0.1:" + PORT + " 运行中 · "
                    + (notif ? "通知使用权正常" : "⚠️ 未开启通知使用权（无法读播放器）");
        }
        if (lastError != null && !lastError.isEmpty()) {
            return "🟠 本机桥接未就绪：" + lastError;
        }
        return "🟠 本机桥接启动中…";
    }

    private static void startServerLoop() {
        if (workerPool == null) {
            workerPool = Executors.newFixedThreadPool(4, new ThreadFactory() {
                private int idx = 0;

                @Override
                public Thread newThread(Runnable r) {
                    Thread t = new Thread(r, "LovelyMediaBridge-" + (++idx));
                    t.setDaemon(true);
                    return t;
                }
            });
        }

        Thread acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    InetAddress loopback = InetAddress.getByName(BIND_HOST);
                    ServerSocket ss = new ServerSocket(PORT, 16, loopback);
                    ss.setReuseAddress(true);
                    serverSocket = ss;
                    running = true;
                    lastError = "";
                    Log.i(TAG, "LocalMediaBridgeServer listening on " + BIND_HOST + ":" + PORT);

                    while (running && !ss.isClosed()) {
                        try {
                            final Socket client = ss.accept();
                            ExecutorService pool = workerPool;
                            if (pool != null) {
                                pool.execute(new Runnable() {
                                    @Override
                                    public void run() {
                                        handleClientSocket(client);
                                    }
                                });
                            } else {
                                handleClientSocket(client);
                            }
                        } catch (IOException acceptErr) {
                            if (running) {
                                Log.w(TAG, "Accept error: " + acceptErr.getMessage());
                            }
                        }
                    }
                } catch (Throwable t) {
                    running = false;
                    lastError = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
                    Log.w(TAG, "Failed to bind " + BIND_HOST + ":" + PORT + ": " + lastError, t);
                }
            }
        }, "LovelyMediaBridgeAccept");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    private static void handleClientSocket(Socket socket) {
        try {
            socket.setSoTimeout(SOCKET_TIMEOUT_MS);
            socket.setTcpNoDelay(true);
            InputStream rawIn = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();

            String requestLine = readAsciiLine(rawIn);
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }
            String[] parts = requestLine.split(" ");
            String method = parts.length > 0 ? parts[0].trim().toUpperCase(Locale.ROOT) : "GET";
            String rawTarget = parts.length > 1 ? parts[1].trim() : "/";

            int contentLength = 0;
            String headerLine;
            int headerCount = 0;
            while ((headerLine = readAsciiLine(rawIn)) != null && !headerLine.isEmpty() && headerCount < 48) {
                headerCount++;
                int colon = headerLine.indexOf(':');
                if (colon > 0) {
                    String name = headerLine.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                    String val = headerLine.substring(colon + 1).trim();
                    if ("content-length".equals(name)) {
                        try {
                            contentLength = Math.max(0, Math.min(MAX_REQUEST_BYTES, Integer.parseInt(val)));
                        } catch (NumberFormatException ignored) {}
                    }
                }
            }

            String body = "";
            if (contentLength > 0) {
                byte[] buf = new byte[contentLength];
                int read = 0;
                while (read < contentLength) {
                    int n = rawIn.read(buf, read, contentLength - read);
                    if (n < 0) break;
                    read += n;
                }
                body = new String(buf, 0, read, StandardCharsets.UTF_8);
            }

            HttpResponse resp = routeRequest(method, rawTarget, body, createLiveProvider());
            writeHttpResponse(out, resp);
        } catch (Throwable ignored) {
            // Keep loopback server completely silent on transient client disconnects
        } finally {
            try {
                socket.close();
            } catch (Throwable ignored) {}
        }
    }

    private static String readAsciiLine(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream(128);
        int b;
        int total = 0;
        while ((b = in.read()) != -1) {
            if (b == '\n') break;
            if (b != '\r') {
                bos.write(b);
                if (++total > 4096) break;
            }
        }
        if (b == -1 && bos.size() == 0) return null;
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void writeHttpResponse(OutputStream out, HttpResponse resp) throws IOException {
        byte[] bodyBytes = (resp.jsonBody != null ? resp.jsonBody : "{}").getBytes(StandardCharsets.UTF_8);
        StringBuilder hdr = new StringBuilder(256);
        hdr.append("HTTP/1.1 ").append(resp.statusCode).append(' ').append(resp.statusText).append("\r\n");
        hdr.append("Content-Type: application/json; charset=utf-8\r\n");
        hdr.append("Content-Length: ").append(bodyBytes.length).append("\r\n");
        hdr.append("Cache-Control: no-store\r\n");
        hdr.append("Connection: close\r\n");
        hdr.append("\r\n");
        out.write(hdr.toString().getBytes(StandardCharsets.US_ASCII));
        out.write(bodyBytes);
        out.flush();
    }

    private static BridgeDataProvider createLiveProvider() {
        final Application app = appContext;
        return new BridgeDataProvider() {
            @Override
            public String getOutputTarget() {
                if (app == null) return CustomAiConfig.LYRICS_OUTPUT_RAPP;
                return CustomAiConfig.normalizeLyricsOutputTarget(CustomAiConfig.load(app).lyricsOutputTarget);
            }

            @Override
            public boolean isBridgeEnabled() {
                if (app == null) return false;
                return CustomAiConfig.load(app).isLyricsOutputRapp();
            }

            @Override
            public boolean hasNotificationAccess() {
                return app != null && SystemMediaBridge.isNotificationListenerEnabled(app);
            }

            @Override
            public SystemMediaBridge.TrackInfo queryCurrentTrack() {
                if (app == null) return null;
                CustomAiConfig cfg = CustomAiConfig.load(app);
                Set<String> allowed = cfg.getAllowedLyricsPackageSet();
                return SystemMediaBridge.getCurrentTrackFiltered(app, allowed);
            }

            @Override
            public SystemMediaBridge.SongHint querySongHint() {
                return SystemMediaBridge.getLastResolvedSongHint();
            }

            @Override
            public boolean dispatchControl(String action) {
                if (app == null) return false;
                String act = action == null ? "" : action.trim().toLowerCase(Locale.ROOT);
                int code;
                if ("pause".equals(act)) {
                    code = SystemMediaBridge.ACTION_PAUSE;
                } else if ("play".equals(act) || "resume".equals(act)) {
                    code = SystemMediaBridge.ACTION_PLAY;
                } else if ("next".equals(act)) {
                    code = SystemMediaBridge.ACTION_NEXT;
                } else if ("prev".equals(act) || "previous".equals(act)) {
                    code = SystemMediaBridge.ACTION_PREVIOUS;
                } else if ("toggle".equals(act)) {
                    SystemMediaBridge.TrackInfo cur = queryCurrentTrack();
                    code = (cur != null && cur.isPlaying())
                            ? SystemMediaBridge.ACTION_PAUSE
                            : SystemMediaBridge.ACTION_PLAY;
                } else {
                    return false;
                }
                SystemMediaBridge.ActionResult res = SystemMediaBridge.execute(app, code, 0L);
                return res != null;
            }
        };
    }

    /**
     * Pure request router (package/public for unit tests).
     */
    public static HttpResponse routeRequest(
            String method,
            String rawTarget,
            String body,
            BridgeDataProvider provider) {
        String path = rawTarget == null ? "/" : rawTarget;
        String query = "";
        int qIdx = path.indexOf('?');
        if (qIdx >= 0) {
            query = path.substring(qIdx + 1);
            path = path.substring(0, qIdx);
        }

        if ("/health".equals(path) || "/".equals(path)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("ok", true);
            m.put("bridge", "LovelyRayNeoMediaBridge");
            m.put("version", 1);
            m.put("port", PORT);
            m.put("outputTarget", provider.getOutputTarget());
            m.put("bridgeEnabled", provider.isBridgeEnabled());
            m.put("notificationAccess", provider.hasNotificationAccess());
            return new HttpResponse(200, "OK", JsonMini.stringify(m));
        }

        if ("/now-playing".equals(path) || "/status".equals(path)) {
            boolean enabled = provider.isBridgeEnabled();
            boolean notif = provider.hasNotificationAccess();
            String outputTarget = provider.getOutputTarget();

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("ok", true);
            m.put("bridgeEnabled", enabled);
            m.put("outputTarget", outputTarget);
            m.put("notificationAccess", notif);
            m.put("serverTimeMs", System.currentTimeMillis());

            SystemMediaBridge.TrackInfo track = enabled ? provider.queryCurrentTrack() : null;
            if (track != null && track.hasSong()) {
                m.put("active", true);
                m.put("playing", track.isPlaying());
                m.put("playbackState", track.playbackState);
                m.put("packageName", safeStr(track.packageName));
                m.put("appName", safeStr(track.appName));
                m.put("title", safeStr(track.title));
                m.put("artist", safeStr(track.artist));
                m.put("album", safeStr(track.album));
                m.put("positionMs", track.getInterpolatedPositionMs());
                m.put("durationMs", Math.max(0L, track.durationMs));
                m.put("playbackSpeed", (double) (track.playbackSpeed > 0f ? track.playbackSpeed : 1.0f));

                // Attach exact NetEase/QQ song ID hint if freshly resolved for this same title
                SystemMediaBridge.SongHint hint = provider.querySongHint();
                if (hint != null && hintMatchesTrack(hint, track)) {
                    m.put("hintPlatform", safeStr(hint.platform));
                    m.put("hintSongId", safeStr(hint.songId));
                    m.put("hintSongMid", safeStr(hint.songMid));
                } else {
                    m.put("hintPlatform", "");
                    m.put("hintSongId", "");
                    m.put("hintSongMid", "");
                }
            } else {
                m.put("active", false);
                m.put("playing", false);
                m.put("playbackState", 0);
                m.put("packageName", "");
                m.put("appName", "");
                m.put("title", "");
                m.put("artist", "");
                m.put("album", "");
                m.put("positionMs", 0L);
                m.put("durationMs", 0L);
                m.put("playbackSpeed", 1.0d);
                m.put("hintPlatform", "");
                m.put("hintSongId", "");
                m.put("hintSongMid", "");
            }
            return new HttpResponse(200, "OK", JsonMini.stringify(m));
        }

        if ("/control".equals(path)) {
            if (!"POST".equals(method) && !"GET".equals(method)) {
                return new HttpResponse(405, "Method Not Allowed", "{\"ok\":false,\"error\":\"METHOD_NOT_ALLOWED\"}");
            }
            if (!provider.isBridgeEnabled()) {
                return new HttpResponse(200, "OK", "{\"ok\":false,\"error\":\"BRIDGE_DISABLED\",\"outputTarget\":\"teleprompter\"}");
            }
            String action = extractAction(query, body);
            if (action.isEmpty()) {
                return new HttpResponse(400, "Bad Request", "{\"ok\":false,\"error\":\"MISSING_ACTION\"}");
            }
            boolean dispatched = provider.dispatchControl(action);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("ok", dispatched);
            m.put("action", action);
            m.put("dispatched", dispatched);
            return new HttpResponse(dispatched ? 200 : 400, dispatched ? "OK" : "Bad Request", JsonMini.stringify(m));
        }

        return new HttpResponse(404, "Not Found", "{\"ok\":false,\"error\":\"NOT_FOUND\"}");
    }

    private static String extractAction(String query, String body) {
        if (body != null && body.trim().startsWith("{")) {
            try {
                Map<String, Object> parsed = JsonMini.parseObject(body);
                Object a = parsed.get("action");
                if (a instanceof String && !((String) a).trim().isEmpty()) {
                    return ((String) a).trim().toLowerCase(Locale.ROOT);
                }
            } catch (Throwable ignored) {}
        }
        if (query != null && !query.isEmpty()) {
            String[] pairs = query.split("&");
            for (String p : pairs) {
                int eq = p.indexOf('=');
                if (eq > 0) {
                    String k = p.substring(0, eq).trim();
                    if ("action".equals(k)) {
                        try {
                            return URLDecoder.decode(p.substring(eq + 1).trim(), "UTF-8").toLowerCase(Locale.ROOT);
                        } catch (Throwable ignored) {
                            return p.substring(eq + 1).trim().toLowerCase(Locale.ROOT);
                        }
                    }
                }
            }
        }
        return "";
    }

    private static boolean hintMatchesTrack(SystemMediaBridge.SongHint hint, SystemMediaBridge.TrackInfo track) {
        if (hint == null || track == null) return false;
        long age = System.currentTimeMillis() - hint.timestampMs;
        if (age < 0 || age > HINT_MAX_AGE_MS) return false;
        String ht = normalizeTitle(hint.title);
        String tt = normalizeTitle(track.title);
        if (ht.isEmpty() || tt.isEmpty()) return false;
        return ht.equals(tt) || tt.contains(ht) || ht.contains(tt);
    }

    private static String normalizeTitle(String s) {
        if (s == null) return "";
        return s.toLowerCase(Locale.ROOT).replaceAll("[\\s\\p{Punct}（）()【】\\[\\]《》]", "");
    }

    private static String safeStr(String s) {
        return s == null ? "" : s;
    }
}
