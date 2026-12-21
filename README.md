<div align="center">

<img src="./assets/logo.svg" width="136" alt="LovelyRayNeoio Logo" />

<h1>LovelyRayNeoio</h1>

<p>
  <strong>为雷鸟 iO (RayNeo iO) 打造的开源无损增强套件</strong><br/>
  自定义双协议大模型 · 原生光学绿 HUD 歌词 RApp · 哼歌秒出词 · 潜台词嘴替 · 自定义高德 Key 导航修复
</p>

<p>
  <a href="#-快速开始">
    <img src="https://img.shields.io/badge/RayNeo%20AI-v1.1.5-00D49B?style=flat-square&logo=android&logoColor=white" alt="Tested Base RayNeo AI v1.1.5" />
  </a>
  <a href="./RAPP_DEVELOPMENT_GUIDE.md">
    <img src="https://img.shields.io/badge/RApp%20SDK-v1.0.0%20%C2%B7%20API%201-00B4D8?style=flat-square" alt="RApp SDK v1.0.0" />
  </a>
  <a href="#-大模型配置与速查表">
    <img src="https://img.shields.io/badge/OpenAI-%2Fchat%2Fcompletions%20%7C%20%2Fresponses-1E293B?style=flat-square&logo=openai&logoColor=white" alt="OpenAI Protocols" />
  </a>
  <a href="#-地图与导航修复自定义高德-key">
    <img src="https://img.shields.io/badge/Patch%20Hooks-MOD--01%20~%20MOD--11-3B82F6?style=flat-square" alt="MOD-01 to MOD-11" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/License-AGPLv3%20%2B%20Commons%20Clause-E63946?style=flat-square" alt="License AGPLv3 + Commons Clause" />
  </a>
</p>

<p>
  <a href="#-核心特性">核心特性</a> ·
  <a href="#-架构与路由">架构与路由</a> ·
  <a href="#-快速开始">快速开始</a> ·
  <a href="#-地图与导航修复自定义高德-key">导航修复</a> ·
  <a href="#-大模型配置与速查表">模型速查</a> ·
  <a href="#-语音指令速查">语音指令</a> ·
  <a href="./RAPP_DEVELOPMENT_GUIDE.md">RApp 开发指南</a> ·
  <a href="./MODIFICATION_GUIDE.md">逆向技术规范</a>
</p>

<br/>

<img src="./assets/hud-preview.svg" width="840" alt="RayNeo iO Optical Green HUD & Dual-Engine Stack Preview" />

</div>

---

## ✨ 为什么做 LovelyRayNeoio？

雷鸟智能眼镜（尤其是 **雷鸟 iO**）自带的离线唤醒（「小雷小雷」）、蓝牙收音（ASR）与原厂语音合成（TTS）体验非常顺滑，但官方 App 在实际日常使用中存在几个痛点：无法切换自定义前沿大模型、不支持语音点播或联动手机第三方音乐软件的实时歌词、旧提词板带 3 秒倒计时且容易抢焦点，以及重签名修改包后高德地图会因 SHA1 不匹配导致搜地点/导航不可用。

**LovelyRayNeoio** 采用 `com.rayneo.airuntime` **未混淆桥接层最小侵入拦截（`MOD-01 ~ MOD-11`）** + **官方 RayNeo Park RApp 原生双端应用** 的双引擎架构，在不破坏原版任何原生体验的前提下一次性打通全部能力。

---

