import { TcpSocket } from 'rapp'

export type LocalMediaControlAction = 'toggle' | 'play' | 'pause' | 'next' | 'prev'

export interface LocalNowPlayingSnapshot {
  ok: boolean
  bridgeEnabled: boolean
  outputTarget: 'rapp' | 'teleprompter' | string
  notificationAccess: boolean
  active: boolean
  playing: boolean
  playbackState: number
  packageName: string
  appName: string
  title: string
  artist: string
  album: string
  positionMs: number
  durationMs: number
  playbackSpeed: number
  serverTimeMs: number
  hintPlatform: string
  hintSongId: string
  hintSongMid: string
}

export interface LocalMediaControlResult {
  ok: boolean
  action: LocalMediaControlAction
  dispatched: boolean
  error?: string
}

export const LOCAL_BRIDGE_HOST = '127.0.0.1'
export const LOCAL_BRIDGE_PORT = 28765

let lastBridgeError = ''

export function getLastBridgeError(): string {
  return lastBridgeError
}

function toNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function toStr(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function toBool(v: unknown): boolean {
  return v === true
}

function utf8Encode(str: string): Uint8Array {
  const out: number[] = []
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i)
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = ((cp - 0xd800) << 10) + (next - 0xdc00) + 0x10000
        i++
      }
    }
    if (cp <= 0x7f) {
      out.push(cp)
    } else if (cp <= 0x7ff) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    } else if (cp <= 0xffff) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      )
    }
  }
  return new Uint8Array(out)
}

function utf8Decode(bytes: Uint8Array): string {
  let out = ''
  let i = 0
  while (i < bytes.length) {
    const b0 = bytes[i++]
    if (b0 < 0x80) {
      out += String.fromCharCode(b0)
    } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      const b1 = bytes[i++]
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f))
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b1 = bytes[i++]
      const b2 = bytes[i++]
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f))
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b1 = bytes[i++]
      const b2 = bytes[i++]
      const b3 = bytes[i++]
      const cp =
        ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)
      const adj = cp - 0x10000
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff))
    }
  }
  return out
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0
  for (const c of chunks) total += c.length
  const merged = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    merged.set(c, off)
    off += c.length
  }
  return merged
}

function findHeaderEnd(buf: Uint8Array): number {
  for (let i = 0; i + 3 < buf.length; i++) {
    if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) {
      return i
    }
  }
  return -1
}

function parseHttpRaw(buf: Uint8Array): { status: number; bodyText: string; complete: boolean } {
  const hdrEnd = findHeaderEnd(buf)
  if (hdrEnd < 0) return { status: 0, bodyText: '', complete: false }

  const headerText = utf8Decode(buf.subarray(0, hdrEnd))
  const lines = headerText.split('\r\n')
  const statusMatch = (lines[0] ?? '').match(/HTTP\/\d\.\d\s+(\d+)/)
  const status = statusMatch ? Number.parseInt(statusMatch[1], 10) : 0

  let contentLength = -1
  for (let i = 1; i < lines.length; i++) {
    const colon = lines[i].indexOf(':')
    if (colon > 0) {
      const k = lines[i].slice(0, colon).trim().toLowerCase()
      if (k === 'content-length') {
        const parsed = Number.parseInt(lines[i].slice(colon + 1).trim(), 10)
        if (Number.isFinite(parsed) && parsed >= 0) contentLength = parsed
      }
    }
  }

  const bodyBytes = buf.subarray(hdrEnd + 4)
  if (contentLength >= 0) {
    if (bodyBytes.length < contentLength) {
      return { status, bodyText: '', complete: false }
    }
    return {
      status,
      bodyText: utf8Decode(bodyBytes.subarray(0, contentLength)),
      complete: true,
    }
  }
  return { status, bodyText: utf8Decode(bodyBytes), complete: false }
}

