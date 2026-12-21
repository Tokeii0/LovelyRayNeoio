import {
  appContext,
  clipboard,
  speechRecognition,
  state,
  storage,
  Toast,
  type Align,
  type Gravity,
  type State,
  type StateAtom,
} from 'rapp'
import {
  buildPlainTextSong,
  createStandbySong,
  displayModeLabel,
  findBestMatchingLineWithScore,
  findLineIndexAtTime,
  formatSubLine,
  formatTimeMs,
  parseMultiTrackLrc,
  type DisplayMode,
  type FontPreset,
  type LyricLine,
  type ParsedSong,
  type SongTrack,
} from './lrcEngine.ts'
import {
  fetchLocalNowPlaying,
  sendLocalMediaControl,
  type LocalMediaControlAction,
  type LocalNowPlayingSnapshot,
} from './localBridgeClient.ts'
import {
  fetchBestLyricsForIdentity,
  fetchLyricsForTrack,
  fetchNetEaseSongById,
  fetchQqSongByMid,
  resolveShortShareLink,
  searchSongs,
} from './musicApi.ts'
import { isMusicShareClipboard, parseClipboardContent } from './shareLinkParser.ts'
import { parseVoiceCommand } from './voiceIntentParser.ts'

export type VocalMicPreference = 'glasses' | 'phone'
export type HudLayoutPreset = 'studio' | 'cinema' | 'pure'

const KEY_DISPLAY_MODE = 'pref_display_mode'
const KEY_FONT_PRESET = 'pref_font_preset'
const KEY_HUD_LAYOUT = 'pref_hud_layout'
const KEY_AUTO_CLIPBOARD = 'pref_auto_clipboard_sync'
const KEY_VOCAL_MIC = 'pref_vocal_mic'

const PILL_ACTIVE_BG = 0x00d49b
const PILL_IDLE_BG = 0x192320
const PILL_ACTIVE_FG = 0x06140f
const PILL_IDLE_FG = 0xc2d4cd

export interface LyricPreviewRow {
  index: number
  timeLabel: string
  text: string
  sub: string
}

function setIfChanged<T extends StateAtom>(target: State<T>, next: T): void {
  if (target.get() !== next) {
    target.set(next)
  }
}

