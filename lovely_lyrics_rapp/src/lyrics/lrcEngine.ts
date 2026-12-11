export type DisplayMode = 'bilingual' | 'romaji' | 'trilingual' | 'original'
export type FontPreset = 'S' | 'M' | 'L'

export interface LyricLine {
  timeMs: number
  orig: string
  trans: string
  romaji: string
}

export interface SongTrack {
  id: string
  title: string
  artist: string
  album: string
  durationMs: number
  source: 'netease' | 'qq' | 'clipboard' | 'demo' | 'standby'
  mid?: string
}

export interface ParsedSong {
  track: SongTrack
  lines: LyricLine[]
  isPlainText: boolean
}

const TIME_TAG_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const META_LINE_RE = /^(作词|作曲|编曲|制作人|混音|母带|录音|吉他|贝斯|鼓|弦乐|和声|监制|统筹|出品|发行|词|曲|词\/曲|Lyricist|Composer|Arranger|Producer)\s*[:：]/i

interface RawTimedLine {
  timeMs: number
  text: string
}

function parseSingleLrcTrack(lrc: string): RawTimedLine[] {
  if (!lrc) return []
  const result: RawTimedLine[] = []
  const rawLines = lrc.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  for (const raw of rawLines) {
    const line = raw.trim()
    if (!line) continue
    TIME_TAG_RE.lastIndex = 0
    const times: number[] = []
    let match: RegExpExecArray | null
    while ((match = TIME_TAG_RE.exec(line)) !== null) {
      const min = parseInt(match[1], 10)
      const sec = parseInt(match[2], 10)
      let ms = 0
      if (match[3]) {
        const frac = match[3]
        if (frac.length === 1) ms = parseInt(frac, 10) * 100
        else if (frac.length === 2) ms = parseInt(frac, 10) * 10
        else ms = parseInt(frac.slice(0, 3), 10)
      }
      times.push(min * 60000 + sec * 1000 + ms)
    }
    if (times.length === 0) continue
    const text = line.replace(TIME_TAG_RE, '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (text === '//' || text === '纯音乐，请欣赏') continue
    for (const t of times) {
      result.push({ timeMs: t, text })
    }
  }
  result.sort((a, b) => a.timeMs - b.timeMs)
  return result
}

function findNearestText(track: RawTimedLine[], targetMs: number, toleranceMs = 480): string {
  if (track.length === 0) return ''
  let lo = 0
  let hi = track.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (track[mid].timeMs < targetMs) lo = mid + 1
    else hi = mid
  }
  let bestIdx = lo
  let bestDiff = Math.abs(track[lo].timeMs - targetMs)
  if (lo > 0) {
    const prevDiff = Math.abs(track[lo - 1].timeMs - targetMs)
    if (prevDiff < bestDiff) {
      bestDiff = prevDiff
      bestIdx = lo - 1
    }
  }
  return bestDiff <= toleranceMs ? track[bestIdx].text : ''
}

// Offline Hepburn romaji fallback for Japanese kana lines
const KANA_DIGRAPHS: Record<string, string> = {
  'きゃ': 'kya', 'きゅ': 'kyu', 'きょ': 'kyo',
  'しゃ': 'sha', 'しゅ': 'shu', 'しょ': 'sho',
  'ちゃ': 'cha', 'ちゅ': 'chu', 'ちょ': 'cho',
  'にゃ': 'nya', 'にゅ': 'nyu', 'にょ': 'nyo',
  'ひゃ': 'hya', 'ひゅ': 'hyu', 'ひょ': 'hyo',
  'みゃ': 'mya', 'みゅ': 'myu', 'みょ': 'myo',
  'りゃ': 'rya', 'りゅ': 'ryu', 'りょ': 'ryo',
  'ぎゃ': 'gya', 'ぎゅ': 'gyu', 'ぎょ': 'gyo',
  'じゃ': 'ja', 'じゅ': 'ju', 'じょ': 'jo',
  'びゃ': 'bya', 'びゅ': 'byu', 'びょ': 'byo',
  'ぴゃ': 'pya', 'ぴゅ': 'pyu', 'ぴょ': 'pyo',
  'ふぁ': 'fa', 'ふぃ': 'fi', 'ふぇ': 'fe', 'ふぉ': 'fo',
  'てぃ': 'ti', 'でぃ': 'di', 'うぃ': 'wi', 'うぇ': 'we',
}

const KANA_SINGLE: Record<string, string> = {
  'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
  'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
  'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so',
  'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
  'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
  'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
  'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
  'や': 'ya', 'ゆ': 'yu', 'よ': 'yo',
  'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
  'わ': 'wa', 'を': 'wo', 'ん': 'n',
  'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
  'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
  'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
  'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
  'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
  'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o',
  'ゃ': 'ya', 'ゅ': 'yu', 'ょ': 'yo',
}

function katakanaToHiragana(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60)
    } else {
      out += s[i]
    }
  }
  return out
}