## 🚀 核心特性

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 双协议自定义大模型 · 原版 ASR / TTS</h3>
      <p>
        原生支持 <code>/v1/chat/completions</code> 与 <code>/v1/responses</code>（SSE 流式与非流式 JSON），兼容最新思考模型（<code>reasoning_effort</code> / <code>reasoning_content</code>）、多轮记忆、自定义请求头与本地时间/正在播放曲目上下文注入。<br/>
        <strong>100% 保留原版唤醒、ASR 与官方 TTS 音色</strong>，彻底根治长回复 3~4 字断流。
      </p>
    </td>
    <td width="50%" valign="top">
      <h3>🎶 原生光学绿 HUD「歌词投屏」RApp</h3>
      <p>
        基于官方 <code>@rayneo/rapp-pack</code> 打造（<code>lovely_lyrics_rapp/</code>，<strong>v0.0.1 · 作者 Tokeii</strong>），<strong>零 3 秒倒计时直出 5 层渐进光学绿歌词</strong>（支持多行歌词 / 影院三行 / 纯净大字三套布局与北京时间常驻）。<br/>
        通过官方 <code>TcpSocket</code> 毫秒直连本机回环桥接 <code>127.0.0.1:28765</code>，同步 20+ 音乐 App，并支持 <strong>RayNeo iO 实体旋钮反向切歌/暂停</strong>；无插件环境自动降级为分享链接与手动搜歌。
      </p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎤 全天智记待机哼歌秒出词 · 零额外耗电</h3>
      <p>
        <code>MOD-08 ~ MOD-10</code> 无感旁路复用「全天智记」<code>0xA3</code> 60ms 音频流，本地 <code>OpusDecoder</code> 解码 + 懒加载影子 <code>ASRTask</code> 实现亚秒级出字，绕过官方批处理延迟。<br/>
        结合眼镜骨传导 <strong>VPU</strong> 硬件级屏蔽外放误触；清唱经「0-Token QQ/网易云双库模糊打分 + 灰区快模型纠错」极速上词并按原曲节奏滚动。
      </p>
    </td>
    <td width="50%" valign="top">
      <h3>🎭 潜台词解码 + Galgame 对话嘴替</h3>
      <p>
        <code>SubtextGalgameEngine</code> 双通道接管「有问必答」与「实时字幕 / 同传」，把人话实时翻译成真心话，并在眼镜 HUD 底部输出 <strong>2~3 条</strong> 可直接照念的第一人称高情商回复。<br/>
        支持 <strong>自动 / 职场 / 恋爱 / 社交</strong> 四档剧本与自定义局势底牌，内置三级防刷屏门控与 <strong>回声选支识别</strong>（念出选项后自动入库不重复解码）。
      </p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎵 语音点歌切歌 · MCP 与 Skills 引擎</h3>
      <p>
        <code>SystemMediaBridge</code> 联动网易云/QQ音乐与系统 <code>MediaSession</code>，支持语音直接点歌播放、日推/私人 FM、切歌/收藏与实时报歌名，不跳转抢屏、不清空歌单。<br/>
        <code>McpSkillManager</code> 原生支持多轮 Function Calling：内置眼镜提词器投屏 / 剪贴板 / 设备状态技能，兼容标准 <strong>MCP Streamable HTTP (JSON-RPC 2.0)</strong> 与自定义 Webhook Skills。
      </p>
    </td>
    <td width="50%" valign="top">
      <h3>🗺️ 官方全量技能共存 · 自定义高德 Key 修复</h3>
      <p>
        天气、联网搜索、真实落库的待办/提醒/闹钟、调音量/亮度、拍照录像、打电话、同传与记忆全部 <strong>0ms 零误杀直通官方引擎</strong>。<br/>
        新增 <strong><code>MOD-11</code> 自定义高德 Android Key 注入</strong>，设置面板自动读取当前 APK 签名 SHA1 一键复制，填入免费个人高德 Key 即可恢复定位、地点搜索与眼镜导航。
      </p>
    </td>
  </tr>
</table>

<details>
<summary><strong>点击展开：歌词多轨模式、白名单防误弹与 RApp 通道细节</strong></summary>

- **四档歌词显示模式**：支持 **双语译文**（默认）、**原词 + 罗马音**（网易云 `romalrc` + QQ 音乐日语跨库借用 + 离线假名平文式兜底）、**三语全显** 与 **仅原词**，支持语音一键切换。
- **双通道互斥切换**：在 `⚡LLM` 设置面板可在 **「RApp 原生 HUD (推荐)」** 与 **「旧提词板通道 (`BLE 0x14`)」** 间一键切换；旧通道固定复用单一歌词槽位 DID、自动跳过手动播放键、唤醒小雷自动避让。
- **播放器白名单防误弹**：默认仅监听网易云、QQ 音乐、汽水、Apple Music、Spotify、椒盐、洛雪等 18+ 纯音乐 App，屏蔽刷 B 站/抖音/小红书时误弹歌词，支持可视化勾选与自定义包名。
- **应用内暗黑控制台 & 全链路审计**：点击右上角可拖拽 **`⚡LLM` 悬浮胶囊**（或 1.5 秒内 **连按 3 次音量+**）打开设置与 **最近 30 笔调用诊断历史**，一键核验每句话究竟走了自定义模型、本地播控还是官方技能。