export function formatBeijingTime(nowMs: number, withSeconds = false): string {
  const bj = new Date(nowMs + 8 * 60 * 60 * 1000)
  const hh = String(bj.getUTCHours()).padStart(2, '0')
  const mm = String(bj.getUTCMinutes()).padStart(2, '0')
  if (!withSeconds) return `${hh}:${mm}`
  const ss = String(bj.getUTCSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

class LyricsStore {
  private currentSong: ParsedSong = createStandbySong()
  private currentCandidates: SongTrack[] = []
  private candidateIndex = 0

  private tickTimer: ReturnType<typeof setInterval> | undefined
  private vocalRearmTimer: ReturnType<typeof setTimeout> | undefined
  private bridgePollTimer: ReturnType<typeof setTimeout> | undefined
  private actionFeedbackTimer: ReturnType<typeof setTimeout> | undefined
  private lastTickMs = 0

  // Local RayNeo CustomAI plugin bridge (127.0.0.1:28765) state
  private bridgePollInFlight = false
  private bridgeOnline = false
  private bridgeEnabled = false
  private bridgeNotificationAccess = false
  private bridgeOutputTarget = 'rapp'
  private bridgeTrackActive = false
  private bridgeAppName = ''
  private bridgePlaybackSpeed = 1
  private lastBridgeTrackKey = ''
  private latestBridgeSnapshot: LocalNowPlayingSnapshot | null = null
  private bridgeFetchSeq = 0
  private vocalAutoPausedByBridge = false
  private vocalManualOverrideDuringBridge = false
  private lastGlassesStepControlMs = 0
  private hudActionFeedback = ''

  // Official speechRecognition continuous vocal alignment + voice command state
  private activeAsrSessionId: string | null = null
  private offAsrResult: (() => void) | null = null
  private offAsrState: (() => void) | null = null
  private offAsrError: (() => void) | null = null
  private offSceneVis: (() => void) | null = null
  private lastAsrPartial = ''
  private lastInSongLockMs = 0
  private lastCommandSignature = ''
  private lastCommandAtMs = 0
  private vocalSyncEnabled = true
  private vocalMicPref: VocalMicPreference = 'glasses'
  private isPhoneVisible = true
  private isGlassesVisible = false
  private vocalSessionBusy = false

  // Clipboard share-link sync state
  private lastClipboardChecked = ''
  private autoClipboardEnabled = false

  private initialized = false
  private internalPosMs = 0

  // Beijing Time (UTC+8, diff-gated: HM updates once/min for zero BLE overhead on glasses)
  readonly beijingTimeHM = state(formatBeijingTime(Date.now(), false))
  readonly beijingTimeHMS = state(formatBeijingTime(Date.now(), true))

  // Shared reactive states (Phone + Glasses live-synced with strict diff-gating)
  readonly songTitle = state(this.currentSong.track.title)
  readonly songArtist = state(this.currentSong.track.artist || '等待同步')
  readonly songSourceBadge = state('待机')

  readonly isPlaying = state(false)
  readonly positionMs = state(0)
  readonly offsetMs = state(0)
  readonly durationMs = state(this.currentSong.track.durationMs)
  readonly currentIndex = state(0)

  readonly glassesVisible = state(false)
  readonly glassesStatusBanner = state('等待眼镜端连接')
  readonly glassesIconRes = state('@icons/glasses_off.svg')
  readonly glassesPillBg = state(0x192320)
  readonly glassesPillFg = state(0x9cb3aa)

  readonly bridgeConnected = state(false)
  readonly bridgeSyncedTrack = state(false)
  readonly bridgeStatusBanner = state('正在探测本机插件桥接 (127.0.0.1:28765)…')
  readonly bridgeIconRes = state('@icons/bridge_off.svg')
  readonly bridgeBarTextColor = state(0x9cb3aa)

  readonly hudHintRight = state('旋钮切行 · 单击暂停')
  readonly playerPlayPauseLabel = state('暂停 / 播放')
  readonly playerPlayIconRes = state('@icons/play.svg')
  readonly lyricPlayIconRes = state('@icons/play_light.svg')

  private currentDisplayMode: DisplayMode = 'bilingual'
  private currentFontPreset: FontPreset = 'M'
  private currentHudLayout: HudLayoutPreset = 'studio'
  readonly glassesMainFontSize = state(28)
  readonly glassesSubFontSize = state(19)

  // Reactive Optical HUD layout & visual hierarchy states (zero BLE churn via setIfChanged)
  readonly hudTextAlign: State<Align> = state('start') as State<Align>
  readonly hudTextGravity: State<Gravity> = state('centerStart') as State<Gravity>
  readonly hudBottomAlign: State<Align> = state('start') as State<Align>
  readonly hudAccentW = state(3)
  readonly hudAccentGap = state(12)
  readonly hudAccentOpacity = state(0.95)
  readonly hudDotOpacity = state(0.35)
  readonly hudStateIconRes = state('@icons/music.svg')
  readonly hudTopTitle = state('○ 歌词投屏')
  readonly hudTopRight = state('待机 · 22:00')
  readonly hudProgressLine = state('────────────────────────')
  readonly hudTimeShort = state('待机')
  readonly hudStagePrev = state('')
  readonly hudStageLine3 = state('因官方SDK限制暂无法自动同步音频')
  readonly hudStageLine4 = state('可尝试分享音乐链接投屏歌词')
  readonly hudBottomLeft = state('v0.0.1 · 作者 Tokeii')
  readonly hudBottomRight = state('待机')
  readonly hudBottomOpacity = state(1)
  readonly hudBottomLeftOpacity = state(0.38)

  // Segmented Mode, Layout & Font reactive highlight states
  readonly modeBgBilingual = state(PILL_ACTIVE_BG)
  readonly modeFgBilingual = state(PILL_ACTIVE_FG)
  readonly modeBgRomaji = state(PILL_IDLE_BG)
  readonly modeFgRomaji = state(PILL_IDLE_FG)
  readonly modeBgTrilingual = state(PILL_IDLE_BG)
  readonly modeFgTrilingual = state(PILL_IDLE_FG)
  readonly modeBgOriginal = state(PILL_IDLE_BG)
  readonly modeFgOriginal = state(PILL_IDLE_FG)

  readonly layoutBgStudio = state(PILL_ACTIVE_BG)
  readonly layoutFgStudio = state(PILL_ACTIVE_FG)
  readonly layoutBgCinema = state(PILL_IDLE_BG)
  readonly layoutFgCinema = state(PILL_IDLE_FG)
  readonly layoutBgPure = state(PILL_IDLE_BG)
  readonly layoutFgPure = state(PILL_IDLE_FG)

  readonly fontBgS = state(PILL_IDLE_BG)
  readonly fontFgS = state(PILL_IDLE_FG)
  readonly fontBgM = state(PILL_ACTIVE_BG)
  readonly fontFgM = state(PILL_ACTIVE_FG)
  readonly fontBgL = state(PILL_IDLE_BG)
  readonly fontFgL = state(PILL_IDLE_FG)

  // Derived Glasses HUD states (strictly clean text, zero emoji for sharp monochrome rendering)
  readonly hudHeaderLeft = state('')
  readonly hudHeaderRight = state('')
  readonly hudPrevLine = state('')
  readonly hudMainLine = state('')
  readonly hudSubLine = state('')
  readonly hudNextLine = state('')
  readonly hudProgress = state(0)
  readonly hudStatusText = state('听唱待命')
  readonly playPauseLabel = state('播放')
  readonly offsetLabel = state('偏移 0.0s')
  readonly modeLabel = state('双语')
  readonly versionButtonLabel = state('换版本')

  // Vocal Sync + Voice Command UI states
  readonly isAsrActive = state(false)
  readonly micIconRes = state('@icons/mic_on.svg')
  readonly vocalToggleLabel = state('听唱对齐：开')
  readonly vocalMicLabel = state('优先眼镜麦')
  readonly vocalLiveStatus = state('说「我正在听+歌名」自动搜歌，跟唱自动对齐歌词')
  readonly asrLiveText = state('')

  // Clipboard share-link sync UI states
  readonly autoClipboardLabel = state('切回自动识链：关')

  // Phone search / preview states
  readonly searchQuery = state('')
  readonly isSearching = state(false)
  readonly searchStatus = state('输入歌名或歌手，支持网易云与 QQ 音乐双曲库')
  readonly searchResults = state<SongTrack>([])
  readonly lyricPreviewRows = state<LyricPreviewRow>([])

  async init(): Promise<void> {
    if (this.initialized) return
    this.initialized = true

    try {
      const savedMode = await storage.get<string>(KEY_DISPLAY_MODE)
      if (
        savedMode === 'bilingual' ||
        savedMode === 'romaji' ||
        savedMode === 'trilingual' ||
        savedMode === 'original'
      ) {
        this.currentDisplayMode = savedMode
      }
      const savedFont = await storage.get<string>(KEY_FONT_PRESET)
      if (savedFont === 'S' || savedFont === 'M' || savedFont === 'L') {
        this.currentFontPreset = savedFont
      }
      const savedLayout = await storage.get<string>(KEY_HUD_LAYOUT)
      if (savedLayout === 'studio' || savedLayout === 'cinema' || savedLayout === 'pure') {
        this.currentHudLayout = savedLayout
      }
      this.syncHudTypographyAndLayout()
      const savedAutoClip = await storage.get<boolean>(KEY_AUTO_CLIPBOARD)
      if (typeof savedAutoClip === 'boolean') {
        this.autoClipboardEnabled = savedAutoClip
      }
      const savedMic = await storage.get<string>(KEY_VOCAL_MIC)
      if (savedMic === 'glasses' || savedMic === 'phone') {
        this.vocalMicPref = savedMic
      }
    } catch {
      // storage optional
    }

    this.refreshOptionLabels()
    this.refreshModeAndFontPills()
    this.watchSceneVisibility()
    this.applySongAtPosition(this.currentSong, 0, false)
    this.startTicker()
  }

  async startDefaultVocalSyncIfReady(): Promise<void> {
    this.isGlassesVisible = appContext.isSceneVisible('glasses')
    this.isPhoneVisible = appContext.isSceneVisible('phone')
    this.updateGlassesVisibility(this.isGlassesVisible)
    await this.pollLocalBridgeOnce(true)
    this.scheduleNextBridgePoll()
    if (this.vocalSyncEnabled && (this.isGlassesVisible || this.isPhoneVisible)) {
      this.scheduleVocalStart(400)
    }
  }

  private refreshOptionLabels(): void {
    setIfChanged(
      this.vocalToggleLabel,
      this.vocalSyncEnabled ? '听唱对齐：开' : '听唱对齐：关',
    )
    setIfChanged(
      this.micIconRes,
      this.vocalSyncEnabled ? '@icons/mic_on.svg' : '@icons/mic_off.svg',
    )
    setIfChanged(
      this.vocalMicLabel,
      this.vocalMicPref === 'phone' ? '手机麦克风' : '优先眼镜麦',
    )
    setIfChanged(
      this.autoClipboardLabel,
      this.autoClipboardEnabled ? '切回识链：开' : '切回识链：关',
    )
    const count = this.currentCandidates.length
    setIfChanged(
      this.versionButtonLabel,
      count > 1 ? `换版本 ${this.candidateIndex + 1}/${count}` : '换版本',
    )
  }

  private refreshModeAndFontPills(): void {
    const m = this.currentDisplayMode
    setIfChanged(this.modeBgBilingual, m === 'bilingual' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.modeFgBilingual, m === 'bilingual' ? PILL_ACTIVE_FG : PILL_IDLE_FG)
    setIfChanged(this.modeBgRomaji, m === 'romaji' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.modeFgRomaji, m === 'romaji' ? PILL_ACTIVE_FG : PILL_IDLE_FG)
    setIfChanged(this.modeBgTrilingual, m === 'trilingual' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.modeFgTrilingual, m === 'trilingual' ? PILL_ACTIVE_FG : PILL_IDLE_FG)
    setIfChanged(this.modeBgOriginal, m === 'original' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.modeFgOriginal, m === 'original' ? PILL_ACTIVE_FG : PILL_IDLE_FG)

    const f = this.currentFontPreset
    setIfChanged(this.fontBgS, f === 'S' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.fontFgS, f === 'S' ? PILL_ACTIVE_FG : PILL_IDLE_FG)
    setIfChanged(this.fontBgM, f === 'M' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.fontFgM, f === 'M' ? PILL_ACTIVE_FG : PILL_IDLE_FG)
    setIfChanged(this.fontBgL, f === 'L' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.fontFgL, f === 'L' ? PILL_ACTIVE_FG : PILL_IDLE_FG)

    const l = this.currentHudLayout
    setIfChanged(this.layoutBgStudio, l === 'studio' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.layoutFgStudio, l === 'studio' ? PILL_ACTIVE_FG : PILL_IDLE_FG)
    setIfChanged(this.layoutBgCinema, l === 'cinema' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.layoutFgCinema, l === 'cinema' ? PILL_ACTIVE_FG : PILL_IDLE_FG)
    setIfChanged(this.layoutBgPure, l === 'pure' ? PILL_ACTIVE_BG : PILL_IDLE_BG)
    setIfChanged(this.layoutFgPure, l === 'pure' ? PILL_ACTIVE_FG : PILL_IDLE_FG)
  }

  private syncHudTypographyAndLayout(): void {
    const isStudio = this.currentHudLayout === 'studio'
    const isPure = this.currentHudLayout === 'pure'
    const baseMain = this.currentFontPreset === 'S' ? 22 : this.currentFontPreset === 'L' ? 30 : 26
    const baseSub = this.currentFontPreset === 'S' ? 18 : this.currentFontPreset === 'L' ? 20 : 18

    setIfChanged(this.glassesMainFontSize, isPure ? baseMain + 4 : baseMain)
    setIfChanged(this.glassesSubFontSize, baseSub)
    setIfChanged(this.hudTextAlign, isStudio ? 'start' : 'center')
    setIfChanged(this.hudTextGravity, isStudio ? 'centerStart' : 'center')
    setIfChanged(this.hudBottomAlign, isStudio ? 'start' : 'center')
    setIfChanged(this.hudAccentW, isStudio ? 3 : 1)
    setIfChanged(this.hudAccentGap, isStudio ? 12 : 1)
  }

  private shortAppBadge(name: string): string {
    const clean = name.trim()
    if (!clean) return '音乐'
    if (clean.includes('网易云')) return '网易云'
    if (clean.toUpperCase().includes('QQ')) return 'QQ音乐'
    if (clean.includes('汽水')) return '汽水'
    if (clean.includes('酷狗')) return '酷狗'
    if (clean.includes('酷我')) return '酷我'
    if (clean.includes('Apple')) return 'Apple'
    return clean.length > 5 ? clean.slice(0, 5) : clean
  }

  watchSceneVisibility(): void {
    this.isGlassesVisible = appContext.isSceneVisible('glasses')
    this.isPhoneVisible = appContext.isSceneVisible('phone')
    this.updateGlassesVisibility(this.isGlassesVisible)
    if (this.offSceneVis) return

    this.offSceneVis = appContext.onSceneVisibilityChanged(({ target, visible }) => {
      console.log(`[LovelyLyrics] scene visibility target=${target} visible=${visible}`)
      if (target === 'glasses') {
        this.isGlassesVisible = visible
        this.updateGlassesVisibility(visible)
      } else if (target === 'phone') {
        this.isPhoneVisible = visible
        if (visible && this.autoClipboardEnabled) {
          void this.loadFromClipboard(true)
        }
      }

      const anyVisible = this.isGlassesVisible || this.isPhoneVisible
      if (!anyVisible) {
        this.stopVocalAsrSession(false)
        this.stopLocalBridgePolling()
      } else {
        this.scheduleNextBridgePoll(120)
        if (this.vocalSyncEnabled && !this.isAsrActive.get()) {
          this.scheduleVocalStart(500)
        }
      }
    })
  }

  updateGlassesVisibility(visible: boolean, detail?: string): void {
    setIfChanged(this.glassesVisible, visible)
    setIfChanged(this.glassesIconRes, visible ? '@icons/glasses_on.svg' : '@icons/glasses_off.svg')
    setIfChanged(this.glassesPillBg, visible ? 0x0e2a21 : 0x1e2220)
    setIfChanged(this.glassesPillFg, visible ? 0x00d49b : 0x9cb3aa)
    if (detail) {
      setIfChanged(this.glassesStatusBanner, detail)
    } else if (visible) {
      setIfChanged(this.glassesStatusBanner, '眼镜 HUD 已投屏')
    } else {
      setIfChanged(this.glassesStatusBanner, '眼镜屏幕未亮起')
    }
  }

  dispose(): void {
    if (this.tickTimer !== undefined) {
      clearInterval(this.tickTimer)
      this.tickTimer = undefined
    }
    if (this.vocalRearmTimer !== undefined) {
      clearTimeout(this.vocalRearmTimer)
      this.vocalRearmTimer = undefined
    }
    if (this.actionFeedbackTimer !== undefined) {
      clearTimeout(this.actionFeedbackTimer)
      this.actionFeedbackTimer = undefined
    }
    this.stopLocalBridgePolling()
    this.stopVocalAsrSession(false)
    this.offSceneVis?.()
    this.offSceneVis = null
  }

  private startTicker(): void {
    if (this.tickTimer !== undefined) return
    this.lastTickMs = Date.now()
    this.tickTimer = setInterval(() => {
      const now = Date.now()
      const dt = Math.min(1000, Math.max(0, now - this.lastTickMs))
      this.lastTickMs = now

      // Keep Beijing Time (UTC+8) continuously accurate even when paused/standby
      setIfChanged(this.beijingTimeHMS, formatBeijingTime(now, true))
      const prevHm = this.beijingTimeHM.get()
      const nextHm = formatBeijingTime(now, false)
      if (prevHm !== nextHm) {
        this.beijingTimeHM.set(nextHm)
        this.refreshHud()
      }

      if (!this.isPlaying.get() || this.currentSong.track.source === 'standby') return

      const dur = this.durationMs.get()
      const speed = this.isBridgeLiveSynced() ? this.bridgePlaybackSpeed : 1
      let nextPos = this.internalPosMs + dt * speed
      if (nextPos >= dur) {
        nextPos = dur
        if (!this.isBridgeLiveSynced()) {
          setIfChanged(this.isPlaying, false)
          setIfChanged(this.playPauseLabel, '播放')
          setIfChanged(this.lyricPlayIconRes, '@icons/play_light.svg')
          setIfChanged(this.hudStatusText, '本曲已播完')
        }
      }
      this.internalPosMs = nextPos
      this.refreshHud()
    }, 250)
  }

  private sourceLabel(src: SongTrack['source']): string {
    switch (src) {
      case 'netease': return '网易云'
      case 'qq': return 'QQ音乐'
      case 'clipboard': return '剪贴板'
      case 'standby': return '待机'
      default: return '本地'
    }
  }

  private showBriefHudFeedback(text: string, durationMs = 1300): void {
    this.hudActionFeedback = text
    if (this.actionFeedbackTimer !== undefined) {
      clearTimeout(this.actionFeedbackTimer)
    }
    this.actionFeedbackTimer = setTimeout(() => {
      this.actionFeedbackTimer = undefined
      this.hudActionFeedback = ''
      this.refreshHud()
    }, durationMs)
    this.refreshHud()
  }

  applySong(parsed: ParsedSong, startLineIndex = 0, autoPlay = true): void {
    const safeIdx = Math.max(0, Math.min(startLineIndex, Math.max(0, parsed.lines.length - 1)))
    const startMs = parsed.lines[safeIdx]?.timeMs ?? 0
    this.applySongAtPosition(parsed, startMs, autoPlay)
  }

  applySongAtPosition(parsed: ParsedSong, positionMs: number, autoPlay = true): void {
    this.currentSong = parsed
    const isStandby = parsed.track.source === 'standby'
    const safePos = Math.max(0, Math.min(positionMs, parsed.track.durationMs))
    const idx = findLineIndexAtTime(parsed.lines, safePos)
    this.internalPosMs = safePos
    this.lastTickMs = Date.now()
    this.lastInSongLockMs = 0

    setIfChanged(this.songTitle, parsed.track.title)
    setIfChanged(this.songArtist, parsed.track.artist || (isStandby ? '等待播放器或搜歌' : '未知歌手'))
    setIfChanged(this.songSourceBadge, this.sourceLabel(parsed.track.source))
    setIfChanged(this.durationMs, parsed.track.durationMs)
    setIfChanged(this.offsetMs, 0)
    setIfChanged(this.offsetLabel, '偏移 0.0s')
    setIfChanged(this.positionMs, Math.floor(safePos / 1000) * 1000)
    setIfChanged(this.currentIndex, idx)
    const shouldPlay = !isStandby && autoPlay
    setIfChanged(this.isPlaying, shouldPlay)
    setIfChanged(this.playPauseLabel, shouldPlay ? '暂停' : '播放')
    setIfChanged(this.lyricPlayIconRes, shouldPlay ? '@icons/pause_light.svg' : '@icons/play_light.svg')

    const preview: LyricPreviewRow[] = isStandby
      ? []
      : parsed.lines.map((l, i) => ({
          index: i,
          timeLabel: formatTimeMs(l.timeMs),
          text: l.orig,
          sub: l.trans || l.romaji || '',
        }))
    this.lyricPreviewRows.set(preview)
    this.refreshOptionLabels()
    this.refreshHud()
  }

  refreshHud(): void {
    const lines = this.currentSong.lines
    const isStandby = this.currentSong.track.source === 'standby'
    const pos = this.internalPosMs
    const effectivePos = Math.max(0, pos + this.offsetMs.get())
    const dur = Math.max(1, this.durationMs.get())
    const idx = findLineIndexAtTime(lines, effectivePos)
    setIfChanged(this.currentIndex, idx)

    const mode = this.currentDisplayMode
    const prev: LyricLine | undefined = idx > 0 ? lines[idx - 1] : undefined
    const curr: LyricLine | undefined = lines[idx]
    const next1: LyricLine | undefined = idx + 1 < lines.length ? lines[idx + 1] : undefined
    const next2: LyricLine | undefined = idx + 2 < lines.length ? lines[idx + 2] : undefined
    const next3: LyricLine | undefined = idx + 3 < lines.length ? lines[idx + 3] : undefined

    const title = this.currentSong.track.title
    const artist = this.currentSong.track.artist
    const headerTitle = isStandby ? title : artist ? `${title} · ${artist}` : title
    setIfChanged(this.hudHeaderLeft, headerTitle)
    setIfChanged(
      this.hudHeaderRight,
      isStandby
        ? this.bridgeOnline && this.bridgeEnabled
          ? '插件直连'
          : this.vocalSyncEnabled
            ? '听唱就绪'
            : '待机中'
        : `${formatTimeMs(pos)}/${formatTimeMs(dur)}`,
    )
    setIfChanged(this.modeLabel, displayModeLabel(mode))

    setIfChanged(
      this.hudHintRight,
      this.isBridgeLiveSynced()
        ? this.isPlaying.get()
          ? '旋钮切歌 · 单击暂停'
          : '旋钮切歌 · 单击播放'
        : '旋钮切行 · 单击暂停',
    )

    const subText = isStandby ? (curr?.trans ?? '') : formatSubLine(curr, mode)
    setIfChanged(this.hudPrevLine, prev ? prev.orig : '')
    setIfChanged(this.hudMainLine, curr ? curr.orig : '等待投屏歌词')
    setIfChanged(this.hudSubLine, subText)
    setIfChanged(
      this.hudNextLine,
      isStandby ? (curr?.romaji ?? '') : next1 ? `▸ ${next1.orig}` : '',
    )

    const pct = isStandby ? 0 : Math.max(0, Math.min(100, Math.round((pos / dur) * 100)))
    setIfChanged(this.hudProgress, pct)

    const secRoundedPos = Math.floor(pos / 1000) * 1000
    setIfChanged(this.positionMs, secRoundedPos)

    // Optical HUD play-state beacon, progress rail, 4-line multi-tier stage & bottom look-ahead
    const playingNow = this.isPlaying.get()
    setIfChanged(
      this.hudStateIconRes,
      isStandby
        ? '@icons/music.svg'
        : playingNow
          ? '@icons/pause_light.svg'
          : '@icons/play_light.svg',
    )
    setIfChanged(this.hudDotOpacity, isStandby ? 0.35 : playingNow ? 0.95 : 0.25)
    const statusGlyph = isStandby ? '○' : playingNow ? '●' : '❚❚'
    setIfChanged(this.hudTopTitle, `${statusGlyph} ${headerTitle}`)

    const isPure = this.currentHudLayout === 'pure'
    const isCinema = this.currentHudLayout === 'cinema'
    if (isPure || isCinema) {
      setIfChanged(this.hudProgressLine, '')
    } else if (isStandby) {
      setIfChanged(this.hudProgressLine, '────────────────────────')
    } else {
      const segs = 24
      const filled = Math.max(0, Math.min(segs, Math.round((pct / 100) * segs)))
      setIfChanged(
        this.hudProgressLine,
        `${'━'.repeat(filled)}${'─'.repeat(segs - filled)}`,
      )
    }

    // Smart 4-line stage assignment (auto-promotes upcoming lines when song has no translation/romaji!)
    let bottomAhead = ''
    if (isStandby) {
      setIfChanged(this.hudStagePrev, '')
      setIfChanged(this.hudStageLine3, curr?.trans ?? '')
      setIfChanged(this.hudStageLine4, curr?.romaji ?? '')
    } else if (isPure) {
      // Pure Focus: ultra-clean 2 lines (hero main + sub or next)
      setIfChanged(this.hudStagePrev, '')
      setIfChanged(this.hudStageLine3, subText || (next1 ? next1.orig : ''))
      setIfChanged(this.hudStageLine4, '')
    } else if (isCinema) {
      // Cinema 3-line: no prev line, spacious hero + sub/next + upcoming
      setIfChanged(this.hudStagePrev, '')
      if (subText) {
        setIfChanged(this.hudStageLine3, subText)
        setIfChanged(this.hudStageLine4, next1 ? next1.orig : '')
        bottomAhead = next2 ? `▸ ${next2.orig}` : ''
      } else {
        setIfChanged(this.hudStageLine3, next1 ? next1.orig : '')
        setIfChanged(this.hudStageLine4, next2 ? next2.orig : '')
        bottomAhead = next3 ? `▸ ${next3.orig}` : ''
      }
    } else {
      // Studio Rich 4-Line (default): Prev + HERO MAIN + Sub/Next1 + Next1/Next2 (+ bottom look-ahead!)
      setIfChanged(this.hudStagePrev, prev ? prev.orig : '')
      if (subText) {
        setIfChanged(this.hudStageLine3, subText)
        setIfChanged(this.hudStageLine4, next1 ? next1.orig : '')
        bottomAhead = next2 ? `▸ ${next2.orig}` : ''
      } else {
        setIfChanged(this.hudStageLine3, next1 ? next1.orig : '')
        setIfChanged(this.hudStageLine4, next2 ? next2.orig : '')
        bottomAhead = next3 ? `▸ ${next3.orig}` : ''
      }
    }

    setIfChanged(
      this.hudAccentOpacity,
      this.currentHudLayout !== 'studio' ? 0 : isStandby ? 0.45 : playingNow ? 0.95 : 0.35,
    )
    const timeShort = isStandby
      ? this.bridgeOnline && this.bridgeEnabled
        ? '插件直连'
        : '待机'
      : `${formatTimeMs(pos)}/${formatTimeMs(dur)}`
    setIfChanged(this.hudTimeShort, timeShort)
    setIfChanged(this.hudTopRight, `${timeShort} · ${this.beijingTimeHM.get()}`)

    const partial = this.asrLiveText.get()
    const offMs = this.offsetMs.get()
    const offTag = offMs === 0 ? '' : ` ${offMs > 0 ? '+' : ''}${(offMs / 1000).toFixed(1)}s`
    const badge = this.isBridgeLiveSynced()
      ? this.shortAppBadge(this.bridgeAppName)
      : isStandby
        ? this.bridgeOnline && this.bridgeEnabled
          ? '就绪'
          : '待机'
        : this.sourceLabel(this.currentSong.track.source)

    if (this.hudActionFeedback) {
      setIfChanged(this.hudStatusText, this.hudActionFeedback)
      setIfChanged(this.hudBottomLeft, `▸ ${this.hudActionFeedback}`)
      setIfChanged(this.hudBottomRight, badge)
      setIfChanged(this.hudBottomLeftOpacity, 0.85)
      setIfChanged(this.hudBottomOpacity, 1)
    } else if (this.isAsrActive.get() && partial) {
      setIfChanged(this.hudStatusText, `听唱：${partial}`)
      setIfChanged(this.hudBottomLeft, `听唱：${partial}`)
      setIfChanged(this.hudBottomRight, '听唱')
      setIfChanged(this.hudBottomLeftOpacity, 0.72)
      setIfChanged(this.hudBottomOpacity, 1)
    } else if (isStandby) {
      const standbyHint =
        this.bridgeOnline && this.bridgeEnabled
          ? this.bridgeNotificationAccess
            ? '播歌即同步 · 旋钮切歌 · 单击暂停'
            : '请在手机开启雷鸟通知使用权'
          : this.bridgeOnline && !this.bridgeEnabled
            ? '插件当前在旧提词板模式'
            : 'v0.0.1 · 作者 Tokeii · 可分享链接投屏'
      setIfChanged(this.hudStatusText, standbyHint)
      setIfChanged(this.hudBottomLeft, standbyHint)
      setIfChanged(this.hudBottomRight, badge)
      setIfChanged(this.hudBottomLeftOpacity, 0.48)
      setIfChanged(this.hudBottomOpacity, 1)
    } else if (!playingNow) {
      setIfChanged(this.hudStatusText, `${badge} · 已暂停`)
      setIfChanged(this.hudBottomLeft, '❚❚ 已暂停 · 单击旋钮继续')
      setIfChanged(this.hudBottomRight, badge)
      setIfChanged(this.hudBottomLeftOpacity, 0.62)
      setIfChanged(this.hudBottomOpacity, 1)
    } else {
      setIfChanged(this.hudStatusText, `${badge} · ${displayModeLabel(mode)}${offTag}`)
      setIfChanged(this.hudBottomLeft, isPure ? '' : bottomAhead)
      setIfChanged(this.hudBottomRight, isPure ? '' : offTag ? `${badge}${offTag}` : badge)
      setIfChanged(this.hudBottomLeftOpacity, 0.34)
      setIfChanged(this.hudBottomOpacity, isPure ? 0 : 1)
    }
  }

  getSummaryStatus(): {
    title: string
    artist: string
    source: string
    playing: boolean
    positionSec: number
    currentLine: string
    mode: DisplayMode
    vocalSyncEnabled: boolean
    candidateCount: number
    bridgeOnline: boolean
    bridgeEnabled: boolean
    bridgeAppName: string
    beijingTime: string
  } {
    const idx = this.currentIndex.get()
    return {
      title: this.currentSong.track.title,
      artist: this.currentSong.track.artist,
      source: this.sourceLabel(this.currentSong.track.source),
      playing: this.isPlaying.get(),
      positionSec: Math.round(this.internalPosMs / 1000),
      currentLine: this.currentSong.lines[idx]?.orig ?? '',
      mode: this.currentDisplayMode,
      vocalSyncEnabled: this.vocalSyncEnabled,
      candidateCount: this.currentCandidates.length,
      bridgeOnline: this.bridgeOnline,
      bridgeEnabled: this.bridgeEnabled,
      bridgeAppName: this.bridgeAppName,
      beijingTime: this.beijingTimeHMS.get(),
    }
  }

  isBridgeLiveSynced(): boolean {
    return this.bridgeOnline && this.bridgeEnabled && this.bridgeTrackActive
  }

  refreshLocalBridgeNow(): void {
    Toast.show('正在刷新插件桥接…', { durationMs: 1000, replace: true })
    void this.pollLocalBridgeOnce(false)
  }

  handleGlassesConfirm(): void {
    if (this.isBridgeLiveSynced()) {
      void this.sendPlayerControl('toggle')
      return
    }
    this.togglePlayPause()
    this.showBriefHudFeedback(this.isPlaying.get() ? '继续滚动' : '已暂停')
  }

  handleGlassesStep(delta: number): void {
    if (this.isBridgeLiveSynced()) {
      const now = Date.now()
      if (now - this.lastGlassesStepControlMs < 320) return
      this.lastGlassesStepControlMs = now
      void this.sendPlayerControl(delta > 0 ? 'next' : 'prev')
      return
    }
    this.stepLine(delta)
    this.showBriefHudFeedback(delta > 0 ? '下一句' : '上一句', 800)
  }

  async sendPlayerControl(action: LocalMediaControlAction): Promise<boolean> {
    if (!this.bridgeOnline || !this.bridgeEnabled) {
      Toast.show('本机插件桥接未就绪', { durationMs: 1400, replace: true })
      return false
    }
    const hudMsgMap: Record<LocalMediaControlAction, string> = {
      next: '切换下一首…',
      prev: '切换上一首…',
      pause: '已暂停音乐',
      play: '继续播放音乐',
      toggle: this.isPlaying.get() ? '已暂停音乐' : '继续播放音乐',
    }
    this.showBriefHudFeedback(hudMsgMap[action], 1400)
    Toast.show(hudMsgMap[action], { durationMs: 1100, replace: true })
    const res = await sendLocalMediaControl(action)
    if (!res.ok) {
      Toast.show(`控播失败：${res.error ?? '未知错误'}`, { durationMs: 1600, replace: true })
      return false
    }
    await this.pollLocalBridgeOnce(false)
    return true
  }

  private stopLocalBridgePolling(): void {
    if (this.bridgePollTimer !== undefined) {
      clearTimeout(this.bridgePollTimer)
      this.bridgePollTimer = undefined
    }
  }

  private scheduleNextBridgePoll(overrideMs?: number): void {
    this.stopLocalBridgePolling()
    if (!this.isGlassesVisible && !this.isPhoneVisible) return
    const delayMs = overrideMs ?? (this.bridgeOnline ? 500 : 4000)
    this.bridgePollTimer = setTimeout(() => {
      this.bridgePollTimer = undefined
      void this.pollLocalBridgeOnce(false).finally(() => {
        this.scheduleNextBridgePoll()
      })
    }, delayMs)
  }

  private async pollLocalBridgeOnce(isStartupProbe: boolean): Promise<void> {
    if (this.bridgePollInFlight) return
    this.bridgePollInFlight = true
    try {
      const snap = await fetchLocalNowPlaying()
      if (!snap || !snap.ok) {
        this.handleBridgeOffline(isStartupProbe)
        return
      }
      this.latestBridgeSnapshot = snap
      this.bridgeOnline = true
      this.bridgeEnabled = snap.bridgeEnabled
      this.bridgeNotificationAccess = snap.notificationAccess
      this.bridgeOutputTarget = snap.outputTarget
      setIfChanged(this.bridgeConnected, true)

      // Smart mic handoff: auto-pause continuous mic when plugin bridge is enabled
      if (snap.bridgeEnabled) {
        if (!this.vocalManualOverrideDuringBridge && this.vocalSyncEnabled) {
          this.vocalSyncEnabled = false
          this.vocalAutoPausedByBridge = true
          this.stopVocalAsrSession(false)
          this.refreshOptionLabels()
          setIfChanged(
            this.vocalLiveStatus,
            '插件毫秒同步运行中，已自动静音麦克风省电（可手动开启）',
          )
        }
      } else if (this.vocalAutoPausedByBridge) {
        this.vocalAutoPausedByBridge = false
        this.vocalSyncEnabled = true
        this.refreshOptionLabels()
        setIfChanged(
          this.vocalLiveStatus,
          '插件已切至旧提词板通道，已自动恢复本地听唱对齐',
        )
        if (!isStartupProbe && (this.isGlassesVisible || this.isPhoneVisible)) {
          this.scheduleVocalStart(500)
        }
      }

      if (!snap.bridgeEnabled) {
        this.bridgeTrackActive = false
        this.lastBridgeTrackKey = ''
        setIfChanged(this.bridgeSyncedTrack, false)
        setIfChanged(this.bridgeIconRes, '@icons/bridge_warn.svg')
        setIfChanged(this.bridgeBarTextColor, 0xf0a54b)
        setIfChanged(
          this.bridgeStatusBanner,
          '插件当前为「旧提词板通道」，请在雷鸟插件设置切回 RApp 原生 HUD',
        )
        this.refreshHud()
        return
      }

      if (!snap.notificationAccess) {
        this.bridgeTrackActive = false
        this.lastBridgeTrackKey = ''
        setIfChanged(this.bridgeSyncedTrack, false)
        setIfChanged(this.bridgeIconRes, '@icons/bridge_warn.svg')
        setIfChanged(this.bridgeBarTextColor, 0xf0a54b)
        setIfChanged(
          this.bridgeStatusBanner,
          '插件桥接已连通，但手机未开启雷鸟「通知使用权」',
        )
        this.refreshHud()
        return
      }

      const title = snap.title.trim()
      const artist = snap.artist.trim()
      if (!snap.active || !title) {
        this.bridgeTrackActive = false
        this.lastBridgeTrackKey = ''
        setIfChanged(this.bridgeSyncedTrack, false)
        setIfChanged(this.bridgeIconRes, '@icons/bridge_on.svg')
        setIfChanged(this.bridgeBarTextColor, 0x00d49b)
        setIfChanged(
          this.bridgeStatusBanner,
          '插件桥接已就绪 · 打开网易云 / QQ音乐播放即自动同步',
        )
        setIfChanged(this.playerPlayPauseLabel, '继续播放')
        setIfChanged(this.playerPlayIconRes, '@icons/play.svg')
        this.refreshHud()
        return
      }

      this.bridgeTrackActive = true
      this.bridgeAppName = snap.appName || '系统播放器'
      this.bridgePlaybackSpeed = snap.playbackSpeed > 0 ? snap.playbackSpeed : 1
      setIfChanged(this.bridgeSyncedTrack, true)
      setIfChanged(this.bridgeIconRes, '@icons/bridge_on.svg')
      setIfChanged(this.bridgeBarTextColor, 0xebf3f0)
      setIfChanged(this.playerPlayPauseLabel, snap.playing ? '暂停音乐' : '继续播放')
      setIfChanged(this.playerPlayIconRes, snap.playing ? '@icons/pause.svg' : '@icons/play.svg')
      setIfChanged(
        this.bridgeStatusBanner,
        `${this.bridgeAppName} · ${snap.playing ? '播放中' : '已暂停'} · ${title}${artist ? ` - ${artist}` : ''}`,
      )

      const trackKey = `${snap.packageName}|${title}|${artist}`
      if (trackKey !== this.lastBridgeTrackKey) {
        this.lastBridgeTrackKey = trackKey
        void this.syncBridgeTrackLyrics(snap, trackKey)
        return
      }

      // Same track: sync play/pause and smoothly correct millisecond drift
      if (this.isPlaying.get() !== snap.playing) {
        setIfChanged(this.isPlaying, snap.playing)
        setIfChanged(this.playPauseLabel, snap.playing ? '暂停' : '播放')
        setIfChanged(
          this.lyricPlayIconRes,
          snap.playing ? '@icons/pause_light.svg' : '@icons/play_light.svg',
        )
      }
      if (snap.durationMs > 1000 && this.durationMs.get() < 5000) {
        setIfChanged(this.durationMs, snap.durationMs)
      }
      const drift = Math.abs(this.internalPosMs - snap.positionMs)
      const threshold = snap.playing ? 650 : 250
      if (drift > threshold) {
        this.internalPosMs = Math.max(
          0,
          Math.min(snap.positionMs, Math.max(snap.durationMs, this.durationMs.get())),
        )
      }
      this.lastTickMs = Date.now()
      this.refreshHud()
    } finally {
      this.bridgePollInFlight = false
    }
  }

  private handleBridgeOffline(isStartupProbe: boolean): void {
    const wasOnline = this.bridgeOnline
    this.bridgeOnline = false
    this.bridgeEnabled = false
    this.bridgeTrackActive = false
    this.bridgePlaybackSpeed = 1
    this.latestBridgeSnapshot = null
    setIfChanged(this.bridgeConnected, false)
    setIfChanged(this.bridgeSyncedTrack, false)
    setIfChanged(this.bridgeIconRes, '@icons/bridge_off.svg')
    setIfChanged(this.bridgeBarTextColor, 0x8fa39b)
    setIfChanged(
      this.bridgeStatusBanner,
      '未检测到本机同步插件 · 点击重试（可分享音乐链接投屏）',
    )
    if (this.vocalAutoPausedByBridge) {
      this.vocalAutoPausedByBridge = false
      this.vocalSyncEnabled = true
      this.refreshOptionLabels()
      setIfChanged(
        this.vocalLiveStatus,
        '本机桥接已断开，已自动恢复听唱对齐',
      )
      if (!isStartupProbe && (this.isGlassesVisible || this.isPhoneVisible)) {
        this.scheduleVocalStart(600)
      }
    }
    if (wasOnline || isStartupProbe) {
      this.refreshHud()
    }
  }

  private async syncBridgeTrackLyrics(
    snap: LocalNowPlayingSnapshot,
    trackKey: string,
  ): Promise<void> {
    const seq = ++this.bridgeFetchSeq
    const fetchStartedAt = Date.now()
    const title = snap.title.trim()
    const artist = snap.artist.trim()
    const appLabel = snap.appName || '系统播放器'

    const loadingSong: ParsedSong = {
      track: {
        id: `bridge:${trackKey}`,
        title,
        artist: artist || appLabel,
        album: snap.album,
        durationMs: snap.durationMs > 0 ? snap.durationMs : 240000,
        source: snap.packageName.includes('qqmusic') ? 'qq' : 'netease',
      },
      lines: [
        {
          timeMs: 0,
          orig: `正在同步《${title}》歌词…`,
          trans: artist ? `${artist} · ${appLabel}` : appLabel,
          romaji: '',
        },
      ],
      isPlainText: true,
    }
    this.applySongAtPosition(loadingSong, snap.positionMs, snap.playing)
    setIfChanged(this.songSourceBadge, appLabel)
    setIfChanged(this.searchStatus, `检测到 ${appLabel} 播放《${title}》，正在匹配滚动歌词…`)

    try {
      const { parsed, candidates } = await fetchBestLyricsForIdentity({
        title,
        artist,
        album: snap.album,
        durationMs: snap.durationMs > 0 ? snap.durationMs : undefined,
        neteaseId: snap.hintSongId || undefined,
        qqMid: snap.hintSongMid || undefined,
      })
      if (seq !== this.bridgeFetchSeq || this.lastBridgeTrackKey !== trackKey) {
        return
      }
      if (snap.durationMs > 1000 && parsed.track.durationMs <= 1000) {
        parsed.track.durationMs = snap.durationMs
      }
      const latest = this.latestBridgeSnapshot
      const exactPlaying = latest ? latest.playing : snap.playing
      const exactPosMs = latest
        ? latest.positionMs
        : snap.positionMs + (snap.playing ? (Date.now() - fetchStartedAt) * (snap.playbackSpeed || 1) : 0)

      this.searchResults.set(candidates)
      this.currentCandidates = candidates
      const matchedIdx = candidates.findIndex(c => c.id === parsed.track.id)
      this.candidateIndex = matchedIdx >= 0 ? matchedIdx : 0
      this.applySongAtPosition(parsed, exactPosMs, exactPlaying)
      setIfChanged(this.songSourceBadge, appLabel)
      setIfChanged(
        this.searchStatus,
        `已同步 ${appLabel}《${parsed.track.title}》（${parsed.lines.length} 句）`,
      )
    } catch (e) {
      if (seq !== this.bridgeFetchSeq || this.lastBridgeTrackKey !== trackKey) {
        return
      }
      const fallbackSong: ParsedSong = {
        track: {
          id: `bridge-fallback:${trackKey}`,
          title,
          artist: artist || appLabel,
          album: snap.album,
          durationMs: snap.durationMs > 0 ? snap.durationMs : 240000,
          source: 'demo',
        },
        lines: [
          {
            timeMs: 0,
            orig: title,
            trans: artist ? `${artist} · 暂无滚动歌词` : '暂无滚动歌词',
            romaji: '可手机手动搜歌或旋钮切歌',
          },
        ],
        isPlainText: true,
      }
      const latest = this.latestBridgeSnapshot
      this.applySongAtPosition(
        fallbackSong,
        latest ? latest.positionMs : snap.positionMs,
        latest ? latest.playing : snap.playing,
      )
      setIfChanged(this.songSourceBadge, appLabel)
      const msg = e instanceof Error ? e.message : String(e)
      setIfChanged(this.searchStatus, `《${title}》暂未匹配到滚动歌词：${msg}`)
    }
  }

  togglePlayPause(): void {
    if (this.currentSong.track.source === 'standby') return
    this.setPlaying(!this.isPlaying.get())
  }

  setPlaying(next: boolean): void {
    if (this.currentSong.track.source === 'standby') return
    setIfChanged(this.isPlaying, next)
    setIfChanged(this.playPauseLabel, next ? '暂停' : '播放')
    setIfChanged(this.lyricPlayIconRes, next ? '@icons/pause_light.svg' : '@icons/play_light.svg')
    this.lastTickMs = Date.now()
    this.refreshHud()
  }

  stepLine(delta: number): void {
    if (this.currentSong.track.source === 'standby') return
    const lines = this.currentSong.lines
    if (lines.length === 0) return
    const nextIdx = Math.max(0, Math.min(lines.length - 1, this.currentIndex.get() + delta))
    this.jumpToLine(nextIdx)
  }

  jumpToLine(index: number): void {
    const lines = this.currentSong.lines
    if (index < 0 || index >= lines.length) return
    const targetPos = Math.max(0, lines[index].timeMs - this.offsetMs.get())
    this.internalPosMs = targetPos
    setIfChanged(this.positionMs, Math.floor(targetPos / 1000) * 1000)
    setIfChanged(this.currentIndex, index)
    this.lastTickMs = Date.now()
    this.refreshHud()
  }

  adjustOffset(deltaMs: number): void {
    const next = Math.max(-15000, Math.min(15000, this.offsetMs.get() + deltaMs))
    setIfChanged(this.offsetMs, next)
    const sign = next > 0 ? '+' : ''
    setIfChanged(this.offsetLabel, `偏移 ${sign}${(next / 1000).toFixed(1)}s`)
    this.refreshHud()
  }

  setDisplayMode(mode: DisplayMode): void {
    this.currentDisplayMode = mode
    this.refreshModeAndFontPills()
    this.refreshHud()
    storage.set(KEY_DISPLAY_MODE, mode).catch(() => {})
  }

  cycleDisplayMode(): void {
    const order: DisplayMode[] = ['bilingual', 'romaji', 'trilingual', 'original']
    const cur = this.currentDisplayMode
    const next = order[(order.indexOf(cur) + 1) % order.length]
    this.setDisplayMode(next)
    Toast.show(`显示模式：${displayModeLabel(next)}`, { durationMs: 1400, replace: true })
  }

  applyFontPreset(preset: FontPreset, persist = true): void {
    this.currentFontPreset = preset
    this.syncHudTypographyAndLayout()
    this.refreshModeAndFontPills()
    this.refreshHud()
    if (persist) {
      storage.set(KEY_FONT_PRESET, preset).catch(() => {})
    }
  }

  setHudLayout(layout: HudLayoutPreset, persist = true): void {
    this.currentHudLayout = layout
    this.syncHudTypographyAndLayout()
    this.refreshModeAndFontPills()
    const labels: Record<HudLayoutPreset, string> = {
      studio: '版式：多行歌词',
      cinema: '版式：影院三行',
      pure: '版式：纯净大字',
    }
    this.showBriefHudFeedback(labels[layout], 1200)
    Toast.show(labels[layout], { durationMs: 1200, replace: true })
    if (persist) {
      storage.set(KEY_HUD_LAYOUT, layout).catch(() => {})
    }
  }

  cycleHudLayout(): void {
    const order: HudLayoutPreset[] = ['studio', 'cinema', 'pure']
    const next = order[(order.indexOf(this.currentHudLayout) + 1) % order.length]
    this.setHudLayout(next)
  }

  // ===== Search, Candidate Switching, & Clipboard Share-Link Sync =====

  async performSearch(customQuery?: string): Promise<SongTrack[]> {
    const q = (customQuery ?? this.searchQuery.get()).trim()
    if (!q) {
      setIfChanged(this.searchStatus, '请先输入歌名或歌手')
      return []
    }
    setIfChanged(this.searchQuery, q)
    setIfChanged(this.isSearching, true)
    setIfChanged(this.searchStatus, `正在搜索「${q}」…`)
    try {
      const list = await searchSongs(q)
      this.searchResults.set(list)
      this.currentCandidates = list
      this.candidateIndex = 0
      this.refreshOptionLabels()
      if (list.length === 0) {
        setIfChanged(this.searchStatus, `未找到「${q}」相关歌曲`)
      } else {
        setIfChanged(this.searchStatus, `找到 ${list.length} 首歌曲，点击任意曲目推送眼镜`)
      }
      return list
    } catch (e) {
      setIfChanged(this.searchStatus, `搜索失败：${e instanceof Error ? e.message : String(e)}`)
      return []
    } finally {
      setIfChanged(this.isSearching, false)
    }
  }

  async selectTrack(track: SongTrack, positionMs = 0, autoPlay = true): Promise<ParsedSong | null> {
    setIfChanged(this.searchStatus, `正在拉取《${track.title}》歌词…`)
    try {
      const parsed = await fetchLyricsForTrack(track)
      const existingIdx = this.currentCandidates.findIndex(c => c.id === track.id)
      if (existingIdx >= 0) {
        this.candidateIndex = existingIdx
      }
      this.applySongAtPosition(parsed, positionMs, autoPlay)
      setIfChanged(
        this.searchStatus,
        `已推送《${track.title}》（共 ${parsed.lines.length} 句）`,
      )
      Toast.show(`已推送《${track.title}》`, { durationMs: 1600, replace: true })
      return parsed
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setIfChanged(this.searchStatus, `歌词加载失败：${msg}`)
      Toast.show('歌词加载失败', { durationMs: 1600, replace: true })
      return null
    }
  }

  async searchAndPlayTop(query: string, positionMs = 0, autoPlay = true): Promise<string> {
    const list = await this.performSearch(query)
    if (list.length === 0) {
      return `未找到「${query}」相关歌曲`
    }
    this.currentCandidates = list
    this.candidateIndex = 0
    const tryLimit = Math.min(3, list.length)
    let fallbackParsed: ParsedSong | null = null
    for (let i = 0; i < tryLimit; i++) {
      try {
        const parsed = await fetchLyricsForTrack(list[i])
        if (!fallbackParsed) fallbackParsed = parsed
        if (!parsed.isPlainText && parsed.lines.length >= 3) {
          this.candidateIndex = i
          this.applySongAtPosition(parsed, positionMs, autoPlay)
          const msg = `已切换《${parsed.track.title}》- ${parsed.track.artist}（共 ${parsed.lines.length} 句）`
          setIfChanged(this.searchStatus, msg)
          Toast.show(`已切换《${parsed.track.title}》`, { durationMs: 1600, replace: true })
          return msg
        }
      } catch {
        // try next
      }
    }
    if (fallbackParsed) {
      this.applySongAtPosition(fallbackParsed, positionMs, autoPlay)
      const msg = `已切换《${fallbackParsed.track.title}》`
      setIfChanged(this.searchStatus, msg)
      return msg
    }
    return `找到《${list[0].title}》，但歌词拉取失败`
  }

  async switchToNextVersion(): Promise<string> {
    if (this.currentCandidates.length <= 1) {
      Toast.show('当前没有更多候选版本', { durationMs: 1500, replace: true })
      return '当前没有更多候选版本'
    }
    this.candidateIndex = (this.candidateIndex + 1) % this.currentCandidates.length
    const nextTrack = this.currentCandidates[this.candidateIndex]
    const keepPos = this.isBridgeLiveSynced() ? this.internalPosMs : 0
    const keepPlay = this.isBridgeLiveSynced() ? this.isPlaying.get() : true
    const parsed = await this.selectTrack(nextTrack, keepPos, keepPlay)
    if (!parsed) {
      return `切换版本《${nextTrack.title}》失败`
    }
    if (this.isBridgeLiveSynced() && this.bridgeAppName) {
      setIfChanged(this.songSourceBadge, this.bridgeAppName)
    }
    return `已切换至第 ${this.candidateIndex + 1}/${this.currentCandidates.length} 版：《${parsed.track.title}》- ${parsed.track.artist}`
  }

  toggleAutoClipboardSync(): void {
    this.autoClipboardEnabled = !this.autoClipboardEnabled
    this.refreshOptionLabels()
    storage.set(KEY_AUTO_CLIPBOARD, this.autoClipboardEnabled).catch(() => {})
    Toast.show(
      this.autoClipboardEnabled ? '切回 App 时自动识别分享链接' : '已关闭切回自动识别',
      { durationMs: 1600, replace: true },
    )
  }

  async loadFromClipboard(onlyIfNewMusicShare = false, overrideText?: string): Promise<string> {
    try {
      const text = overrideText ?? (await clipboard.read())
      if (!text || !text.trim()) {
        if (!onlyIfNewMusicShare) {
          Toast.show('剪贴板为空', { durationMs: 1500, replace: true })
        }
        return '剪贴板为空'
      }
      const trimmed = text.trim()
      if (onlyIfNewMusicShare) {
        if (trimmed === this.lastClipboardChecked) return '剪贴板无变化'
        if (!isMusicShareClipboard(trimmed)) return '剪贴板非音乐分享链接'
      }
      if (!overrideText) {
        this.lastClipboardChecked = trimmed
      }

      const intent = parseClipboardContent(trimmed)

      if (intent.kind === 'netease_id') {
        setIfChanged(this.searchStatus, `识别到网易云链接 (#${intent.songId})，正在拉取歌词…`)
        const parsed = await fetchNetEaseSongById(intent.songId, intent.hintTitle, intent.hintArtist)
        this.currentCandidates = [parsed.track]
        this.candidateIndex = 0
        this.applySongAtPosition(parsed, 0, true)
        const okMsg = `网易云链接同步《${parsed.track.title}》（${parsed.lines.length} 句）`
        setIfChanged(this.searchStatus, okMsg)
        Toast.show(`已同步《${parsed.track.title}》`, { durationMs: 1600, replace: true })
        return okMsg
      }

      if (intent.kind === 'qq_mid') {
        setIfChanged(this.searchStatus, `识别到 QQ 音乐链接 (${intent.songMid})，正在拉取歌词…`)
        const parsed = await fetchQqSongByMid(intent.songMid, intent.hintTitle, intent.hintArtist)
        this.currentCandidates = [parsed.track]
        this.candidateIndex = 0
        this.applySongAtPosition(parsed, 0, true)
        const okMsg = `QQ音乐链接同步《${parsed.track.title}》（${parsed.lines.length} 句）`
        setIfChanged(this.searchStatus, okMsg)
        Toast.show(`已同步《${parsed.track.title}》`, { durationMs: 1600, replace: true })
        return okMsg
      }

      if (intent.kind === 'short_link') {
        setIfChanged(
          this.searchStatus,
          `识别到${intent.platform === 'netease' ? '网易云' : 'QQ音乐'}短链，正在解析…`,
        )
        const resolved = await resolveShortShareLink(intent.url, intent.platform)
        if (resolved.neteaseId || resolved.qqMid || intent.hintTitle) {
          const { parsed, candidates } = await fetchBestLyricsForIdentity({
            title: intent.hintTitle || '分享歌曲',
            artist: intent.hintArtist,
            neteaseId: resolved.neteaseId,
            qqMid: resolved.qqMid,
          })
          this.searchResults.set(candidates)
          this.currentCandidates = candidates
          this.candidateIndex = 0
          this.applySongAtPosition(parsed, 0, true)
          const okMsg = `分享短链同步《${parsed.track.title}》（${parsed.lines.length} 句）`
          setIfChanged(this.searchStatus, okMsg)
          Toast.show(`已同步《${parsed.track.title}》`, { durationMs: 1600, replace: true })
          return okMsg
        }
      }

      if (intent.kind === 'share_text') {
        setIfChanged(this.searchStatus, `识别到分享曲目《${intent.hintTitle}》，正在匹配歌词…`)
        const { parsed, candidates } = await fetchBestLyricsForIdentity({
          title: intent.hintTitle,
          artist: intent.hintArtist,
        })
        this.searchResults.set(candidates)
        this.currentCandidates = candidates
        this.candidateIndex = 0
        this.applySongAtPosition(parsed, 0, true)
        const okMsg = `分享文案同步《${parsed.track.title}》（${parsed.lines.length} 句）`
        setIfChanged(this.searchStatus, okMsg)
        Toast.show(`已同步《${parsed.track.title}》`, { durationMs: 1600, replace: true })
        return okMsg
      }

      if (intent.kind === 'lrc') {
        const parsed = parseMultiTrackLrc(
          {
            id: `clip-lrc:${Date.now()}`,
            title: '剪贴板 LRC 歌词',
            artist: '时间轴导入',
            album: '',
            durationMs: 180000,
            source: 'clipboard',
          },
          intent.rawLrc,
        )
        this.currentCandidates = [parsed.track]
        this.candidateIndex = 0
        this.applySongAtPosition(parsed, 0, true)
        const okMsg = `已导入 LRC 歌词（共 ${parsed.lines.length} 句）`
        setIfChanged(this.searchStatus, okMsg)
        Toast.show('已导入 LRC 歌词', { durationMs: 1600, replace: true })
        return okMsg
      }

      const parsed = buildPlainTextSong(
        {
          id: `clip:${Date.now()}`,
          title: '剪贴板提词',
          artist: '本地文本',
          album: '',
          durationMs: 60000,
          source: 'clipboard',
        },
        trimmed,
      )
      this.currentCandidates = [parsed.track]
      this.candidateIndex = 0
      this.applySongAtPosition(parsed, 0, true)
      const okMsg = `已载入剪贴板提词（共 ${parsed.lines.length} 段）`
      setIfChanged(this.searchStatus, okMsg)
      Toast.show('已推送剪贴板提词', { durationMs: 1500, replace: true })
      return okMsg
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setIfChanged(this.searchStatus, `剪贴板解析失败：${msg}`)
      return `剪贴板解析失败：${msg}`
    }
  }

  // ===== Official speechRecognition: Strict Voice Command + In-Song Vocal Lock =====

  toggleVocalSync(force?: boolean): void {
    const next = force !== undefined ? force : !this.vocalSyncEnabled
    this.vocalSyncEnabled = next
    this.vocalAutoPausedByBridge = false
    if (this.bridgeOnline && this.bridgeEnabled) {
      this.vocalManualOverrideDuringBridge = true
    }
    this.refreshOptionLabels()
    if (next) {
      setIfChanged(this.vocalLiveStatus, '听唱对齐已开启：说「我正在听+歌名」秒搜，跟唱自动对齐')
      this.scheduleVocalStart(200)
    } else {
      setIfChanged(this.vocalLiveStatus, '听唱对齐已静音暂停（随时可重新开启）')
      this.stopVocalAsrSession(false)
    }
    this.refreshHud()
  }

  cycleVocalMicPreference(): void {
    this.vocalMicPref = this.vocalMicPref === 'glasses' ? 'phone' : 'glasses'
    storage.set(KEY_VOCAL_MIC, this.vocalMicPref).catch(() => {})
    this.refreshOptionLabels()
    Toast.show(
      this.vocalMicPref === 'glasses' ? '已切换：优先眼镜麦' : '已切换：手机麦克风',
      { durationMs: 1500, replace: true },
    )
    if (this.vocalSyncEnabled) {
      this.stopVocalAsrSession(false)
      this.scheduleVocalStart(350)
    }
  }

  private scheduleVocalStart(delayMs: number): void {
    if (this.vocalRearmTimer !== undefined) {
      clearTimeout(this.vocalRearmTimer)
      this.vocalRearmTimer = undefined
    }
    if (!this.vocalSyncEnabled) return
    if (!this.isGlassesVisible && !this.isPhoneVisible) return

    this.vocalRearmTimer = setTimeout(() => {
      this.vocalRearmTimer = undefined
      if (this.vocalSyncEnabled && !this.isAsrActive.get() && !this.vocalSessionBusy) {
        void this.startVocalAsrSession()
      }
    }, delayMs)
  }

  private cleanupAsrSubscriptions(): void {
    this.offAsrResult?.()
    this.offAsrState?.()
    this.offAsrError?.()
    this.offAsrResult = null
    this.offAsrState = null
    this.offAsrError = null
  }

  private stopVocalAsrSession(rearmAfter: boolean): void {
    if (this.vocalRearmTimer !== undefined) {
      clearTimeout(this.vocalRearmTimer)
      this.vocalRearmTimer = undefined
    }
    const sid = this.activeAsrSessionId
    this.cleanupAsrSubscriptions()
    this.activeAsrSessionId = null
    this.vocalSessionBusy = false
    setIfChanged(this.isAsrActive, false)
    setIfChanged(this.asrLiveText, '')
    this.refreshHud()
    if (sid) {
      void speechRecognition.cancel(sid).catch(() => {})
    }
    if (rearmAfter && this.vocalSyncEnabled) {
      this.scheduleVocalStart(1000)
    }
  }

  private async startVocalAsrSession(): Promise<void> {
    if (!this.vocalSyncEnabled || this.vocalSessionBusy || this.isAsrActive.get()) return
    this.vocalSessionBusy = true

    try {
      const caps = await speechRecognition.capabilities()
      if (!caps.available) {
        setIfChanged(this.vocalLiveStatus, '宿主暂未开启语音识别能力，请使用插件桥接或手动搜歌')
        this.vocalSessionBusy = false
        return
      }

      const preferredSource =
        this.vocalMicPref === 'phone'
          ? caps.sources.includes('phone')
            ? 'phone'
            : caps.sources.includes('glasses')
              ? 'glasses'
              : 'default'
          : caps.sources.includes('glasses')
            ? 'glasses'
            : caps.sources.includes('phone')
              ? 'phone'
              : 'default'

      this.cleanupAsrSubscriptions()
      this.lastAsrPartial = ''
      setIfChanged(this.asrLiveText, '')
      setIfChanged(this.isAsrActive, true)
      this.refreshHud()

      this.offAsrResult = speechRecognition.onResult(evt => {
        if (this.activeAsrSessionId && evt.sessionId !== this.activeAsrSessionId) return
        const text = (evt.text ?? '').trim()
        if (!text) return
        this.lastAsrPartial = text
        setIfChanged(this.asrLiveText, text)

        if (evt.isFinal) {
          const handled = this.handleVoiceTranscript(text, true)
          if (!handled) {
            this.tryLiveInSongVocalLock(text)
          }
        } else {
          this.tryLiveInSongVocalLock(text)
        }
        this.refreshHud()
      })

      this.offAsrState = speechRecognition.onState(evt => {
        if (this.activeAsrSessionId && evt.sessionId !== this.activeAsrSessionId) return
        if (evt.state === 'completed') {
          void this.finishAndRearmVocalAsr()
        } else if (evt.state === 'cancelled') {
          this.cleanupAsrSubscriptions()
          this.activeAsrSessionId = null
          this.vocalSessionBusy = false
          setIfChanged(this.isAsrActive, false)
          setIfChanged(this.asrLiveText, '')
          this.refreshHud()
        }
      })

      this.offAsrError = speechRecognition.onError(evt => {
        if (this.activeAsrSessionId && evt.sessionId !== this.activeAsrSessionId) return
        console.warn('[LovelyLyrics] speechRecognition error:', evt.code, evt.message)
        this.cleanupAsrSubscriptions()
        this.activeAsrSessionId = null
        this.vocalSessionBusy = false
        setIfChanged(this.isAsrActive, false)
        setIfChanged(this.asrLiveText, '')
        if (evt.code === 'PERMISSION_DENIED') {
          this.vocalSyncEnabled = false
          this.refreshOptionLabels()
          setIfChanged(this.vocalLiveStatus, '麦克风未授权，已暂停听唱')
        } else if (this.vocalSyncEnabled) {
          this.scheduleVocalStart(1500)
        }
        this.refreshHud()
      })

      const session = await speechRecognition.start({
        source: preferredSource,
        language: 'zh-CN',
      })
      this.activeAsrSessionId = session.sessionId
      this.vocalSessionBusy = false
      const micDesc = session.source === 'glasses' ? '眼镜麦' : '手机麦'
      setIfChanged(
        this.vocalLiveStatus,
        `${micDesc}监听中 · 说「我正在听+歌名」秒搜，跟唱自动对齐`,
      )
    } catch (e) {
      this.vocalSessionBusy = false
      this.cleanupAsrSubscriptions()
      this.activeAsrSessionId = null
      setIfChanged(this.isAsrActive, false)
      const msg = e instanceof Error ? e.message : String(e)
      setIfChanged(this.vocalLiveStatus, `听唱启动等待重试：${msg}`)
      if (this.vocalSyncEnabled && !msg.includes('PERMISSION')) {
        this.scheduleVocalStart(3000)
      }
      this.refreshHud()
    }
  }

  private async finishAndRearmVocalAsr(): Promise<void> {
    const sid = this.activeAsrSessionId
    let spoken = this.lastAsrPartial
    this.cleanupAsrSubscriptions()
    this.activeAsrSessionId = null
    this.vocalSessionBusy = false
    setIfChanged(this.isAsrActive, false)
    setIfChanged(this.asrLiveText, '')

    if (sid) {
      try {
        const finalSession = await speechRecognition.finish(sid)
        if (finalSession.text && finalSession.text.trim()) {
          spoken = finalSession.text.trim()
        }
      } catch {
        // ASR_NO_SPEECH is normal during silent gaps
      }
    }

    if (spoken && spoken.length >= 2) {
      const handled = this.handleVoiceTranscript(spoken, true)
      if (!handled) {
        this.tryLiveInSongVocalLock(spoken)
      }
    }

    this.refreshHud()
    if (this.vocalSyncEnabled && (this.isGlassesVisible || this.isPhoneVisible)) {
      this.scheduleVocalStart(700)
    }
  }

  private handleVoiceTranscript(spoken: string, allowSongSearch: boolean): boolean {
    const intent = parseVoiceCommand(spoken)
    if (intent.kind === 'none') return false

    const sig = JSON.stringify(intent)
    const now = Date.now()
    if (sig === this.lastCommandSignature && now - this.lastCommandAtMs < 3500) {
      return true
    }
    this.lastCommandSignature = sig
    this.lastCommandAtMs = now

    if (intent.kind === 'search_song') {
      if (!allowSongSearch) return false
      setIfChanged(this.vocalLiveStatus, `语音指令「${intent.query}」，正在搜索…`)
      void this.searchAndPlayTop(intent.query, 0, true)
      return true
    }

    if (intent.kind === 'switch_version') {
      setIfChanged(this.vocalLiveStatus, '语音指令：切换候选版本…')
      void this.switchToNextVersion()
      return true
    }

    if (intent.kind === 'control') {
      if (intent.action === 'pause') this.setPlaying(false)
      else if (intent.action === 'play') this.setPlaying(true)
      else if (intent.action === 'prev') this.stepLine(-1)
      else if (intent.action === 'next') this.stepLine(1)
      else if (intent.action === 'faster') this.adjustOffset(500)
      else if (intent.action === 'slower') this.adjustOffset(-500)
      setIfChanged(this.vocalLiveStatus, `已执行语音控制：${spoken}`)
      return true
    }

    if (intent.kind === 'display_mode') {
      this.setDisplayMode(intent.mode)
      setIfChanged(this.vocalLiveStatus, `已切换显示模式：${displayModeLabel(intent.mode)}`)
      Toast.show(`显示模式：${displayModeLabel(intent.mode)}`, { durationMs: 1400, replace: true })
      return true
    }

    return false
  }

  private tryLiveInSongVocalLock(spoken: string): boolean {
    if (
      this.currentSong.track.source === 'standby' ||
      this.currentSong.track.source === 'demo' ||
      this.currentSong.isPlainText
    ) {
      return false
    }
    const now = Date.now()
    if (now - this.lastInSongLockMs < 1400) return false

    const hit = findBestMatchingLineWithScore(
      this.currentSong.lines,
      spoken,
      this.currentIndex.get(),
    )
    if (hit.score >= 0.62) {
      const targetLine = this.currentSong.lines[hit.index]
      if (!targetLine) return false
      this.lastInSongLockMs = now
      const alignedPos = Math.min(this.currentSong.track.durationMs, targetLine.timeMs + 650)
      this.internalPosMs = alignedPos
      this.lastTickMs = now
      setIfChanged(this.isPlaying, true)
      setIfChanged(this.playPauseLabel, '暂停')
      setIfChanged(this.lyricPlayIconRes, '@icons/pause_light.svg')
      setIfChanged(
        this.vocalLiveStatus,
        `已锁定第 ${hit.index + 1} 句：${targetLine.orig}`,
      )
      return true
    }
    return false
  }
}

export const lyricsStore = new LyricsStore()
