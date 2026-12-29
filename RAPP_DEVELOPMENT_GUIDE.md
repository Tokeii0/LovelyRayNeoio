# LovelyLyrics RayNeo Park RApp 与本机插件桥接开发文档

> 适用项目：**LovelyRayNeoio (`v1.6.0+`)** + **LovelyLyrics RApp (`com.tokeii.lovelylyrics`, `v0.5.0+8`)**  
> 适用设备：**RayNeo iO (`rayneo_io`)** 双目单绿光学 HUD 智能眼镜 + Android 手机（基准宿主：`RayNeo AI v1.1.0` / `@rayneo/rapp-pack@1.0.0`）  
> 相关文档：[项目主说明 (README.md)](./README.md) · [APK 钩子改造说明 (MODIFICATION_GUIDE.md)](./MODIFICATION_GUIDE.md)

---

## 一、设计目标与整体架构

在雷鸟官方 `RayNeo Park` RApp 沙箱中，第三方小应用可以原生地渲染 `540×220` 眼镜 HUD（**零 3 秒倒计时、无旧提词板文稿污染**）并同时提供手机端控制页，但官方 SDK 仅开放 10 类基础权限，**未提供读取系统通知栏或 Android `MediaSession` 正在播放曲目的接口**。

为了同时拥有 **「RApp 原生丝滑 HUD」** 与 **「网易云 / QQ 音乐等 20+ 播放器毫秒级自动同步及反向切歌控播」**，我们采用 **双端解耦 + 本机回环桥接** 架构：

```mermaid
flowchart LR
    Player["🎵 手机第三方音乐 App\n(网易云 / QQ音乐 / 汽水 / Spotify 等)"] --> MS["Android MediaSessionManager\n(复用雷鸟已授权的通知使用权)"]
    MS --> SMB["SystemMediaBridge.java\n20+ 白名单过滤 · 毫秒进度插值\nTransportControls 反向控播"]
    SMB <--> Bridge["LocalMediaBridgeServer.java\n仅监听 127.0.0.1:28765 (回环隔离)\nGET /health · /now-playing · POST /control"]
    Bridge <--> Tcp["localBridgeClient.ts\n官方 TcpSocket (tls:false)\n500ms 轮询 · 反向控播"]
    Tcp <--> Store["store.ts (状态中枢)\n切歌检测 · 650ms 漂移纠偏\n智能麦克风让权 · UTC+8 北京时间"]
    Store --> Api["musicApi.ts + lrcEngine.ts\n网易云 / QQ 双库搜词\n原词 / 译文 / 罗马音三轨解析"]
    Store --> Glasses["GlassesLyricsScene.ts\nRayNeo iO 540×220 光学绿 HUD\n实体旋钮切歌 / 单击暂停 / 北京时间"]
    Store --> Phone["PhoneControlScene.ts\n暗色控制台手机页\n23 个定制 SVG · 零 Emoji · 实时镜像屏"]
```

### 核心特性一览
- **零倒计时直出眼镜 HUD**：告别旧提词板每次切歌的 3 秒倒计时，切歌毫秒上词。
- **纯本机回环隔离**：桥接服务严格绑定 `127.0.0.1:28765`，不监听局域网或公网接口，无任何云端中转。
- **插件设置互斥开关**：雷鸟插件设置页支持在 **「RApp 原生 HUD (推荐)」** 与 **「旧提词板通道 (3秒倒计时)」** 间一键切换，避免双通道抢占眼镜屏幕。
- **智能麦克风让权**：检测到本机桥接在线时自动暂停持续 `speechRecognition`（省电且避免触发蓝牙 HFP 导致音乐音质下降）；未装插件或离线时自动回退至听唱对齐、语音口令与剪贴板分享链接模式。
- **双向硬件联动**：眼镜实体旋钮顺时针切下一首、逆时针切上一首、单击暂停/继续真实音乐播放器；同时手机端与眼镜端均显示精准的 **UTC+8 北京时间**。

---

## 二、仓库目录与核心模块

### 1. Android 插件端（`custom_ai_mod/`）

