import {
  findBestMatchingLineWithScore,
  parseMultiTrackLrc,
  type ParsedSong,
  type SongTrack,
} from './lrcEngine.ts'

const COMMON_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
  Accept: 'application/json, text/plain, */*',
}

interface NetEaseArtist {
  name?: string
}

interface NetEaseAlbum {
  name?: string
}

interface NetEaseSongItem {
  id?: number
  name?: string
  duration?: number
  dt?: number
  artists?: NetEaseArtist[]
  ar?: NetEaseArtist[]
  album?: NetEaseAlbum
  al?: NetEaseAlbum
}

interface NetEaseSearchResp {
  result?: {
    songs?: NetEaseSongItem[]
  }
}

interface NetEaseLyricResp {
  lrc?: { lyric?: string }
  tlyric?: { lyric?: string }
  romalrc?: { lyric?: string }
}

interface QqSongItem {
  mid?: string
  name?: string
  interval?: number
  singer?: Array<{ name?: string }>
  album?: { name?: string }
}

function filterNoiseSongs(tracks: SongTrack[], query: string): SongTrack[] {
  const qLower = query.toLowerCase()
  const wantsNoise = /(伴奏|dj|cover|翻唱|live|现场|纯音乐|卡拉ok)/i.test(qLower)
  if (wantsNoise) return tracks
  const clean = tracks.filter(t => !/(\(伴奏\)|（伴奏）|伴奏版|dj版|cover|翻唱)/i.test(t.title))
  return clean.length > 0 ? clean : tracks
}

export async function searchNetEaseSongs(query: string, type: 1 | 1006 = 1, limit = 10): Promise<SongTrack[]> {
  const encoded = encodeURIComponent(query.trim())
  const url = `https://music.163.com/api/search/get/web?s=${encoded}&type=${type}&limit=${limit}&offset=0`
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      ...COMMON_HEADERS,
      Referer: 'https://music.163.com/',
    },
  })
  if (!resp.ok) {
    throw new Error(`NetEase search HTTP ${resp.status}`)
  }
  const data = JSON.parse(await resp.text()) as NetEaseSearchResp
  const songs = data?.result?.songs ?? []
  const mapped: SongTrack[] = []
  for (const s of songs) {
    if (!s.id || !s.name) continue
    const artists = (s.artists ?? s.ar ?? []).map(a => a.name ?? '').filter(Boolean).join(' / ')
    const album = s.album?.name ?? s.al?.name ?? ''
    const durationMs = s.duration ?? s.dt ?? 240000
    mapped.push({
      id: `ne:${s.id}`,
      title: s.name,
      artist: artists || '未知歌手',
      album,
      durationMs,
      source: 'netease',
    })
  }
  return filterNoiseSongs(mapped, query)
}

export async function searchQqSongs(query: string, limit = 8): Promise<SongTrack[]> {
  const payload = {
    comm: { ct: '19', cv: '1859', uin: '0' },
    req: {
      method: 'DoSearchForQQMusicDesktop',
      module: 'music.search.SearchCgiService',
      param: {
        grp: 1,
        num_per_page: limit,
        page_num: 1,
        query: query.trim(),
        search_type: 0,
      },
    },
  }
  const resp = await fetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/json',
      Referer: 'https://y.qq.com/',
    },
    body: JSON.stringify(payload),
  })
  if (!resp.ok) {
    throw new Error(`QQ search HTTP ${resp.status}`)
  }
  const data = JSON.parse(await resp.text()) as {
    req?: { data?: { body?: { song?: { list?: QqSongItem[] } } } }
  }
  const list = data?.req?.data?.body?.song?.list ?? []
  const mapped: SongTrack[] = []
  for (const s of list) {
    if (!s.mid || !s.name) continue
    const artists = (s.singer ?? []).map(a => a.name ?? '').filter(Boolean).join(' / ')
    mapped.push({
      id: `qq:${s.mid}`,
      mid: s.mid,
      title: s.name,
      artist: artists || '未知歌手',
      album: s.album?.name ?? '',
      durationMs: (s.interval ?? 240) * 1000,
      source: 'qq',
    })
  }
  return filterNoiseSongs(mapped, query)
}

