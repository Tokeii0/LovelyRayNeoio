import type { DisplayMode } from './lrcEngine.ts'

export type VoiceCommandIntent =
  | { kind: 'search_song'; query: string; raw: string }
  | { kind: 'switch_version' }
  | { kind: 'control'; action: 'pause' | 'play' | 'prev' | 'next' | 'faster' | 'slower' }
  | { kind: 'display_mode'; mode: DisplayMode }
  | { kind: 'none' }

const WAKE_PREFIX_RE = /^(?:小雷小雷|小雷|嘿小雷|你好小雷|雷鸟)[，,、\s]*/

// Strict explicit trigger prefixes for song switching so casual conversation never triggers a false search
const SONG_TRIGGER_PATTERNS: RegExp[] = [
  /^(?:我?正在听|我在听|现在听的是|现在在听|正在播放|现在放的是|正在放|放的是|听的是)\s*(.+)$/,
  /^(?:请|麻烦|帮我|给我)?\s*(?:打开|显示|看一下|看下|搜一下|搜索|查一下|找一下|放一首|播一首|换一首|切一首|来一首|点一首|唱一首|切歌到?|切换歌曲到?)\s*(.+)$/,
  /^(?:我要听|我想听)\s*(.+)$/,
]

const SWITCH_VERSION_RE =
  /^(?:换个版本|换一版|换下一个版本|下一个版本|不是这首|不是这个版本|搜错了|不对换一首|换下一个|切个版本)$/

const CONTROL_PAUSE_RE = /^(?:暂停歌词|歌词暂停|停止滚动|先暂停|暂停滚动)$/
const CONTROL_PLAY_RE = /^(?:继续歌词|继续滚动|继续播放|恢复滚动|恢复播放|开始滚动)$/
const CONTROL_PREV_RE = /^(?:上一句|回上一句|往回一句)$/
const CONTROL_NEXT_RE = /^(?:下一句|跳到下一句|往下一句)$/
const CONTROL_FASTER_RE = /^(?:歌词快一点|快一点|提前一点|歌词提前|歌词慢了)$/
const CONTROL_SLOWER_RE = /^(?:歌词慢一点|慢一点|延后一点|歌词延后|歌词快了)$/

const MODE_BILINGUAL_RE = /^(?:切换双语|双语模式|打开双语|显示翻译|双语歌词)$/
const MODE_ROMAJI_RE = /^(?:切换罗马音|罗马音模式|打开罗马音|显示罗马音|罗马音歌词)$/
const MODE_TRILINGUAL_RE = /^(?:切换三语|三语模式|打开三语|三语歌词)$/
const MODE_ORIGINAL_RE = /^(?:只看原词|仅原词|原词模式|关闭翻译|只要原词)$/

function cleanSpokenTarget(rawTarget: string): string {
  let s = rawTarget
    .replace(/[《》「」『』“”"'`~～!！?？。.,，、；;：:]+/g, ' ')
    .replace(/\s*(?:这首歌|那首歌|的歌词|歌词|吧|啊|呀|呢|哦|噢|呗|啦|嘛)+$/g, '')
    .replace(/^(?:一首|这首|那首|歌曲|音乐)\s*/g, '')
    .trim()

  // Normalize "周杰伦的晴天" -> "周杰伦 晴天" while avoiding breaking song titles containing "的"
  // Only split when artist prefix is short (1..10 chars) and followed by a song name (>= 1 char)
  const ofMatch = s.match(/^([^\s]{1,10})的([^\s]{1,24})$/)
  if (ofMatch && !/^(我|你|他|她|它|最|好|小|大|黑|白|红|蓝|老|新)$/.test(ofMatch[1])) {
    s = `${ofMatch[1]} ${ofMatch[2]}`
  }

  return s.replace(/\s+/g, ' ').trim()
}

const NON_SONG_NOISE_RE =
  /^(?:歌|歌曲|音乐|一首歌|什么|什么歌|哪首歌|歌词|版本|个版本|聊天|说话|声音|一下|一会儿|这个|那个)$/

export function parseVoiceCommand(rawInput: string): VoiceCommandIntent {
  const normalized = rawInput
    .trim()
    .replace(WAKE_PREFIX_RE, '')
    .replace(/[。！!？?，,、\s]+$/g, '')
    .trim()

  if (normalized.length < 2) return { kind: 'none' }

  if (SWITCH_VERSION_RE.test(normalized)) {
    return { kind: 'switch_version' }
  }
  if (CONTROL_PAUSE_RE.test(normalized)) {
    return { kind: 'control', action: 'pause' }
  }
  if (CONTROL_PLAY_RE.test(normalized)) {
    return { kind: 'control', action: 'play' }
  }
  if (CONTROL_PREV_RE.test(normalized)) {
    return { kind: 'control', action: 'prev' }
  }
  if (CONTROL_NEXT_RE.test(normalized)) {
    return { kind: 'control', action: 'next' }
  }
  if (CONTROL_FASTER_RE.test(normalized)) {
    return { kind: 'control', action: 'faster' }
  }
  if (CONTROL_SLOWER_RE.test(normalized)) {
    return { kind: 'control', action: 'slower' }
  }

  if (MODE_BILINGUAL_RE.test(normalized)) {
    return { kind: 'display_mode', mode: 'bilingual' }
  }
  if (MODE_ROMAJI_RE.test(normalized)) {
    return { kind: 'display_mode', mode: 'romaji' }
  }
  if (MODE_TRILINGUAL_RE.test(normalized)) {
    return { kind: 'display_mode', mode: 'trilingual' }
  }
  if (MODE_ORIGINAL_RE.test(normalized)) {
    return { kind: 'display_mode', mode: 'original' }
  }

  for (const pat of SONG_TRIGGER_PATTERNS) {
    const m = normalized.match(pat)
    if (m && m[1]) {
      const cleaned = cleanSpokenTarget(m[1])
      if (cleaned.length >= 1 && !NON_SONG_NOISE_RE.test(cleaned)) {
        return { kind: 'search_song', query: cleaned, raw: normalized }
      }
    }
  }

  return { kind: 'none' }
}
