import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchNetEaseLyrics } from '../src/lyrics/musicApi.ts'

test('request all three lyric tracks when no local revisions are cached', async t => {
  const track = { id: 'ne:123456', title: 'Test', artist: '', album: '', durationMs: 30000, source: 'netease' }
  t.mock.method(globalThis, 'fetch', async url => {
    const params = new URL(url).searchParams
    assert.equal(params.get('id'), '123456')
    // Simulate revision 1: requesting that same revision returns an empty string.
    const field = key => ({ version: 1, lyric: params.get(key) === '1' ? '' : `[00:01]${key}` })
    return Response.json({ code: 200, lrc: field('lv'), tlyric: field('tv'), romalrc: field('rv') })
  })

  const song = await fetchNetEaseLyrics(track)
  assert.deepEqual(song.lines, [{ timeMs: 1000, orig: 'lv', trans: 'tv', romaji: 'rv' }])
})