| 文件 | 职责说明 |
| :--- | :--- |
| [LocalMediaBridgeServer.java](./custom_ai_mod/src/com/rayneo/customai/LocalMediaBridgeServer.java) | 本机回环 `127.0.0.1:28765` HTTP/1.1 JSON 服务端，提供 `/health`、`/now-playing`、`/control` 及纯函数可测路由 `routeRequest()` |
| [SystemMediaBridge.java](./custom_ai_mod/src/com/rayneo/customai/SystemMediaBridge.java) | 复用 `NotificationsHandlerService` 权限调用 `MediaSessionManager.getActiveSessions()`，完成白名单过滤、毫秒级进度插值与 `TransportControls` 播控 |
| [CustomAiConfig.java](./custom_ai_mod/src/com/rayneo/customai/CustomAiConfig.java) | 持久化配置 `lyricsOutputTarget`（`rapp` / `teleprompter`，默认 `rapp`）及 `lyricsAllowedPackages` 白名单 |
| [LyricsTeleprompterBridge.java](./custom_ai_mod/src/com/rayneo/customai/LyricsTeleprompterBridge.java) | 在 `isLyricsOutputRapp()` 为 `true` 时自动退让，不向旧提词板通道下发 BLE 歌词 |
| [CustomAiSettingsDialog.java](./custom_ai_mod/src/com/rayneo/customai/CustomAiSettingsDialog.java) | 插件暗黑面板内新增「歌词输出目标」互斥分段选择器与 `127.0.0.1:28765` 实时在线状态提示 |
| [CustomAiHooks.java](./custom_ai_mod/src/com/rayneo/customai/CustomAiHooks.java) | 在 `onAppCreate(Application)` 阶段自动拉起 `LocalMediaBridgeServer.init(app)` |
| [TestOpenAiClient.java](./custom_ai_mod/tests/TestOpenAiClient.java) | JVM 独立单元测试集，覆盖 `LocalMediaBridgeServer.routeRequest` 全路由、配置序列化与所有原有引擎测试 |

### 2. RayNeo Park RApp 端（`lovely_lyrics_rapp/`）

| 文件 | 职责说明 |
| :--- | :--- |
| [manifest.json](./lovely_lyrics_rapp/manifest.json) | RApp 清单：`scenes.glasses: "always"`、`permissions: ["network", "microphone", "clipboard"]`、`networkHosts` 含 `"127.0.0.1"` 及网易云/QQ音乐域名 |
| [src/main.ts](./lovely_lyrics_rapp/src/main.ts) | 入口：初始化 Store、注册 8 个官方 `@AppFunction` 小雷工具、启动眼镜与手机双场景、探测本地桥接 |
| [src/lyrics/localBridgeClient.ts](./lovely_lyrics_rapp/src/lyrics/localBridgeClient.ts) | 基于官方 **`TcpSocket`** 的 HTTP/1.1 客户端（含纯 TS UTF-8 编解码与完整 `Content-Length` 帧解析） |
| [src/lyrics/store.ts](./lovely_lyrics_rapp/src/lyrics/store.ts) | 响应式状态中心：500ms 桥接轮询、250ms 倍速推演、650ms 漂移自动纠偏、智能麦克风让权、严格 `setIfChanged` diff 门控、UTC+8 北京时间 |
| [src/lyrics/musicApi.ts](./lovely_lyrics_rapp/src/lyrics/musicApi.ts) | 网易云 + QQ 音乐双曲库检索与多轨 LRC 拉取，内置括号译名清洗（如 `愛とか恋とか (爱恋或者喜欢)`）及原版时长/歌手综合打分 |
| [src/lyrics/lrcEngine.ts](./lovely_lyrics_rapp/src/lyrics/lrcEngine.ts) | 多轨时间轴（原词 / 中文译文 / 罗马音）解析、二分查找、副歌距离平滑曲线人声锁定 |
| [src/lyrics/shareLinkParser.ts](./lovely_lyrics_rapp/src/lyrics/shareLinkParser.ts) | 网易云/QQ 音乐长短链、分享文案与剪贴板 LRC 文本解析 |
| [src/lyrics/voiceIntentParser.ts](./lovely_lyrics_rapp/src/lyrics/voiceIntentParser.ts) | 严格触发词语音意图解析（`我正在听…`、`换个版本`、播控与显示模式切换） |
| [src/scenes/GlassesLyricsScene.ts](./lovely_lyrics_rapp/src/scenes/GlassesLyricsScene.ts) | RayNeo iO `540×220` 单绿光学 HUD 界面、右上角北京时间 (`HH:MM`) 与实体旋钮 SLP2 键码分发 |
| [src/scenes/PhoneControlScene.ts](./lovely_lyrics_rapp/src/scenes/PhoneControlScene.ts) | 暗色控制台手机界面：23 个自定义矢量 SVG 图标、零 Emoji、北京时间 (`HH:MM:SS`)、光学绿 HUD 实时镜像屏、真播放器控播栏、分段模式/字号选择与歌词时间轴 |
| [src/functions/lyricsFunctions.ts](./lovely_lyrics_rapp/src/functions/lyricsFunctions.ts) | 暴露给系统小雷 / 百炼实时语音的 `@AppFunction` 工具（搜歌上词、切版本、剪贴板同步、控制真实音乐播放器等） |
| `res/icons/*.svg` & [res/app_icon.svg](./lovely_lyrics_rapp/res/app_icon.svg) | 23 个手写精简矢量 SVG 图标（均采用显式 hex 配色、24×24 viewBox，无 CSS/滤镜依赖） |

