import { appContext } from 'rapp'
import { LyricsAppFunctions } from './functions/lyricsFunctions.ts'
import { lyricsStore } from './lyrics/store.ts'
import { GlassesLyricsScene } from './scenes/GlassesLyricsScene.ts'
import { PhoneControlScene } from './scenes/PhoneControlScene.ts'

export async function main(_argv: string[]): Promise<void> {
  await lyricsStore.init()

  // Register official RayNeo Park AppFunctions for XiaoLei / Bailian Realtime Voice Agent
  try {
    const reg = await appContext.provideAppFunction(new LyricsAppFunctions())
    console.log(`[LovelyLyrics] registered ${reg.functions.length} AppFunctions`)
  } catch (err) {
    console.warn('[LovelyLyrics] provideAppFunction skipped:', String(err))
  }

  try {
    await appContext.runScene(GlassesLyricsScene, { on: 'glasses' })
    const vis = appContext.isSceneVisible('glasses')
    console.log(`[LovelyLyrics] glasses scene started, visible=${vis}`)
    lyricsStore.updateGlassesVisibility(vis)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[LovelyLyrics] glasses scene failed:', msg)
    lyricsStore.updateGlassesVisibility(false, `眼镜投屏异常：${msg}`)
  }

  try {
    await appContext.runScene(PhoneControlScene, { on: 'phone' })
    console.log(`[LovelyLyrics] phone scene started, visible=${appContext.isSceneVisible('phone')}`)
  } catch (err) {
    console.warn('[LovelyLyrics] phone scene deferred:', String(err))
  }

  // Probe local plugin bridge first (smart mic handoff) and start vocal sync only if needed
  void lyricsStore.startDefaultVocalSyncIfReady()
}
