import {
  Column,
  KeyEvent,
  Row,
  Space,
  Text,
  TouchEvent,
  UIScene,
  state,
  type InputEvent,
  type Size,
  type UI,
} from 'rapp'
import { lyricsStore } from '../lyrics/store.ts'

// RayNeo iO official optical see-through HUD palette:
// Pure black (#000000 = optical transparent) + single-green emitter (#44FF66) with opacity tiers.
const HUD_BG = 0x000000
const HUD_GREEN = 0x44ff66

// Ground-truth RayNeo iO SLP2 / LVGL renderer key codes (verified from host lvgl_host):
// Left/CCW = 37, Right/CW = 39, Up = 38, Down = 40, Enter/Click = 13, Escape/Back = 27
const KEY_CODE_LEFT = 37
const KEY_CODE_UP = 38
const KEY_CODE_RIGHT = 39
const KEY_CODE_DOWN = 40
const KEY_CODE_ENTER = 13
const KEY_CODE_ESCAPE = 27

export class GlassesLyricsScene extends UIScene {
  // RayNeo iO native canvas: 540 x 220, safe area x=[16,524), y=[8,212) -> 508 x 204
  private readonly viewportW = state(540)
  private readonly viewportH = state(220)
  private readonly contentW = state(508)
  private readonly headerLeftW = state(286)
  private readonly headerMidW = state(140)
  private readonly headerClockW = state(66)
  private readonly footerLeftW = state(308)
  private readonly footerRightW = state(192)

  private touchStartX = 0
  private touchStartY = 0
  private touchStartTime = 0

  protected override onCreate(): void {
    lyricsStore.refreshHud()
  }

  protected override onResize(size: Size): void {
    super.onResize(size)
    const w = Math.max(240, Math.round(size.width))
    const h = Math.max(160, Math.round(size.height))
    this.viewportW.set(w)
    this.viewportH.set(h)

    const cw = Math.max(200, w - 32)
    this.contentW.set(cw)

    const clockW = 66
    const midW = Math.min(144, Math.round(cw * 0.28))
    const leftW = Math.max(96, cw - midW - clockW - 16)
    this.headerClockW.set(clockW)
    this.headerMidW.set(midW)
    this.headerLeftW.set(leftW)

    const frw = Math.min(200, Math.round(cw * 0.39))
    this.footerRightW.set(frw)
    this.footerLeftW.set(Math.max(100, cw - frw - 8))
  }

  protected override onInputEvent(event: InputEvent): void {
    if (event instanceof KeyEvent) {
      if (event.repeat) return
      const k = (event.key ?? '').toLowerCase()
      const c = event.code
      console.log(`[LovelyLyrics] glasses key code=${c} key=${k}`)

      // Explicitly ignore Escape/Back so Host retains system back behavior
      if (c === KEY_CODE_ESCAPE || k === 'escape' || k === 'back') {
        return
      }

      // Knob counter-clockwise / Left / Up -> prev song (when bridge synced) or prev line
      if (c === KEY_CODE_LEFT || c === KEY_CODE_UP || k === 'arrowleft' || k === 'arrowup') {
        lyricsStore.handleGlassesStep(-1)
        return
      }

      // Knob clockwise / Right / Down -> next song (when bridge synced) or next line
      if (c === KEY_CODE_RIGHT || c === KEY_CODE_DOWN || k === 'arrowright' || k === 'arrowdown') {
        lyricsStore.handleGlassesStep(1)
        return
      }

      // Knob single click / Enter -> play/pause real music player (when synced) or lyrics
      if (c === KEY_CODE_ENTER || k === 'enter' || k === ' ') {
        lyricsStore.handleGlassesConfirm()
        return
      }

      if (k === 'm') {
        lyricsStore.cycleDisplayMode()
        return
      }
      if (k === 'v') {
        lyricsStore.toggleVocalSync()
        return
      }
      if (k === 'n') {
        void lyricsStore.switchToNextVersion()
        return
      }
    }

    if (event instanceof TouchEvent) {
      if (event.phase === 'start') {
        this.touchStartX = event.x
        this.touchStartY = event.y
        this.touchStartTime = Date.now()
      } else if (event.phase === 'end') {
        const dx = event.x - this.touchStartX
        const dy = event.y - this.touchStartY
        const dt = Date.now() - this.touchStartTime
        if (Math.abs(dx) > 36 || Math.abs(dy) > 36) {
          if (Math.abs(dx) >= Math.abs(dy)) {
            lyricsStore.handleGlassesStep(dx > 0 ? 1 : -1)
          } else {
            lyricsStore.handleGlassesStep(dy > 0 ? 1 : -1)
          }
        } else if (dt < 450) {
          lyricsStore.handleGlassesConfirm()
        }
      }
    }
  }