</details>

---

## 🏗️ 架构与路由

```mermaid
flowchart LR
    Wake["👓 小雷唤醒 / 📱 Ask AI"] --> ASR["原版高精度 ASR (未改动)"]
    ASR --> MediaCheck{"🎵 音乐点播 / 播控 / 歌词?"}

    MediaCheck -- "是" --> MediaBridge["SystemMediaBridge + LyricsBridge\n网易云 / QQ 音乐直连播控 & LRC 解析"]
    MediaBridge --> OrigTTS["🔊 原版 TTSController 播报"]

    MediaCheck -- "否" --> SkillCheck{"🛠️ 官方技能 / 联网 / 导航?"}
    SkillCheck -- "是" --> Official["↪ 0ms 直通雷鸟官方引擎\n天气 · 待办 · 拍照 · 导航 (MOD-11 自定义高德 Key)"]
    SkillCheck -- "否" --> CustomLLM["⚡ OpenAiApiClient + McpSkillManager\n/chat/completions · /responses · MCP · 潜台词"]
    CustomLLM --> OrigTTS

    MediaSession["📱 系统 MediaSession (20+ 音乐 App)"] --> Loopback["🔗 LocalMediaBridgeServer\n仅本机回环 127.0.0.1:28765"]
    Loopback <-->|"官方 TcpSocket (<5ms)"| RApp["🎶 歌词投屏 RApp (RayNeo Park)\n540×220 光学绿 HUD + 实体旋钮控播"]
```

---

## 📦 快速开始

### 1. 环境准备（Windows / macOS / Linux）

| 依赖 | 最低要求 | 说明 |
| :--- | :--- | :--- |
| **Python** | `3.9+` | 运行跨平台自动补丁脚本 `custom_ai_mod/patch_apk.py` |
| **JDK** | `17+`（推荐 `21`） | 配置 `JAVA_HOME` 或加入 `PATH` |
| **Android SDK** | `platforms;android-34+` + `build-tools;34+` | 配置 `ANDROID_HOME`，需含 `d8`、`zipalign`、`apksigner` |
| **官方原版 APK** | **RayNeo AI `v1.1.5`** | 向下兼容 `1.1.2` / `1.1.0` / `1.0.36` / `1.0.35` / `1.0.30` / `1.0.25` / `1.0.20`；本仓库**不分发**官方 APK |

### 2. 一键构建自定义 AI 版 APK

```bash
git clone https://github.com/Tokeii0/LovelyRayNeoio.git
cd LovelyRayNeoio

# macOS / Linux / Windows 命令行构建（推荐）
python3 custom_ai_mod/patch_apk.py RayNeo_AI_1.1.5.apk
```

- **Windows 快捷方式**：直接把下载好的 `RayNeo_AI_1.1.5.apk` 拖拽到根目录的 [upgrade_apk.bat](./upgrade_apk.bat) 上松手即可。
- **可选构建期预置高德 Key**：支持通过环境变量 `RAYNEO_AMAP_API_KEY=<你的Key>` 预置（也可安装后在 App 内随时填写）。
- 脚本会自动完成 Java 编译 → 动态发现 R8 类并注入 `MOD-01 ~ MOD-11` → DEX 64K 溢出自动分流（适配 `v1.1.5+` 逼近 65,535 方法上限的 DEX）→ 联合 `d8` 字节码校验 → 全包 61,800+ 类跨 DEX 符号与 0 重复类核验 → `zipalign -P 16`（16KB 页对齐）→ 生成本地 keystore 并完成 V1+V2+V3 签名，输出 `RayNeo_AI_1.1.5_CustomAI.apk`。