---

## 三、核心技术原理与本机桥接协议

### 1. 歌曲信息与毫秒级进度如何获取
1. **系统会话读取**：Android `MediaSessionManager.getActiveSessions(ComponentName)` 要求调用方拥有活跃的 `NotificationListenerService`。雷鸟 App 原生包含 `im.zoe.labs.flutter_notification_listener.NotificationsHandlerService`，因此无需向用户索要任何额外危险权限。
2. **白名单过滤**：从 `CustomAiConfig.getAllowedLyricsPackageSet()` 读取用户勾选的音乐 App 列表（默认涵盖网易云、QQ音乐、汽水、酷狗、酷我、Apple Music、Spotify、YouTube Music、洛雪、椒盐、MusicFree 等 20 款纯音乐软件），屏蔽抖音、B站、小红书等非音乐媒体源。
3. **毫秒进度插值**：播放器并非每毫秒更新 `PlaybackState`，因此 `TrackInfo.getInterpolatedPositionMs()` 按下式实时推算精确位置：
   $$\text{positionMs} = \min\Big(\text{durationMs},\ \text{basePosMs} + (\text{elapsedRealtime}() - \text{lastUpdateElapsedMs}) \times \text{playbackSpeed}\Big)$$
4. **按 ID 匹配歌词**：从网易云音乐直接播放时，RApp 优先使用当前 `MediaSession` 的 `mediaId`。即使歌名、歌手相同，ID 改变也会重新取词。没有可用 ID 时沿用语音点歌的 `SongHint`（15 分钟内按歌名匹配）；按 ID 拿不到可用时间轴时仍会尝试双库搜索。
5. **歌词时间轴**：原词、译文、罗马音各自应用 LRC `[offset:毫秒]` 后再按时间合并。正数提前、负数延后，例如 `[offset:+250]` 使 `00:02.000` 提前到 `00:01.750`。不改变播放器进度或手动微调值。

### 2. 本机回环接口规范（`127.0.0.1:28765`）

所有响应均返回 `Content-Type: application/json; charset=utf-8`、`Cache-Control: no-store`、`Connection: close` 及精确 `Content-Length`。

#### `GET /health`
检查桥接在线状态、当前输出通道与通知使用权：
```json
{
  "ok": true,
  "bridge": "LovelyRayNeoMediaBridge",
  "version": 1,
  "port": 28765,
  "outputTarget": "rapp",
  "bridgeEnabled": true,
  "notificationAccess": true
}
```

#### `GET /now-playing`
返回当前白名单播放器的实时状态（当插件处于 `teleprompter` 模式时，`bridgeEnabled: false` 且 `active: false`）：
```json
{
  "ok": true,
  "bridgeEnabled": true,
  "outputTarget": "rapp",
  "notificationAccess": true,
  "serverTimeMs": 1796996516166,
  "active": true,
  "playing": true,
  "playbackState": 3,
  "packageName": "com.netease.cloudmusic",
  "appName": "网易云音乐",
  "title": "愛とか恋とか (爱恋或者喜欢)",
  "artist": "Novelbright",
  "album": "愛とか恋とか",
  "mediaId": "",
  "positionMs": 42150,
  "durationMs": 232476,
  "playbackSpeed": 1.0,
  "hintPlatform": "",
  "hintSongId": "",
  "hintSongMid": ""
}
```

`mediaId` 是可选字符串。仅 `com.netease.cloudmusic` 的 4–15 位正整数 ID（无前导零）会透传；其他播放器、非数字 ID 或无活动曲目时返回空串。旧插件缺少此字段时按空串处理。

#### `POST /control`
反向控制手机真实音乐播放器（支持 JSON Body `{"action": "..."}` 或 Query 参数 `?action=...`）：
- 支持动作：`toggle` | `play` | `pause` | `next` | `prev`
- 响应示例：
```json
{
  "ok": true,
  "action": "next",
  "dispatched": true
}
```

---

## 四、RayNeo Park 实战踩坑与定论（必读）

