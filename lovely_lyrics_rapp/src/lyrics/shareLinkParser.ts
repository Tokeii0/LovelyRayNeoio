export type ParsedClipboardIntent =
  | {
      kind: 'netease_id'
      songId: string
      hintTitle: string
      hintArtist: string
    }
  | {
      kind: 'qq_mid'
      songMid: string
      hintTitle: string
      hintArtist: string
    }
  | {
      kind: 'short_link'
      url: string
      platform: 'netease' | 'qq'
      hintTitle: string
      hintArtist: string
    }
  | {
      kind: 'share_text'
      query: string
      hintTitle: string
      hintArtist: string
      platformHint: 'netease' | 'qq' | 'any'
    }
  | {
      kind: 'lrc'
      rawLrc: string
    }
  | {
      kind: 'plain_text'
      text: string
    }

const LRC_TIMESTAMP_RE = /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/

function extractShareTitleAndArtist(raw: string): { title: string; artist: string } {
  // Common Chinese music app share formats:
  // "分享光良的单曲《童话》: https://y.music.163.com/m/song?id=110411 (来自@网易云音乐)"
  // "分享周杰伦的单曲《晴天》https://c6.y.qq.com/base/fcgi-bin/u?__=xxx @QQ音乐"
  // "我正在听林俊杰的《修炼爱情》..."
  const pattern1 = raw.match(/(?:分享|正在听|推荐)\s*([^\s《》:：@]{1,28}?)\s*的(?:单曲|歌曲|音乐)?\s*《([^》]{1,60})》/)
  if (pattern1) {
    return {
      artist: pattern1[1].trim(),
      title: pattern1[2].trim(),
    }
  }

  // "《童话》- 光良" or "《童话》 光良"
  const pattern2 = raw.match(/《([^》]{1,60})》\s*[-—·|]\s*([^\shttps:：@()（）]{1,28})/)
  if (pattern2) {
    return {
      title: pattern2[1].trim(),
      artist: pattern2[2].trim(),
    }
  }

  // Just "《歌名》"
  const pattern3 = raw.match(/《([^》]{1,60})》/)
  if (pattern3) {
    return {
      title: pattern3[1].trim(),
      artist: '',
    }
  }

  // "「歌名」"
  const pattern4 = raw.match(/「([^」]{1,60})」/)
  if (pattern4) {
    return {
      title: pattern4[1].trim(),
      artist: '',
    }
  }

  return { title: '', artist: '' }
}

export function parseClipboardContent(rawInput: string): ParsedClipboardIntent {
  const raw = rawInput.trim()
  const { title: hintTitle, artist: hintArtist } = extractShareTitleAndArtist(raw)

  // 1. Direct NetEase Cloud Music song ID URL
  // e.g. https://y.music.163.com/m/song?id=110411&... or https://music.163.com/#/song?id=110411
  const neMatch = raw.match(/(?:y\.)?music\.163\.com\/[^\s]*?(?:song\?[^\s]*?id=|song\/)(\d{4,15})/i)
  if (neMatch) {
    return {
      kind: 'netease_id',
      songId: neMatch[1],
      hintTitle,
      hintArtist,
    }
  }

  // 2. Direct QQ Music songmid URL
  // e.g. https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV or songmid=0039MnYb0qxYhV
  const qqMidMatch =
    raw.match(/y\.qq\.com\/[^\s]*?songDetail\/([A-Za-z0-9]{10,20})/i) ??
    raw.match(/[?&]songmid=([A-Za-z0-9]{10,20})/i)
  if (qqMidMatch) {
    return {
      kind: 'qq_mid',
      songMid: qqMidMatch[1],
      hintTitle,
      hintArtist,
    }
  }

  // 3. Short share links from NetEase (163cn.tv) or QQ Music (c6.y.qq.com)
  const neShort = raw.match(/https?:\/\/163cn\.tv\/[A-Za-z0-9_-]+/i)
  if (neShort) {
    return {
      kind: 'short_link',
      url: neShort[0],
      platform: 'netease',
      hintTitle,
      hintArtist,
    }
  }
  const qqShort = raw.match(/https?:\/\/c6\.y\.qq\.com\/base\/fcgi-bin\/u\?[^\s]+/i)
  if (qqShort) {
    return {
      kind: 'short_link',
      url: qqShort[0],
      platform: 'qq',
      hintTitle,
      hintArtist,
    }
  }

  // 4. Generic music app share text (Apple Music / 汽水音乐 / 酷狗 / 酷我 / Spotify / 网易云 / QQ)
  const hasMusicAppSignature =
    /(网易云音乐|QQ音乐|qq音乐|汽水音乐|酷狗音乐|酷我音乐|Apple Music|Spotify|分享.*的单曲|正在听.*《)/i.test(raw)
  if (hasMusicAppSignature && hintTitle) {
    const platformHint: 'netease' | 'qq' | 'any' = /网易云/i.test(raw)
      ? 'netease'
      : /qq音乐/i.test(raw)
        ? 'qq'
        : 'any'
    return {
      kind: 'share_text',
      query: hintArtist ? `${hintTitle} ${hintArtist}` : hintTitle,
      hintTitle,
      hintArtist,
      platformHint,
    }
  }

  // 5. Timed .lrc content pasted directly
  const lrcMatches = raw.match(new RegExp(LRC_TIMESTAMP_RE.source, 'g'))
  if (lrcMatches && lrcMatches.length >= 2) {
    return {
      kind: 'lrc',
      rawLrc: raw,
    }
  }

  // 6. Plain teleprompter text fallback
  return {
    kind: 'plain_text',
    text: raw,
  }
}

export function isMusicShareClipboard(rawInput: string): boolean {
  const parsed = parseClipboardContent(rawInput)
  return (
    parsed.kind === 'netease_id' ||
    parsed.kind === 'qq_mid' ||
    parsed.kind === 'short_link' ||
    parsed.kind === 'share_text'
  )
}