> [!IMPORTANT]
> **请妥善备份首次自动生成的 `custom_ai_mod/keys/rayneo_custom_ai.jks`！**
> 只要后续官方发新版时继续用同一份 `.jks` 重打补丁，即可永远直接覆盖安装，保留全部登录状态、眼镜配对与配置。

### 3. 安装到手机

```bash
# 首次从官方原版切换（需先卸载官方原版，因为签名证书不同）
adb install RayNeo_AI_1.1.5_CustomAI.apk

# 后续版本升级（严禁卸载！直接覆盖安装即可 100% 保留数据）
adb install -r RayNeo_AI_1.1.5_CustomAI.apk
```

安装完成后打开雷鸟 App：登录账号、配对 **雷鸟 iO** 眼镜，并按引导开启系统 **「通知使用权」**（同时用于眼镜通知播报、`SystemMediaBridge` 音乐切歌以及 `127.0.0.1:28765` 歌词 RApp 毫秒同步）。

---

## 🗺️ 地图与导航修复（自定义高德 Key）

> [!NOTE]
> **为什么修改包安装后搜索地点搜不到 / 导航不可用？**
> 高德 Android SDK 强绑定 **包名 + APK 签名证书 SHA1**。修改包重签名后 SHA1 发生变化，高德服务端会以 `INVALID_USER_SCODE (1008)` 拒绝原包内置 Key 的搜索与算路请求。

`MOD-11` 已内置 **合法、零侵入的个人高德 Key 注入能力**，3 步即可完全恢复定位、地点搜索与眼镜导航：