export function hasJapaneseKana(text: string): boolean {
  return /[\u3040-\u30ff]/.test(text)
}

export function kanaToRomajiFallback(text: string): string {
  if (!hasJapaneseKana(text)) return ''
  const hira = katakanaToHiragana(text)
  let out = ''
  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i]
    if (ch === 'っ' && i + 1 < hira.length) {
      const nextTwo = hira.slice(i + 1, i + 3)
      const nextRom = KANA_DIGRAPHS[nextTwo] ?? KANA_SINGLE[hira[i + 1]] ?? ''
      if (nextRom && /^[a-z]/.test(nextRom)) {
        out += nextRom[0]
        continue
      }
    }
    if (ch === 'ー' && out.length > 0) {
      const last = out[out.length - 1]
      if ('aeiou'.includes(last)) {
        out += last
        continue
      }
    }
    if (i + 1 < hira.length) {
      const pair = hira.slice(i, i + 2)
      if (KANA_DIGRAPHS[pair]) {
        out += KANA_DIGRAPHS[pair]
        i++
        continue
      }
    }
    if (KANA_SINGLE[ch]) {
      out += KANA_SINGLE[ch]
    } else {
      out += ch
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

export function parseMultiTrackLrc(
  track: SongTrack,
  origLrc: string,
  transLrc = '',
  romaLrc = '',
): ParsedSong {
  const origTrack = parseSingleLrcTrack(origLrc)
  const transTrack = parseSingleLrcTrack(transLrc)
  const romaTrack = parseSingleLrcTrack(romaLrc)

  if (origTrack.length === 0) {
    // Fallback: treat as plain lines if untimed text exists
    const plainLines = origLrc
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(s => s.replace(TIME_TAG_RE, '').trim())
      .filter(s => s.length > 0)
    if (plainLines.length > 0) {
      return buildPlainTextSong(track, plainLines.join('\n'))
    }
    return {
      track,
      lines: [{ timeMs: 0, orig: '（暂无歌词，可换一首或粘贴提词文本）', trans: '', romaji: '' }],
      isPlainText: true,
    }
  }

  // Merge duplicate-timestamp rows (some providers put orig + trans at identical timestamp)
  const merged: LyricLine[] = []
  for (const item of origTrack) {
    if (merged.length > 0 && Math.abs(merged[merged.length - 1].timeMs - item.timeMs) <= 40) {
      const prev = merged[merged.length - 1]
      if (!prev.trans && item.text !== prev.orig) {
        prev.trans = item.text
      }
      continue
    }
    const trans = findNearestText(transTrack, item.timeMs)
    let romaji = findNearestText(romaTrack, item.timeMs)
    if (!romaji && !META_LINE_RE.test(item.text) && hasJapaneseKana(item.text)) {
      romaji = kanaToRomajiFallback(item.text)
    }
    merged.push({
      timeMs: item.timeMs,
      orig: item.text,
      trans: trans === item.text ? '' : trans,
      romaji: romaji === item.text ? '' : romaji,
    })
  }

  const lastTime = merged[merged.length - 1]?.timeMs ?? 0
  const durationMs = Math.max(track.durationMs, lastTime + 8000)
  return {
    track: { ...track, durationMs },
    lines: merged,
    isPlainText: false,
  }
}

export function buildPlainTextSong(track: SongTrack, rawText: string, msPerLine = 3800): ParsedSong {
  const cleaned = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
  const chunks: string[] = []
  for (const para of cleaned.split('\n')) {
    const p = para.trim()
    if (!p) continue
    // Split long paragraphs into comfortable HUD chunks (~18-24 chars)
    if (p.length <= 24) {
      chunks.push(p)
    } else {
      const sentences = p.split(/(?<=[。！？!?；;，,])/)
      let buf = ''
      for (const seg of sentences) {
        if ((buf + seg).length > 24 && buf.length > 0) {
          chunks.push(buf.trim())
          buf = seg
        } else {
          buf += seg
        }
      }
      if (buf.trim()) chunks.push(buf.trim())
    }
  }
  const safeChunks = chunks.length > 0 ? chunks : ['（空文本）']
  const lines: LyricLine[] = safeChunks.map((text, idx) => ({
    timeMs: idx * msPerLine,
    orig: text,
    trans: '',
    romaji: '',
  }))
  return {
    track: {
      ...track,
      durationMs: Math.max(15000, lines.length * msPerLine),
    },
    lines,
    isPlainText: true,
  }
}

export function findLineIndexAtTime(lines: readonly LyricLine[], posMs: number): number {
  if (lines.length === 0) return 0
  if (posMs < lines[0].timeMs) return 0
  let lo = 0
  let hi = lines.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (lines[mid].timeMs <= posMs) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function formatSubLine(line: LyricLine | undefined, mode: DisplayMode): string {
  if (!line) return ''
  switch (mode) {
    case 'original':
      return ''
    case 'bilingual':
      return line.trans || ''
    case 'romaji':
      return line.romaji || line.trans || ''
    case 'trilingual': {
      const parts: string[] = []
      if (line.romaji) parts.push(`~ ${line.romaji}`)
      if (line.trans) parts.push(`· ${line.trans}`)
      return parts.join('  ')
    }
  }
}

export function formatTimeMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function displayModeLabel(mode: DisplayMode): string {
  switch (mode) {
    case 'bilingual': return '双语'
    case 'romaji': return '罗马音'
    case 'trilingual': return '三语'
    case 'original': return '仅原词'
  }
}

export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim()
}

export interface LineMatchResult {
  index: number
  score: number
}

export function findBestMatchingLineWithScore(
  lines: readonly LyricLine[],
  spokenQuery: string,
  hintIndex?: number,
): LineMatchResult {
  const q = normalizeForMatch(spokenQuery)
  if (q.length < 2 || lines.length === 0) return { index: 0, score: 0 }

  let bestIdx = 0
  let bestScore = 0
  for (let i = 0; i < lines.length; i++) {
    const target = normalizeForMatch(lines[i].orig)
    if (!target || target.length < 2) continue

    let rawScore = 0
    if (target.includes(q) || q.includes(target)) {
      const ratio = Math.min(q.length, target.length) / Math.max(q.length, target.length)
      rawScore = 0.85 + ratio * 0.75
    } else {
      // Character bigram overlap score (works for CJK, English, and Kana)
      let overlap = 0
      const qBigrams = Math.max(1, q.length - 1)
      for (let k = 0; k < q.length - 1; k++) {
        if (target.includes(q.slice(k, k + 2))) overlap++
      }
      rawScore = overlap / qBigrams
    }

    if (rawScore < 0.35) continue

    // Smooth locality boost when a song is already playing so repeated choruses lock to the closest occurrence
    let finalScore = rawScore
    if (hintIndex !== undefined && hintIndex >= 0) {
      const dist = i - hintIndex
      const absDist = Math.abs(dist)
      if (absDist <= 24) {
        const forwardBonus = dist >= 0 && dist <= 8 ? 0.03 : 0
        finalScore += 0.16 / (1 + absDist * 0.35) + forwardBonus
      }
    }

    if (finalScore > bestScore) {
      bestScore = finalScore
      bestIdx = i
    }
  }
  return { index: bestIdx, score: bestScore }
}

export function findBestMatchingLineIndex(lines: readonly LyricLine[], spokenQuery: string): number {
  const hit = findBestMatchingLineWithScore(lines, spokenQuery)
  return hit.score > 0 ? hit.index : 0
}

export function createStandbySong(): ParsedSong {
  return {
    track: {
      id: 'standby-ready',
      title: 'LovelyLyrics',
      artist: '',
      album: '',
      durationMs: 60000,
      source: 'standby',
    },
    lines: [
      {
        timeMs: 0,
        orig: '等待音乐播放同步',
        trans: '打开网易云 / QQ音乐自动推送歌词',
        romaji: '也可手机搜歌或复制分享链接',
      },
    ],
    isPlainText: true,
  }
}

export function createDemoSong(): ParsedSong {
  const demoLrc = [
    '[00:00.00]欢迎使用 LovelyLyrics 眼镜歌词提词',
    '[00:03.50]零倒计时直出 · 原生眼镜 HUD 高对比排版',
    '[00:07.50]故事的小黄花 从出生那年就飘着',
    '[00:12.50]童年的荡秋千 随记忆一直晃到现在',
    '[00:18.00]Re So So Si Do Si La So La Si Si Si Si La Si La So',
    '[00:23.50]吹着前奏望着天空 我想起花瓣试着掉落',
    '[00:29.00]为你翘课的那一天 花落的那一天',
    '[00:34.00]教室的那一间 我怎么看不见',
    '[00:39.00]消失的下雨天 我好想再淋一遍',
    '[00:44.50]在手机端搜索任意歌曲 或点击「哼歌识词」即可实时切换',
  ].join('\n')

  const demoTrans = [
    '[00:00.00]Welcome to LovelyLyrics Glasses HUD',
    '[00:03.50]Instant launch · Zero 3s countdown · Bilingual & Romaji ready',
    '[00:07.50]The little yellow flower of our story, drifting since the year we were born',
    '[00:12.50]Childhood swings swaying through memory all the way to today',
    '[00:23.50]Humming the intro, gazing at the sky, recalling petals trying to fall',
    '[00:29.00]The day I skipped class for you, the day the blossoms fell',
    '[00:39.00]The vanished rainy day, how I wish to walk through it once more',
    '[00:44.50]Search NetEase / QQ Music on phone or tap Sing-Along ASR',
  ].join('\n')

  return parseMultiTrackLrc(
    {
      id: 'demo-sunny-day',
      title: '晴天 (演示示例)',
      artist: 'LovelyLyrics',
      album: 'RayNeo Park HUD',
      durationMs: 52000,
      source: 'demo',
    },
    demoLrc,
    demoTrans,
    '',
  )
}