export async function searchSongs(query: string): Promise<SongTrack[]> {
  const trimmed = query.trim()
  if (!trimmed) return []
  const results: SongTrack[] = []
  const errors: string[] = []

  try {
    const ne = await searchNetEaseSongs(trimmed, 1, 8)
    results.push(...ne)
  } catch (e) {
    errors.push(String(e))
  }

  try {
    const qq = await searchQqSongs(trimmed, 6)
    const seenKeys = new Set(results.map(r => `${r.title.toLowerCase()}|${r.artist.toLowerCase()}`))
    for (const item of qq) {
      const k = `${item.title.toLowerCase()}|${item.artist.toLowerCase()}`
      if (!seenKeys.has(k)) {
        seenKeys.add(k)
        results.push(item)
      }
    }
  } catch (e) {
    errors.push(String(e))
  }

  if (results.length === 0 && errors.length > 0) {
    throw new Error(errors[0])
  }
  return results.slice(0, 12)
}

export async function fetchNetEaseLyrics(track: SongTrack): Promise<ParsedSong> {
  const numericId = track.id.replace(/^ne:/, '')
  // We have no cached revisions. Sending 1 can leave a revision-1 track empty.
  const url = `https://music.163.com/api/song/lyric?id=${encodeURIComponent(numericId)}&lv=-1&tv=-1&rv=-1`
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      ...COMMON_HEADERS,
      Referer: 'https://music.163.com/',
    },
  })
  if (!resp.ok) {
    throw new Error(`NetEase lyric HTTP ${resp.status}`)
  }
  const data = JSON.parse(await resp.text()) as NetEaseLyricResp
  return parseMultiTrackLrc(
    track,
    data?.lrc?.lyric ?? '',
    data?.tlyric?.lyric ?? '',
    data?.romalrc?.lyric ?? '',
  )
}

export async function fetchQqLyrics(track: SongTrack): Promise<ParsedSong> {
  const mid = track.mid ?? track.id.replace(/^qq:/, '')
  const url = `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(mid)}&format=json&nobase64=1`
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      ...COMMON_HEADERS,
      Referer: 'https://y.qq.com/',
    },
  })
  if (!resp.ok) {
    throw new Error(`QQ lyric HTTP ${resp.status}`)
  }
  const data = JSON.parse(await resp.text()) as { lyric?: string; trans?: string }
  return parseMultiTrackLrc(track, data?.lyric ?? '', data?.trans ?? '', '')
}

export async function fetchLyricsForTrack(track: SongTrack): Promise<ParsedSong> {
  if (track.source === 'qq') {
    return fetchQqLyrics(track)
  }
  return fetchNetEaseLyrics(track)
}

export async function fetchNetEaseSongById(
  songId: string,
  hintTitle = '',
  hintArtist = '',
): Promise<ParsedSong> {
  const cleanId = songId.replace(/^ne:/, '').trim()
  let title = hintTitle || `网易云歌曲 #${cleanId}`
  let artist = hintArtist
  let album = ''
  let durationMs = 240000

  try {
    const detailUrl = `https://music.163.com/api/song/detail/?id=${encodeURIComponent(cleanId)}&ids=%5B${encodeURIComponent(cleanId)}%5D`
    const resp = await fetch(detailUrl, {
      method: 'GET',
      headers: {
        ...COMMON_HEADERS,
        Referer: 'https://music.163.com/',
      },
    })
    if (resp.ok) {
      const data = JSON.parse(await resp.text()) as { songs?: NetEaseSongItem[] }
      const item = data?.songs?.[0]
      if (item) {
        if (item.name) title = item.name
        const ar = (item.artists ?? item.ar ?? []).map(a => a.name ?? '').filter(Boolean).join(' / ')
        if (ar) artist = ar
        album = item.album?.name ?? item.al?.name ?? ''
        durationMs = item.duration ?? item.dt ?? durationMs
      }
    }
  } catch {
    // proceed with hints if detail API fails
  }

  const track: SongTrack = {
    id: `ne:${cleanId}`,
    title,
    artist: artist || '未知歌手',
    album,
    durationMs,
    source: 'netease',
  }
  return fetchNetEaseLyrics(track)
}