1. 在雷鸟 App 内点开 **`⚡LLM`** 悬浮球（或连按 3 次音量+）→ 滚动到 **「🗺️ 地图与导航修复（自定义高德 Key）」** 卡片。
2. 卡片会自动读取当前运行 APK 的真实 `PackageName`（`com.rayneo.venus.pub`）与本地证书 `SHA1`，分别点击 **「复制 SHA1」** 与 **「复制包名」**。
3. 前往 [高德开放平台控制台](https://lbs.amap.com/) 免费创建 **Android 平台 Key** → 粘贴回设置框 → 点击保存 → **划掉彻底重启一次雷鸟 App** 即刻生效。

---

## ⚙️ 大模型配置与速查表

在雷鸟 App 内点击 **`⚡LLM` 悬浮胶囊**（或 1.5 秒内 **连按 3 次音量+**）打开配置面板：

- **协议支持**：一键切换 `/chat/completions`（通用）与 `/responses`（OpenAI Responses API）；内置 `OpenAI Resp`、`Gemini 4`、`DeepSeek`、`阿里百炼`、`Kimi K3.1`、`OpenRouter` 快捷预设。
- **Base URL**：自动补全路径，遵循 Android 9+ 安全策略请填写 **`https://`** 地址。
- **测试与备份**：点击 **「发送测试请求」** 实时查看首字延迟与回显，支持剪贴板一键 **导出 / 导入 JSON 配置**。

<details>
<summary><strong>点击展开：12 大平台最新模型填写速查表 & 参数避坑提示</strong></summary>

> [!TIP]
> 眼镜随身语音对 **首字延迟（TTFT）** 极度敏感，日常对话强烈建议优先选用左侧 **「眼镜极速秒回推荐」**；深度长文问答可随时切到右侧旗舰档。

| 平台 / 厂商 | 官方兼容 Base URL | 协议选择 | 眼镜极速秒回推荐 (低延迟首选) | 旗舰满血 / 深度推理推荐 |
| :--- | :--- | :--- | :--- | :--- |
| **OpenAI** | `https://api.openai.com/v1` | `/responses` 或 `/chat/completions` | `gpt-6-luna` / `gpt-6.1-sol` | `gpt-6-astra` / `gpt-6.1-terra-pro` / `gpt-6.1-terra` |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta/openai` | `/chat/completions` | `gemini-4-hydrogen` / `gemini-3.8-flash` | `gemini-4-carbon` / `gemini-4-argon` |
| **Anthropic Claude** *(兼容网关)* | `https://openrouter.ai/api/v1` *(或自建 NewAPI)* | `/chat/completions` | `claude-haiku-5-5` / `claude-sonnet-5-5` | `claude-opus-5-5` / `claude-fable-5-2` |
| **DeepSeek 官方** | `https://api.deepseek.com/v1` | `/chat/completions` | `deepseek-flash` *(DeepSeek-V4.1-Flash)* | `deepseek-v4-pro` *(DeepSeek-V4-Pro)* |
| **阿里云百炼 (通义千问)** | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `/chat/completions` | `qwen3.8-flash` / `qwen3.8-omni-flash` | `qwen4-max-preview` / `qwen3.8-max` |
| **月之暗面 (Kimi)** | `https://api.moonshot.cn/v1` | `/chat/completions` | `kimi-k3.1-pro-highspeed` / `kimi-k3` | `kimi-k3.1-pro` |
| **智谱 BigModel (GLM)** | `https://open.bigmodel.cn/api/paas/v4` | `/chat/completions` | `glm-5.3-flash` / `glm-5.3-flashx` | `glm-5.3` / `glm-5.3-prime` / `glm-5.2` |
| **字节火山方舟 (豆包 Seed)** | `https://ark.cn-beijing.volces.com/api/v3` | `/chat/completions` | `doubao-seed-2-1-turbo` / `doubao-seed-2-0-lite` | `doubao-seed-2-1-pro` / `doubao-seed-evolving` |
| **MiniMax** | `https://api.minimaxi.com/v1` | `/chat/completions` | `MiniMax-M3.1-Flash` | `MiniMax-M3` |
| **xAI (Grok)** | `https://api.x.ai/v1` | `/chat/completions` | `grok-4.6` / `grok-4.7` | `grok-4.7` |
| **硅基流动 (SiliconFlow)** | `https://api.siliconflow.cn/v1` | `/chat/completions` | `deepseek-ai/DeepSeek-V4.1-Flash` | `deepseek-ai/DeepSeek-V4-Pro` |
| **OpenRouter 聚合网关** | `https://openrouter.ai/api/v1` | `/chat/completions` | `google/gemini-4-hydrogen` / `openai/gpt-6-luna` | `openai/gpt-6-astra` / `anthropic/claude-opus-5.5` |

**参数避坑提示**：
1. **DeepSeek 官方**：旧版 `deepseek-chat` / `deepseek-reasoner` 已停用，请改用 `deepseek-flash` 或 `deepseek-v4-pro`。
2. **Kimi 官方**：旧版 `moonshot-v1-*` 与 `kimi-k2.5` 已下线，眼镜端推荐 `kimi-k3.1-pro-highspeed`。
3. **Gemini 3.6 / 4 系列**：本项目 `OpenAiApiClient` 已内置自动识别逻辑，调用 Gemini 4 系列时自动剔除已废弃的 `temperature` 字段，直连不报错。

</details>

---

## 🗣️ 语音指令速查

唤醒眼镜说 **「小雷小雷」**（或在手机端 Ask AI 直接提问）：

| 场景分类 | 常用语音示例 | 实际执行引擎 |
| :--- | :--- | :--- |
| **潜台词 & 嘴替** | 「开启潜台词模式」「切换到哄人模式」「开启职场模式」「潜台词改成三个选项」「切回原版有问必答」 | `SubtextGalgameEngine` |
| **歌词 & 哼歌识词** | 「打开歌词」「打开双语歌词」「打开罗马音」「切换到三语歌词」「仅显示原词」「关闭歌词」「开启/关闭哼歌识词」 | `LyricsTeleprompterBridge` + `SingAlongLyricsEngine` |
| **本地技能 & MCP** | 「帮我拟个三分钟演讲提纲投到眼镜提词器上」「总结一下我手机剪贴板里的内容」 | 自定义模型 + `McpSkillManager` |
| **语音搜歌点播** | 「我想听李荣浩的模特」「放一首晴天」「用 QQ 音乐放陈奕迅的十年」「我想听每日推荐」「打开私人 FM」 | `SystemMediaBridge` |
| **音乐切歌与播控** | 「切歌」「下一首」「上一首」「暂停播放」「继续播放」「收藏这首歌」 | `SystemMediaBridge` |
| **实时识曲提问** | 「现在放的是什么歌」「介绍一下现在放的这首歌」「推荐几首风格像的歌」 | 曲目抓取 + 自定义大模型 |
| **天气与实时联网** | 「今天天气怎么样」「明天杭州会下雨吗」「今天黄金多少钱一克」 | 雷鸟官方引擎 (`get_weather` / 联网) |
| **待办 / 提醒 / 倒计时** | 「提醒我十分钟后喝水」「定个五分钟倒计时」「帮我建个待办明天交周报」 | 雷鸟官方引擎 (`create_todo` / `set_reminder`) |
| **硬件 / 电话 / 导航** | 「声音大一点」「拍照」「开始录像」「打电话给张三」「导航去深圳北站」「打开同声传译」 | 雷鸟官方引擎 (`BLE 0x20` / 高德导航 / 同传) |
| **开放式 AI 对话** | 「用通俗的话解释量子纠缠」「帮我构思一段开场白」 | 自定义大模型 + 原厂 TTS |

---

## 📚 进阶文档与工程结构

- 👉 **[RAPP_DEVELOPMENT_GUIDE.md](./RAPP_DEVELOPMENT_GUIDE.md)** — 官方 RayNeo Park RApp（「歌词投屏」`v0.0.1`）架构、真机 LVGL 渲染避坑、`TcpSocket` 本机回环桥接协议与热更新调试全指南。
- 👉 **[MODIFICATION_GUIDE.md](./MODIFICATION_GUIDE.md)** — 雷鸟 App 逆向桥接架构细节与 `MOD-01 ~ MOD-11` Smali 注入规范。

<details>
<summary><strong>点击展开：完整项目目录结构与本地单元测试命令</strong></summary>

```text
LovelyRayNeoio/
├── assets/
│   ├── logo.svg                        # 项目矢量 Logo（智能眼镜 + 右上角 AI+ 标签）
│   └── hud-preview.svg                 # 光学绿 HUD 与双引擎架构预览图
├── README.md                           # 项目首页说明、构建安装与速查文档
├── MODIFICATION_GUIDE.md               # 逆向架构细节与注入点技术规范
├── RAPP_DEVELOPMENT_GUIDE.md           # RayNeo Park RApp 与本机桥接开发指南
├── LICENSE                             # AGPLv3 + Commons Clause 开源协议
├── upgrade_apk.bat                     # Windows 拖拽 APK 一键打补丁脚本
├── lovely_lyrics_rapp/                 # RayNeo Park 原生「歌词投屏」RApp (v0.0.1 · 作者 Tokeii)
│   ├── manifest.json                   # RApp 清单 (0.0.1+1, glasses: always, networkHosts 含 127.0.0.1)
│   ├── res/icons/                      # 24 个定制矢量 SVG 图标 + app_icon.svg
│   └── src/
│       ├── lyrics/localBridgeClient.ts # 官方 TcpSocket 本机 127.0.0.1:28765 客户端
│       ├── lyrics/store.ts             # 500ms 毫秒同步、麦克风让权、3 套 HUD 布局与 UTC+8 北京时间
│       ├── lyrics/musicApi.ts          # 网易云 + QQ 音乐双库检索、译名清洗与原版打分
│       ├── scenes/GlassesLyricsScene.ts# 540×220 光学绿 5 层歌词 HUD (8 节点稳定布局) + SLP2 旋钮控播
│       └── scenes/PhoneControlScene.ts # 暗色控制台手机界面（零 Emoji、纯 SVG + SDK 声明）
└── custom_ai_mod/
    ├── patch_apk.py                    # 跨平台自动化解包、编译、MOD-01~MOD-11 注入、D8 校验与签名脚本
    ├── annotations/diffs/              # 自动生成的 MOD-01 ~ MOD-11 Unified Diff 审计补丁记录
    ├── keys/                           # 本地签名证书目录（首次构建自动生成，已加入 .gitignore）
    ├── tools/lib/                      # 内置 baksmali / smali 3.0.9
    ├── stubs/                          # 编译期轻量接口桩（不打包进最终 DEX）
    ├── tests/TestOpenAiClient.java     # 双协议 SSE/JSON、路由、媒体播控、桥接与高德 Key 单元测试
    └── src/com/rayneo/customai/
        ├── CustomAiHooks.java          # 核心调度器：媒体播控 + 歌词 + 哼歌 + 潜台词 + 官方分流 + MOD-11 高德 Key
        ├── LocalMediaBridgeServer.java # 本机回环 127.0.0.1:28765 HTTP/1.1 JSON 桥接服务端
        ├── LyricsTeleprompterBridge.java# 多轨 LRC 解析 & BLE 0x14 提词器毫秒进度同步驱动
        ├── SingAlongLyricsEngine.java  # 哼歌自动识词引擎（0-Token 双库打分 + VPU 防误触 + 慢唱拼窗）
        ├── AlwaysOnShadowAsr.java      # 全天智记待机影子实时转写（0xA3 Opus 分流 + 独立 ASRTask）
        ├── SubtextGalgameEngine.java   # 《极乐迪斯科》潜台词解码 + Galgame 对话选项双通道引擎
        ├── McpSkillManager.java        # MCP (Streamable HTTP JSON-RPC 2.0) + 内置/Webhook/Prompt Skills
        ├── SystemMediaBridge.java      # MediaSession 播控、语音点歌与实时曲目抓取
        ├── OpenAiApiClient.java        # 零依赖双协议流式客户端 + 多轮 Function Calling 闭环
        ├── RayNeoOriginalTtsBridge.java# 原厂 TTSController 播报与防断流看门狗
        ├── CustomAiSettingsDialog.java # 主题解耦暗黑设置面板（含高德 Key & 签名 SHA1 一键复制）
        ├── CustomAiFloatingBadge.java  # 应用内可拖拽 ⚡LLM 实时状态悬浮胶囊
        ├── CustomAiCallLog.java        # 最近 30 笔调用审计日志与耗时诊断
        ├── CustomAiConfig.java         # 配置持久化、JSON 导入导出与本机签名 SHA1 读取
        ├── ConversationMemory.java     # 按会话隔离的多轮上下文记忆
        └── JsonMini.java               # 轻量纯 Java JSON 解析与序列化
```

**运行本地纯 JVM 单元测试**：

```bash
python3 -c "import glob,os,subprocess; st=glob.glob('custom_ai_mod/stubs/**/*.java',recursive=True); sr=glob.glob('custom_ai_mod/src/**/*.java',recursive=True); aj=os.environ['ANDROID_HOME']+'/platforms/android-36/android.jar'; subprocess.run(['javac','-encoding','UTF-8','-source','8','-target','8','-bootclasspath',aj,'-d','build_test']+st+sr,check=True); subprocess.run(['javac','-encoding','UTF-8','-source','8','-target','8','-cp','build_test:'+aj,'-d','build_test','custom_ai_mod/tests/TestOpenAiClient.java'],check=True); subprocess.run(['java','-cp','build_test:'+aj,'TestOpenAiClient'],check=True)"
```

*(Windows 下请将 `-cp` 分隔符 `:` 改为 `;`。)*

</details>

---

## 📜 开源协议与免责声明

> [!CAUTION]
> **严禁收费 · 强制开源（[GNU AGPLv3 + Commons Clause v1.0](./LICENSE)）**
> - **严禁任何形式收费**：禁止出售本项目源码、脚本或修改版 APK；严禁在闲鱼、淘宝、拼多多、付费群、知识星球等任何渠道以「代改费、安装指导费、激活码/卡密、付费下载门槛、硬件捆绑溢价」等任何名义变相牟利。
> - **强制完整开源**：任何基于本项目的修改、二次开发、衍生版本、重新打包分发或云端服务，**必须同样免费完整公开全部源代码与构建脚本**，并保留本协议与原作者署名，严禁闭源二改。

1. 本仓库**仅包含开源补丁脚本与自定义扩展源码**，不包含、不分发任何雷鸟官方 APK、闭源 SDK 或受版权保护的二进制文件。
2. 本项目仅供智能眼镜爱好者进行个人学习、大模型接入实验与系统互操作性研究使用，请勿用于任何商业用途或非法用途。
3. 「雷鸟」「RayNeo」及相关商标归其各自权利人所有。