以下结论均经过 **`RayNeo_AI_1.1.0.apk` (`libapp.so`) + `RayNeo Emulator lite` (`lvgl_host`) + RayNeo iO 真机** 三重验证：

### 踩坑 1：正式版宿主中 `fetch('http://127.0.0.1:...')` 会被直接拦截
- **现象**：RApp 调用 `fetch('http://127.0.0.1:28765/now-playing')` 始终失败，即便已在 `manifest.json` 声明 `"127.0.0.1"`。
- **根因**：`libapp.so` 内建的 `AppHttpPolicy` 强制要求 HTTPS（报错文案：`URL must use HTTPS; debug builds may explicitly allow 127.0.0.1 / 10.0.2.2`），正式版雷鸟 AI 为 Release Flutter 构建。
- **解法**：改用官方 SDK 的 **`TcpSocket`**（`connect({ host: '127.0.0.1', port: 28765, tls: false })`），直接按 HTTP/1.1 协议收发 JSON，完全合法且实测单次往返 `< 5ms`。

### 踩坑 2：眼镜端不投屏 / 刷新卡顿
- **现象**：手机端正常打开，但眼镜端无画面（`firstFrame: "not_applicable"`）。
- **根因**：`manifest.json` 中 `scenes.glasses` 若填 `"flexible"`，眼镜息屏待机时会跳过启动眼镜场景；此外高频无 diff 刷新状态会阻塞 BLE 传输。
- **解法**：
  1. `manifest.json` 必须配置 `"scenes": { "glasses": "always", "phone": "flexible" }`；
  2. 所有绑定给眼镜 UI 的 `State` 均经过 `setIfChanged()` diff 门控；眼镜端时钟只绑定分钟级 `beijingTimeHM`（每分钟最多触发 1 次增量更新）。

### 踩坑 3：RayNeo iO 实体旋钮在 `onInputEvent` 中无响应
- **现象**：按 Android 习惯监听 `code === 19/20/21/22/23/66`，真机旋转或按压镜腿旋钮毫无反应。
- **根因**：反汇编官方眼镜渲染器 `lvgl_host` 的 `lvgl::SlpRenderTarget::key` 查表确认，RayNeo iO 通过 SLP2 协议发送的是 **标准 DOM 键值**，且不填充 `event.key` 字符串：

| 物理操作 / 方向 | 内部枚举 | `KeyEvent.code` | LovelyLyrics 语义（真播放器同步态） |
| :--- | :--- | :--- | :--- |
| 旋钮逆时针 / 左 | `ArrowLeft` | **`37` (`0x25`)** | 切上一首（离线态切上一句） |
| 旋钮顺时针 / 右 | `ArrowRight` | **`39` (`0x27`)** | 切下一首（离线态切下一句） |
| 上 | `ArrowUp` | **`38` (`0x26`)** | 切上一首 / 上一句 |
| 下 | `ArrowDown` | **`40` (`0x28`)** | 切下一首 / 下一句 |
| 旋钮单击确认 | `Enter` | **`13` (`0x0d`)** | 暂停 / 继续真实音乐播放器 |
| 系统返回 | `Escape` | **`27` (`0x1b`)** | **必须忽略**，交宿主处理退出 |

### 踩坑 4：RayNeo iO 眼镜光学 HUD 与 SVG 规范
- **眼镜端（`GlassesLyricsScene`）**：
  - 画布固定 `540×220 px`，安全区 `508×204 px`（四周留白 `16/8 px`）。
  - 纯黑 `#000000`（光学透明）+ 单绿 `#44FF66`，仅通过 `opacity`（`1.0 / 0.72 / 0.65 / 0.45 / 0.35`）区分层级，最小字号 `18px`，**禁止在眼镜端输出 Emoji**（单色字库易出现豆腐块）。
- **手机端 SVG（`PhoneControlScene`）**：
  - `Image({ res: '@icons/xxx.svg', fit: 'fit' })` 注意 `ImageFit` 合法枚举为 `"fill" | "fit" | "crop" | "center" | "scale"`（**不是** CSS 的 `"contain"`）。
  - SVG 文件内避免使用 `currentColor` 或 CSS `<style>`，请显式写死 `#RRGGBB` 描边/填充色；需要动态切换状态图标时，直接把 `State<string>` 传给 `Image({ res: iconState })`。
- **北京时间计算**：部分嵌入式 QuickJS 环境默认时区为 UTC，不可直接依赖 `getHours()`；统一采用 `new Date(Date.now() + 8 * 3600 * 1000)` 搭配 `getUTCHours() / getUTCMinutes() / getUTCSeconds()` 确保恒定输出精确的 **北京时间 (UTC+8)**。