export async function fetchQqSongByMid(
  songMid: string,
  hintTitle = '',
  hintArtist = '',
): Promise<ParsedSong> {
  const cleanMid = songMid.trim()
  const track: SongTrack = {
    id: `qq:${cleanMid}`,
    mid: cleanMid,
    title: hintTitle || `QQ音乐 #${cleanMid.slice(0, 8)}`,
    artist: hintArtist || '未知歌手',
    album: '',
    durationMs: 240000,
    source: 'qq',
  }
  const parsed = await fetchQqLyrics(track)
  // If QQ song title was missing from URL, try to find richer title/romaji via search when hints exist
  if (!parsed.isPlainText && parsed.lines.length > 1) {
    return parsed
  }
  if (hintTitle) {
    const q = hintArtist ? `${hintTitle} ${hintArtist}` : hintTitle
    const hits = await searchSongs(q)
    if (hits.length > 0) {
      return fetchLyricsForTrack(hits[0])
    }
  }
  return parsed
}

export async function resolveShortShareLink(
  shortUrl: string,
  platform: 'netease' | 'qq',
): Promise<{ neteaseId?: string; qqMid?: string }> {
  try {
    const resp = await fetch(shortUrl, {
      method: 'GET',
      headers: COMMON_HEADERS,
    })
    const locationHeader = resp.headers.get('location') ?? ''
    const body = await resp.text()
    const combined = `${locationHeader}\n${body.slice(0, 8192)}`
    if (platform === 'netease') {
      const m = combined.match(/(?:song\?[^"'\s]*?id=|song\/)(\d{4,15})/i)
      if (m) return { neteaseId: m[1] }
    } else {
      const m =
        combined.match(/songDetail\/([A-Za-z0-9]{10,20})/i) ??
        combined.match(/songmid=([A-Za-z0-9]{10,20})/i)
      if (m) return { qqMid: m[1] }
    }
  } catch {
    // short link resolution is best-effort; caller falls back to extracted title/artist
  }
  return {}
}

function stripTitleDecorations(title: string): string {
  return title
    .replace(/\s*[（(][^()（）]{1,40}[)）]\s*/g, ' ')
    .replace(/\s*\[[^\]]{1,40}\]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function scoreCandidateForIdentity(
  track: SongTrack,
  identity: { title: string; artist: string; durationMs?: number },
): number {
  let score = 0
  const norm = (s: string) => s.toLowerCase().replace(/[\s\p{P}（）()【】《》]/gu, '')
  const tNorm = norm(track.title)
  const wantTitle = norm(identity.title)
  const wantClean = norm(stripTitleDecorations(identity.title))
  const aNorm = norm(track.artist)
  const wantArtist = norm(identity.artist)

  if (tNorm && (tNorm === wantTitle || (wantClean && tNorm === wantClean))) {
    score += 120
  } else if (tNorm && wantClean && (tNorm.includes(wantClean) || wantClean.includes(tNorm))) {
    score += 70
  }

  if (wantArtist && wantArtist !== '未知歌手') {
    const artistTokens = identity.artist
      .split(/[/、,&，\s]+/)
      .map(norm)
      .filter(s => s.length >= 2)
    if (aNorm && (aNorm.includes(wantArtist) || wantArtist.includes(aNorm))) {
      score += 100
    } else if (artistTokens.some(tok => aNorm.includes(tok))) {
      score += 80
    } else {
      score -= 40
    }
  }

  if (identity.durationMs && identity.durationMs > 15000 && track.durationMs > 15000) {
    const diff = Math.abs(track.durationMs - identity.durationMs)
    if (diff <= 4000) score += 45
    else if (diff <= 10000) score += 20
    else if (diff >= 35000) score -= 25
  }

  if (/(live|现场|伴奏|dj|cover|翻唱|remix|变速)/i.test(track.title) && !/(live|现场|伴奏|dj|cover|翻唱|remix)/i.test(identity.title)) {
    score -= 45
  }
  return score
}

export async function fetchBestLyricsForIdentity(identity: {
  title: string
  artist: string
  album?: string
  durationMs?: number
  neteaseId?: string
  qqMid?: string
}): Promise<{ parsed: ParsedSong; candidates: SongTrack[] }> {
  // 1. Direct platform ID from plugin hint or share link (highest precision)
  if (identity.neteaseId) {
    try {
      const parsed = await fetchNetEaseSongById(identity.neteaseId, identity.title, identity.artist)
      if (!parsed.isPlainText && parsed.lines.length >= 2) {
        return { parsed, candidates: [parsed.track] }
      }
    } catch {
      // fall through to search
    }
  }

  if (identity.qqMid) {
    try {
      const parsed = await fetchQqSongByMid(identity.qqMid, identity.title, identity.artist)
      if (!parsed.isPlainText && parsed.lines.length >= 2) {
        return { parsed, candidates: [parsed.track] }
      }
    } catch {
      // fall through to search
    }
  }

  // 2. Search NetEase + QQ Music by "title artist", with cleaned-title fallback
  const hasArtist = Boolean(identity.artist && identity.artist !== '未知歌手')
  const cleanTitle = stripTitleDecorations(identity.title) || identity.title
  const primaryQuery = hasArtist ? `${cleanTitle} ${identity.artist}` : cleanTitle
  let candidates = await searchSongs(primaryQuery)
  if (candidates.length === 0 && hasArtist) {
    candidates = await searchSongs(cleanTitle)
  }
  if (candidates.length === 0 && cleanTitle !== identity.title) {
    candidates = await searchSongs(identity.title)
  }
  if (candidates.length === 0) {
    throw new Error(`识别到《${identity.title}》，但未找到带时间轴的歌词`)
  }

  // Rank candidates by exact title, artist, duration match, and studio preference
  candidates = [...candidates].sort(
    (a, b) => scoreCandidateForIdentity(b, identity) - scoreCandidateForIdentity(a, identity),
  )

  // Pick first candidate that returns timed lyrics
  let fallbackParsed: ParsedSong | null = null
  const limit = Math.min(4, candidates.length)
  for (let i = 0; i < limit; i++) {
    try {
      const parsed = await fetchLyricsForTrack(candidates[i])
      if (!fallbackParsed) fallbackParsed = parsed
      if (!parsed.isPlainText && parsed.lines.length >= 3) {
        return { parsed, candidates }
      }
    } catch {
      // try next candidate
    }
  }
  if (fallbackParsed) {
    return { parsed: fallbackParsed, candidates }
  }
  throw new Error(`识别到《${identity.title}》，但歌词拉取失败`)
}

export async function searchAndMatchBySpokenText(spoken: string): Promise<{
  parsed: ParsedSong
  matchedLineIndex: number
  score: number
  candidates: SongTrack[]
} | null> {
  const clean = spoken
    .replace(/^(我要听|我想听|放一首|播放|搜索|搜一下|找一下|打开歌词|歌词)/, '')
    .trim()
  if (clean.length < 2) return null

  // 1. Try NetEase lyrics-content search (type=1006) first for sung lyric fragments
  let candidates: SongTrack[] = []
  try {
    candidates = await searchNetEaseSongs(clean, 1006, 6)
  } catch {
    // ignore and fallback
  }

  // 2. Fallback to standard title/artist search
  if (candidates.length === 0) {
    candidates = await searchSongs(clean)
  }
  if (candidates.length === 0) return null

  // 3. Fetch lyrics for top candidates and pick the highest-scoring lyric line match
  let bestParsed: ParsedSong | null = null
  let bestIdx = 0
  let bestScore = -1
  const checkLimit = Math.min(3, candidates.length)
  for (let i = 0; i < checkLimit; i++) {
    try {
      const parsed = await fetchLyricsForTrack(candidates[i])
      const hit = findBestMatchingLineWithScore(parsed.lines, clean)
      if (!bestParsed || hit.score > bestScore) {
        bestParsed = parsed
        bestIdx = hit.index
        bestScore = hit.score
        if (hit.score >= 1.1) break
      }
    } catch {
      // try next candidate
    }
  }
  if (!bestParsed) return null
  return { parsed: bestParsed, matchedLineIndex: bestIdx, score: Math.max(0, bestScore), candidates }
}