  protected override buildContent(): UI {
    // Strictly tuned to RayNeo iO 540x220 safe area (508x204), min font 18px,
    // pure #000000 background + #44FF66 single-green with crisp opacity hierarchy.
    return Column({ align: 'center', justify: 'between' }, [
      // Top Header (24px): Song Title | Progress/State | Beijing Time (HH:MM)
      Row({ align: 'center', justify: 'between' }, [
        Text({ str: lyricsStore.hudHeaderLeft, maxLines: 1 }).style({
          width: this.headerLeftW,
          height: 24,
          fontSize: 18,
          textColor: HUD_GREEN,
          opacity: 0.45,
        }),
        Space(8),
        Text({ str: lyricsStore.hudHeaderRight, maxLines: 1, align: 'end' }).style({
          width: this.headerMidW,
          height: 24,
          fontSize: 18,
          textColor: HUD_GREEN,
          opacity: 0.4,
        }),
        Space(8),
        Text({ str: lyricsStore.beijingTimeHM, maxLines: 1, align: 'end' }).style({
          width: this.headerClockW,
          height: 24,
          fontSize: 18,
          textColor: HUD_GREEN,
          opacity: 0.72,
        }),
      ]).style({ width: this.contentW, height: 24 }),

      // Center Lyrics Stage (fits cleanly inside remaining 148px)
      Column({ align: 'center', justify: 'center' }, [
        Text({
          str: lyricsStore.hudPrevLine,
          maxLines: 1,
          align: 'center',
          gravity: 'center',
        }).style({
          width: this.contentW,
          height: 24,
          fontSize: 18,
          textColor: HUD_GREEN,
          opacity: 0.35,
        }),
        Space(4),
        Text({
          str: lyricsStore.hudMainLine,
          maxLines: 2,
          align: 'center',
          gravity: 'center',
        }).style({
          width: this.contentW,
          fontSize: lyricsStore.glassesMainFontSize,
          textColor: HUD_GREEN,
          opacity: 1.0,
        }),
        Space(4),
        Text({
          str: lyricsStore.hudSubLine,
          maxLines: 1,
          align: 'center',
          gravity: 'center',
        }).style({
          width: this.contentW,
          height: 24,
          fontSize: lyricsStore.glassesSubFontSize,
          textColor: HUD_GREEN,
          opacity: 0.65,
        }),
        Space(4),
        Text({
          str: lyricsStore.hudNextLine,
          maxLines: 1,
          align: 'center',
          gravity: 'center',
        }).style({
          width: this.contentW,
          height: 24,
          fontSize: 18,
          textColor: HUD_GREEN,
          opacity: 0.4,
        }),
      ]).style({ width: this.contentW }),

      // Bottom Status Line (24px)
      Row({ align: 'center', justify: 'between' }, [
        Text({ str: lyricsStore.hudStatusText, maxLines: 1 }).style({
          width: this.footerLeftW,
          height: 24,
          fontSize: 18,
          textColor: HUD_GREEN,
          opacity: 0.45,
        }),
        Space(8),
        Text({ str: lyricsStore.hudHintRight, maxLines: 1, align: 'end' }).style({
          width: this.footerRightW,
          height: 24,
          fontSize: 18,
          textColor: HUD_GREEN,
          opacity: 0.35,
        }),
      ]).style({ width: this.contentW, height: 24 }),
    ]).style({
      width: this.viewportW,
      height: this.viewportH,
      padding: 8,
      background: HUD_BG,
    })
  }
}