### 踩坑 5：RayNeo Park 官方沙箱权限清单参考（`@rayneo/rapp-pack@1.0.0`）
当前官方 RApp 仅支持以下 **10 类权限**（无通知监听、无 `MediaSession`、无内录）：
`network`（需在 `networkHosts` 精确白名单声明）、`microphone`、`clipboard`、`location`、`sensors`、`camera`、`photos`、`photosWrite`、`storageWrite`、`biometrics`。

---

## 五、本地开发、测试与部署流程

### 1. 环境准备
- **JDK 21**（或 JDK 17+，macOS Homebrew 示例：`JAVA_HOME=/opt/homebrew/Cellar/openjdk@21/21.0.10`）
- **Android SDK**（含 `platforms/android-34+` 与 `build-tools` 中的 `d8 / zipalign / apksigner`）
- **Python 3.9+**（运行 `custom_ai_mod/patch_apk.py`）
- **Node.js 22.18+ / 24.11+** 与 `@rayneo/rapp-pack`

### 2. Android 插件端：单元测试 + 打包 + 真机验证

```bash
# 1) 运行 JVM 单元测试（含 LocalMediaBridgeServer 路由与配置序列化）
ANDROID_JAR=$(find "$ANDROID_HOME/platforms" -name android.jar | sort | tail -n 1)
TMP_OUT=$(mktemp -d)
javac --release 8 -cp "$ANDROID_JAR" -d "$TMP_OUT" $(find custom_ai_mod/stubs custom_ai_mod/src -name '*.java')
javac --release 8 -cp "$TMP_OUT:$ANDROID_JAR" -d "$TMP_OUT" custom_ai_mod/tests/TestOpenAiClient.java
java -cp "$TMP_OUT:$ANDROID_JAR" TestOpenAiClient
rm -rf "$TMP_OUT"

# 2) 重打包并校验 RayNeo AI v1.1.0 APK（0 D8 错误 + 0 跨 DEX 缺失符号 + V3 签名）
python3 custom_ai_mod/patch_apk.py RayNeo_AI_1.1.0.apk

# 3) 覆盖安装到手机并验证 127.0.0.1:28765 本机桥接在线
adb install -r RayNeo_AI_1.1.0_CustomAI.apk
adb shell 'printf "GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n" | toybox nc 127.0.0.1 28765'
adb shell 'printf "GET /now-playing HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n" | toybox nc 127.0.0.1 28765'
```

### 3. LovelyLyrics RApp 端：构建与真机热重载

```bash
cd lovely_lyrics_rapp
npm install
node --test tests/lrcEngine.test.mjs tests/musicApi.test.mjs

# 资源索引生成 -> 权限审查 -> TypeScript 与清单校验 -> 签名打包 (.rpk)
npm run resources
npm run lint
npm run check
npm run build
# 构建产物位于：lovely_lyrics_rapp/build/lovely_lyrics_rapp.rpk
```

#### 启动局域网热重载并推送到真机
```bash
# 将 <本机局域网IP> 替换为电脑与手机同网段的 IP
npx --no-install rapp dev --network --address <本机局域网IP> --port 17890 --no-simulator --open
```
1. 手机打开 **雷鸟 AI -> 开发者工具（DevTools）-> 工程热更新**，扫码或粘贴配对码连接；
2. 首次部署含 `"127.0.0.1"` 的版本时，在手机弹窗点击**允许**网络域名授权；
3. 常用调试命令：
   ```bash
   npx --no-install rapp devices                      # 查看当前连接与运行版本
   npx --no-install rapp ui summarize --target phone  # 抓取手机端实时组件树
   npx --no-install rapp ui summarize --target glasses # 抓取眼镜端实时组件树
   npx --no-install rapp logs                         # 查看实时 JS 控制台日志
   ```

---

## 六、发布清单（自检）

每次提交或发版前请确认：
- [ ] `TestOpenAiClient` 输出 `ALL TESTS PASSED!`
- [ ] `patch_apk.py` 报告 `0 errors`、`0 missing symbols` 与 `Verifies`
- [ ] `lovely_lyrics_rapp` 中 `npm run resources && npm run lint && npm run check && npm run build` 全部通过
- [ ] `git status` 中不包含 `.apk`、`.jks`、`.idsig`、`node_modules/`、`build/` 或私有密钥
- [ ] 雷鸟 iO 实机确认：眼镜 HUD 正常投屏、北京时间走时准确、网易云/QQ音乐毫秒同步、实体旋钮切歌与单击暂停响应正常