async function localTcpHttpRequest(
  method: 'GET' | 'POST',
  path: string,
  jsonBody?: string,
  timeoutMs = 2000,
): Promise<{ status: number; bodyText: string }> {
  const sock = new TcpSocket()
  const chunks: Uint8Array[] = []
  let settled = false

  return new Promise<{ status: number; bodyText: string }>((resolve, reject) => {
    let offData: (() => void) | null = null
    let offError: (() => void) | null = null
    let offClose: (() => void) | null = null

    const cleanup = () => {
      clearTimeout(timer)
      offData?.()
      offError?.()
      offClose?.()
      offData = null
      offError = null
      offClose = null
      void sock.close().catch(() => {})
    }

    const finishOk = (status: number, bodyText: string) => {
      if (settled) return
      settled = true
      cleanup()
      resolve({ status, bodyText })
    }

    const finishErr = (err: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err instanceof Error ? err : new Error(String(err)))
    }

    const timer = setTimeout(() => {
      finishErr(new Error('BRIDGE_TIMEOUT'))
    }, timeoutMs)

    offData = sock.onData(chunk => {
      if (settled) return
      chunks.push(chunk)
      const parsed = parseHttpRaw(concatBytes(chunks))
      if (parsed.complete) {
        finishOk(parsed.status, parsed.bodyText)
      }
    })

    offError = sock.onError(err => {
      const code = err?.code ? String(err.code) : ''
      const msg = err?.message ? String(err.message) : ''
      finishErr(new Error(code && msg ? `${code}: ${msg}` : code || msg || 'SOCKET_ERROR'))
    })

    offClose = sock.onClose(evt => {
      if (settled) return
      const merged = concatBytes(chunks)
      if (merged.length > 0) {
        const parsed = parseHttpRaw(merged)
        if (parsed.status > 0) {
          finishOk(parsed.status, parsed.bodyText)
          return
        }
      }
      const detail = evt?.errorCode || evt?.reason || 'CLOSED'
      finishErr(new Error(`SOCKET_CLOSED(${detail})`))
    })

    void (async () => {
      try {
        await sock.connect({
          host: LOCAL_BRIDGE_HOST,
          port: LOCAL_BRIDGE_PORT,
          tls: false,
          connectTimeoutMs: Math.min(1500, timeoutMs),
        })

        const bodyBytes = jsonBody ? utf8Encode(jsonBody) : new Uint8Array(0)
        const headers = [
          `${method} ${path} HTTP/1.1`,
          `Host: ${LOCAL_BRIDGE_HOST}:${LOCAL_BRIDGE_PORT}`,
          'Accept: application/json',
          'Connection: close',
        ]
        if (method === 'POST') {
          headers.push('Content-Type: application/json; charset=utf-8')
          headers.push(`Content-Length: ${bodyBytes.length}`)
        }
        const headBytes = utf8Encode(`${headers.join('\r\n')}\r\n\r\n`)
        const payload = bodyBytes.length > 0 ? concatBytes([headBytes, bodyBytes]) : headBytes
        await sock.send(payload)
      } catch (e) {
        finishErr(e)
      }
    })()
  })
}

export async function fetchLocalNowPlaying(): Promise<LocalNowPlayingSnapshot | null> {
  try {
    const resp = await localTcpHttpRequest('GET', '/now-playing', undefined, 2000)
    if (resp.status < 200 || resp.status >= 300) {
      lastBridgeError = `HTTP_${resp.status}`
      return null
    }
    const raw = JSON.parse(resp.bodyText) as Record<string, unknown>
    if (!raw || typeof raw !== 'object') {
      lastBridgeError = 'INVALID_JSON'
      return null
    }
    lastBridgeError = ''
    return {
      ok: toBool(raw.ok),
      bridgeEnabled: toBool(raw.bridgeEnabled),
      outputTarget: toStr(raw.outputTarget) || 'rapp',
      notificationAccess: toBool(raw.notificationAccess),
      active: toBool(raw.active),
      playing: toBool(raw.playing),
      playbackState: toNum(raw.playbackState, 0),
      packageName: toStr(raw.packageName),
      appName: toStr(raw.appName),
      title: toStr(raw.title),
      artist: toStr(raw.artist),
      album: toStr(raw.album),
      positionMs: Math.max(0, toNum(raw.positionMs, 0)),
      durationMs: Math.max(0, toNum(raw.durationMs, 0)),
      playbackSpeed: toNum(raw.playbackSpeed, 1) > 0 ? toNum(raw.playbackSpeed, 1) : 1,
      serverTimeMs: toNum(raw.serverTimeMs, Date.now()),
      hintPlatform: toStr(raw.hintPlatform),
      hintSongId: toStr(raw.hintSongId),
      hintSongMid: toStr(raw.hintSongMid),
    }
  } catch (e) {
    lastBridgeError = e instanceof Error ? e.message : String(e)
    console.warn('[LovelyLyrics] localBridge poll failed:', lastBridgeError)
    return null
  }
}

export async function sendLocalMediaControl(
  action: LocalMediaControlAction,
): Promise<LocalMediaControlResult> {
  try {
    const resp = await localTcpHttpRequest(
      'POST',
      '/control',
      JSON.stringify({ action }),
      3000,
    )
    const raw = JSON.parse(resp.bodyText || '{}') as Record<string, unknown>
    const ok = resp.status >= 200 && resp.status < 300 && toBool(raw.ok)
    return {
      ok,
      action,
      dispatched: toBool(raw.dispatched),
      error: toStr(raw.error) || (ok ? undefined : `HTTP_${resp.status}`),
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.warn('[LovelyLyrics] localBridge control failed:', msg)
    return {
      ok: false,
      action,
      dispatched: false,
      error: msg,
    }
  }
}
