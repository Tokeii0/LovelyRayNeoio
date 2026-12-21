import {
  Card,
  Column,
  Dimension,
  Image,
  LazyColumn,
  Progress,
  Row,
  Scroll,
  Space,
  Text,
  TextField,
  UIScene,
  phoneShell,
  state,
  type DesignTokenOverrides,
  type Size,
  type UI,
} from 'rapp'
import type { SongTrack } from '../lyrics/lrcEngine.ts'
import { lyricsStore, type LyricPreviewRow } from '../lyrics/store.ts'

// Obsidian Studio Console palette: refined dark hardware aesthetic with emerald optical accents
const PALETTE = {
  canvas: 0x090c0b,
  surface: 0x121816,
  surfaceSoft: 0x17201d,
  well: 0x192320,
  hudScreen: 0x060b09,
  accent: 0x00d49b,
  hudGreen: 0x44ff66,
  hudSub: 0x8be2b8,
  ink: 0xebf3f0,
  inkDark: 0x06140f,
  muted: 0x8fa39b,
  subtle: 0x5c7068,
  badgeBg: 0x0e2a21,
  noticeBg: 0x1b1811,
  noticeAccent: 0xf0a54b,
}

export class PhoneControlScene extends UIScene {
  private readonly viewW = state(390)
  private readonly cardW = state(358)
  private readonly innerW = state(330)
  private readonly clockBlockW = state(178)
  private readonly glassesPillW = state(144)
  private readonly bridgeTextW = state(272)
  private readonly titleBlockW = state(250)
  private readonly halfTileW = state(160)
  private readonly thirdBtnW = state(104)
  private readonly quarterBtnW = state(77)
  private readonly searchInputW = state(248)
  private readonly trackTextW = state(262)

  protected override designToken(): DesignTokenOverrides {
    return {
      colors: {
        primaryColor: PALETTE.accent,
      },
    }
  }

  protected override onCreate(): void {
    void phoneShell.setPage('歌词投屏', false)
    lyricsStore.refreshHud()
  }

  protected override onResize(size: Size): void {
    super.onResize(size)
    const w = Math.max(300, Math.round(size.width))
    this.viewW.set(w)
    const cw = Math.max(268, w - 32)
    this.cardW.set(cw)
    const iw = Math.max(240, cw - 28)
    this.innerW.set(iw)

    const gpW = Math.min(156, Math.round(iw * 0.45))
    this.glassesPillW.set(gpW)
    this.clockBlockW.set(Math.max(120, iw - gpW - 10))

    this.bridgeTextW.set(Math.max(160, iw - 56))
    this.titleBlockW.set(Math.max(150, iw - 76))
    this.halfTileW.set(Math.floor((iw - 10) / 2))
    this.thirdBtnW.set(Math.floor((iw - 16) / 3))
    this.quarterBtnW.set(Math.floor((iw - 21) / 4))
    this.searchInputW.set(Math.max(148, iw - 84))
    this.trackTextW.set(Math.max(160, iw - 56))
  }

  protected override buildContent(): UI {
    return Scroll({ axis: 'vertical' }, [
      Column({ align: 'center' }, [
        // 0. Top Telemetry Strip: Beijing Time (UTC+8) + Glasses HUD Status + Plugin Bridge Bar
        Card({ width: this.cardW, padding: 14 }, [
          Row({ align: 'center', justify: 'between' }, [
            // Beijing Time Block
            Row({ align: 'center' }, [
              Image({ res: '@icons/clock.svg', fit: 'fit' }).style({ width: 18, height: 18 }),
              Space(8),
              Column({}, [
                Text({ str: lyricsStore.beijingTimeHMS, maxLines: 1 }).style({
                  fontSize: 18,
                  textColor: PALETTE.ink,
                }),
                Text({ str: '北京时间 · UTC+8', maxLines: 1 }).style({
                  fontSize: 11,
                  textColor: PALETTE.muted,
                }),
              ]),
            ]).style({ width: this.clockBlockW }),
            Space(10),
            // Glasses Connection Pill
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: lyricsStore.glassesIconRes, fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(6),
              Text({ str: lyricsStore.glassesStatusBanner, maxLines: 1 }).style({
                fontSize: 12,
                textColor: lyricsStore.glassesPillFg,
              }),
            ]).style({
              width: this.glassesPillW,
              height: 36,
              padding: 8,
              background: lyricsStore.glassesPillBg,
              borderRadius: 18,
            }),
          ]).style({ width: this.innerW }),

          Space(10),

          // Plugin Local Bridge Status Row (tap to refresh)
          Row({ align: 'center', justify: 'between' }, [
            Row({ align: 'center' }, [
              Image({ res: lyricsStore.bridgeIconRes, fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(8),
              Text({ str: lyricsStore.bridgeStatusBanner, maxLines: 1 }).style({
                width: this.bridgeTextW,
                fontSize: 12,
                textColor: lyricsStore.bridgeBarTextColor,
              }),
            ]),
            Image({ res: '@icons/refresh.svg', fit: 'fit' }).style({
              width: 16,
              height: 16,
            }),
          ])
            .style({
              width: this.innerW,
              padding: 10,
              background: PALETTE.well,
              borderRadius: 10,
            })
            .onClick(() => lyricsStore.refreshLocalBridgeNow()),
        ]).style({ background: PALETTE.surface, borderRadius: 16 }),

        Space(10),

        // 0.5. Official SDK Limitation Notice & Author Attribution
        Card({ width: this.cardW, padding: 14 }, [
          Row({ align: 'center', justify: 'between' }, [
            Row({ align: 'center' }, [
              Image({ res: '@icons/info.svg', fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(6),
              Text({ str: '使用声明', maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.noticeAccent,
              }),
            ]),
            Text({ str: 'v0.0.1 · 作者 Tokeii', maxLines: 1, align: 'end' }).style({
              fontSize: 11,
              textColor: PALETTE.muted,
            }),
          ]).style({ width: this.innerW }),
          Space(6),
          Text({
            str: '因官方 SDK 限制，暂无法自动同步音频，可尝试分享音乐链接投屏歌词。',
            maxLines: 3,
          }).style({
            width: this.innerW,
            fontSize: 12,
            textColor: PALETTE.ink,
          }),
        ]).style({ background: PALETTE.noticeBg, borderRadius: 14 }),

        Space(12),

        // 1. Hero Now-Playing & Live RayNeo iO Optical HUD Mirror Card
        Card({ width: this.cardW, padding: 14 }, [
          Row({ align: 'center', justify: 'between' }, [
            Column({}, [
              Text({ str: lyricsStore.songTitle, maxLines: 1 }).style({
                width: this.titleBlockW,
                fontSize: 18,
                textColor: PALETTE.ink,
              }),
              Space(2),
              Text({ str: lyricsStore.songArtist, maxLines: 1 }).style({
                width: this.titleBlockW,
                fontSize: 12,
                textColor: PALETTE.muted,
              }),
            ]).style({ width: this.titleBlockW }),
            Space(8),
            Text({
              str: lyricsStore.songSourceBadge,
              maxLines: 1,
              align: 'center',
              gravity: 'center',
            }).style({
              width: 68,
              height: 26,
              fontSize: 11,
              textColor: PALETTE.accent,
              background: PALETTE.badgeBg,
              borderRadius: 13,
            }),
          ]).style({ width: this.innerW }),

          Space(12),

          // Live Optical HUD Stage (mirrors the real 540x220 green glasses emitter)
          Column({ align: 'center', justify: 'center' }, [
            Row({ align: 'center', justify: 'between' }, [
              Row({ align: 'center' }, [
                Image({ res: lyricsStore.hudStateIconRes, fit: 'fit' }).style({
                  width: 14,
                  height: 14,
                }),
                Space(6),
                Text({ str: lyricsStore.modeLabel, maxLines: 1 }).style({
                  fontSize: 11,
                  textColor: PALETTE.muted,
                }),
              ]),
              Text({ str: lyricsStore.hudTimeShort, maxLines: 1, align: 'end' }).style({
                fontSize: 11,
                textColor: PALETTE.muted,
              }),
            ]).style({ width: this.innerW }),
            Space(6),
            Progress({ value: lyricsStore.hudProgress, min: 0, max: 100 }).style({
              width: this.innerW,
              trackHeight: 2,
              trackColor: 0x103018,
              fillColor: PALETTE.hudGreen,
              borderRadius: 1,
            }),
            Space(12),
            Row({ align: 'center', justify: 'center' }, [
              Text({ str: '' }).style({
                width: lyricsStore.hudAccentW,
                height: 36,
                background: PALETTE.hudGreen,
                borderRadius: 2,
                opacity: lyricsStore.hudAccentOpacity,
              }),
              Space(lyricsStore.hudAccentGap),
              Column({ align: 'center', justify: 'center' }, [
                Text({
                  str: lyricsStore.hudMainLine,
                  maxLines: 2,
                  align: lyricsStore.hudTextAlign,
                  gravity: lyricsStore.hudTextGravity,
                }).style({
                  width: this.titleBlockW,
                  fontSize: 18,
                  textColor: PALETTE.hudGreen,
                }),
                Space(4),
                Text({
                  str: lyricsStore.hudSubLine,
                  maxLines: 2,
                  align: lyricsStore.hudTextAlign,
                  gravity: lyricsStore.hudTextGravity,
                }).style({
                  width: this.titleBlockW,
                  fontSize: 13,
                  textColor: PALETTE.hudSub,
                }),
              ]),
            ]).style({ width: this.innerW }),
            Space(10),
            Text({
              str: lyricsStore.hudBottomLeft,
              maxLines: 1,
              align: lyricsStore.hudBottomAlign,
            }).style({
              width: this.innerW,
              fontSize: 11,
              textColor: PALETTE.subtle,
              opacity: lyricsStore.hudBottomOpacity,
            }),
          ]).style({
            width: this.innerW,
            padding: 14,
            background: PALETTE.hudScreen,
            borderRadius: 14,
          }),

          Space(14),

          // Primary Music Player Transport Deck (SVG icons + tactile pills)
          Row({ align: 'center', justify: 'between' }, [
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: '@icons/prev.svg', fit: 'fit' }).style({ width: 18, height: 18 }),
              Space(6),
              Text({ str: '上一首', maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.ink,
              }),
            ])
              .style({
                width: this.thirdBtnW,
                height: 46,
                background: PALETTE.well,
                borderRadius: 12,
              })
              .onClick(() => void lyricsStore.sendPlayerControl('prev')),

            Space(8),

            Row({ align: 'center', justify: 'center' }, [
              Image({ res: lyricsStore.playerPlayIconRes, fit: 'fit' }).style({
                width: 18,
                height: 18,
              }),
              Space(6),
              Text({ str: lyricsStore.playerPlayPauseLabel, maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.inkDark,
              }),
            ])
              .style({
                width: this.thirdBtnW,
                height: 46,
                background: PALETTE.accent,
                borderRadius: 12,
              })
              .onClick(() => lyricsStore.handleGlassesConfirm()),

            Space(8),

            Row({ align: 'center', justify: 'center' }, [
              Text({ str: '下一首', maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.ink,
              }),
              Space(6),
              Image({ res: '@icons/next.svg', fit: 'fit' }).style({ width: 18, height: 18 }),
            ])
              .style({
                width: this.thirdBtnW,
                height: 46,
                background: PALETTE.well,
                borderRadius: 12,
              })
              .onClick(() => void lyricsStore.sendPlayerControl('next')),
          ]).style({ width: this.innerW }),

          Space(8),

          // Lyric Line Stepping Controls
          Row({ align: 'center', justify: 'between' }, [
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: '@icons/chevron_up.svg', fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(4),
              Text({ str: '上一句', maxLines: 1 }).style({
                fontSize: 12,
                textColor: PALETTE.muted,
              }),
            ])
              .style({
                width: this.thirdBtnW,
                height: 36,
                background: PALETTE.surfaceSoft,
                borderRadius: 10,
              })
              .onClick(() => lyricsStore.stepLine(-1)),

            Space(8),

            Row({ align: 'center', justify: 'center' }, [
              Image({ res: lyricsStore.lyricPlayIconRes, fit: 'fit' }).style({
                width: 14,
                height: 14,
              }),
              Space(5),
              Text({ str: lyricsStore.playPauseLabel, maxLines: 1 }).style({
                fontSize: 12,
                textColor: PALETTE.ink,
              }),
            ])
              .style({
                width: this.thirdBtnW,
                height: 36,
                background: PALETTE.surfaceSoft,
                borderRadius: 10,
              })
              .onClick(() => lyricsStore.togglePlayPause()),

            Space(8),

            Row({ align: 'center', justify: 'center' }, [
              Text({ str: '下一句', maxLines: 1 }).style({
                fontSize: 12,
                textColor: PALETTE.muted,
              }),
              Space(4),
              Image({ res: '@icons/chevron_down.svg', fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
            ])
              .style({
                width: this.thirdBtnW,
                height: 36,
                background: PALETTE.surfaceSoft,
                borderRadius: 10,
              })
              .onClick(() => lyricsStore.stepLine(1)),
          ]).style({ width: this.innerW }),

          Space(8),

          // Time Offset Fine-Tune & Candidate Version Switch
          Row({ align: 'center', justify: 'between' }, [
            Text({ str: '-0.5s', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 34,
                fontSize: 12,
                textColor: PALETTE.ink,
                background: PALETTE.surfaceSoft,
                borderRadius: 9,
              })
              .onClick(() => lyricsStore.adjustOffset(-500)),
            Space(7),
            Text({
              str: lyricsStore.offsetLabel,
              align: 'center',
              gravity: 'center',
              maxLines: 1,
            }).style({
              width: this.quarterBtnW,
              height: 34,
              fontSize: 11,
              textColor: PALETTE.muted,
            }),
            Space(7),
            Text({ str: '+0.5s', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 34,
                fontSize: 12,
                textColor: PALETTE.ink,
                background: PALETTE.surfaceSoft,
                borderRadius: 9,
              })
              .onClick(() => lyricsStore.adjustOffset(500)),
            Space(7),
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: '@icons/refresh.svg', fit: 'fit' }).style({
                width: 13,
                height: 13,
              }),
              Space(4),
              Text({ str: lyricsStore.versionButtonLabel, maxLines: 1 }).style({
                fontSize: 11,
                textColor: PALETTE.ink,
              }),
            ])
              .style({
                width: this.quarterBtnW,
                height: 34,
                background: PALETTE.surfaceSoft,
                borderRadius: 9,
              })
              .onClick(() => void lyricsStore.switchToNextVersion()),
          ]).style({ width: this.innerW }),
        ]).style({ background: PALETTE.surface, borderRadius: 16 }),

        Space(12),

        // 2. Smart Sync & Capture Hub (Voice Alignment + Share-Link Sync)
        Card({ width: this.cardW, padding: 14 }, [
          Row({ align: 'center' }, [
            Image({ res: lyricsStore.micIconRes, fit: 'fit' }).style({
              width: 18,
              height: 18,
            }),
            Space(8),
            Text({ str: '听唱对齐与分享同步', maxLines: 1 }).style({
              fontSize: 15,
              textColor: PALETTE.ink,
            }),
          ]).style({ width: this.innerW }),
          Space(6),
          Text({ str: lyricsStore.vocalLiveStatus, maxLines: 2 }).style({
            width: this.innerW,
            fontSize: 12,
            textColor: PALETTE.muted,
          }),
          Space(12),
          Row({ align: 'center', justify: 'between' }, [
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: lyricsStore.micIconRes, fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(6),
              Text({ str: lyricsStore.vocalToggleLabel, maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.ink,
              }),
            ])
              .style({
                width: this.halfTileW,
                height: 42,
                background: PALETTE.well,
                borderRadius: 11,
              })
              .onClick(() => lyricsStore.toggleVocalSync()),
            Space(10),
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: '@icons/glasses_on.svg', fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(6),
              Text({ str: lyricsStore.vocalMicLabel, maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.ink,
              }),
            ])
              .style({
                width: this.halfTileW,
                height: 42,
                background: PALETTE.well,
                borderRadius: 11,
              })
              .onClick(() => lyricsStore.cycleVocalMicPreference()),
          ]).style({ width: this.innerW }),
          Space(8),
          Row({ align: 'center', justify: 'between' }, [
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: '@icons/clipboard.svg', fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(6),
              Text({ str: '识别分享链接', maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.ink,
              }),
            ])
              .style({
                width: this.halfTileW,
                height: 42,
                background: PALETTE.well,
                borderRadius: 11,
              })
              .onClick(() => void lyricsStore.loadFromClipboard(false)),
            Space(10),
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: '@icons/bridge_on.svg', fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(6),
              Text({ str: lyricsStore.autoClipboardLabel, maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.ink,
              }),
            ])
              .style({
                width: this.halfTileW,
                height: 42,
                background: PALETTE.well,
                borderRadius: 11,
              })
              .onClick(() => lyricsStore.toggleAutoClipboardSync()),
          ]).style({ width: this.innerW }),
        ]).style({ background: PALETTE.surface, borderRadius: 16 }),

        Space(12),

        // 3. Song Library Search Card
        Card({ width: this.cardW, padding: 14 }, [
          Row({ align: 'center' }, [
            Image({ res: '@icons/search.svg', fit: 'fit' }).style({
              width: 18,
              height: 18,
            }),
            Space(8),
            Text({ str: '曲库搜索', maxLines: 1 }).style({
              fontSize: 15,
              textColor: PALETTE.ink,
            }),
          ]).style({ width: this.innerW }),
          Space(10),
          Row({ align: 'center', justify: 'between' }, [
            TextField({
              bind: lyricsStore.searchQuery,
              placeholder: '输入歌名或歌手，如 周杰伦 晴天',
            })
              .design({})
              .style({ width: this.searchInputW, height: 42, borderRadius: 11 }),
            Space(8),
            Row({ align: 'center', justify: 'center' }, [
              Image({ res: '@icons/search_dark.svg', fit: 'fit' }).style({
                width: 16,
                height: 16,
              }),
              Space(4),
              Text({ str: '搜索', maxLines: 1 }).style({
                fontSize: 13,
                textColor: PALETTE.inkDark,
              }),
            ])
              .style({
                width: 76,
                height: 42,
                background: PALETTE.accent,
                borderRadius: 11,
              })
              .onClick(() => void lyricsStore.performSearch()),
          ]).style({ width: this.innerW }),
          Space(8),
          // Quick Search Chips
          Row({ align: 'center', justify: 'between' }, [
            Text({ str: '晴天', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 30,
                fontSize: 12,
                textColor: PALETTE.muted,
                background: PALETTE.well,
                borderRadius: 15,
              })
              .onClick(() => void lyricsStore.performSearch('周杰伦 晴天')),
            Space(7),
            Text({ str: '童话', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 30,
                fontSize: 12,
                textColor: PALETTE.muted,
                background: PALETTE.well,
                borderRadius: 15,
              })
              .onClick(() => void lyricsStore.performSearch('光良 童话')),
            Space(7),
            Text({ str: 'Lemon', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 30,
                fontSize: 12,
                textColor: PALETTE.muted,
                background: PALETTE.well,
                borderRadius: 15,
              })
              .onClick(() => void lyricsStore.performSearch('米津玄師 Lemon')),
            Space(7),
            Text({ str: '稻香', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 30,
                fontSize: 12,
                textColor: PALETTE.muted,
                background: PALETTE.well,
                borderRadius: 15,
              })
              .onClick(() => void lyricsStore.performSearch('周杰伦 稻香')),
          ]).style({ width: this.innerW }),
          Space(8),
          Text({ str: lyricsStore.searchStatus, maxLines: 2 }).style({
            width: this.innerW,
            fontSize: 12,
            textColor: PALETTE.subtle,
          }),
          Space(8),
          LazyColumn<SongTrack>({
            data: lyricsStore.searchResults,
            key: item => item.id,
            space: 6,
            estimatedItemSize: 58,
            item: track =>
              Row({ align: 'center' }, [
                Image({ res: '@icons/music.svg', fit: 'fit' }).style({
                  width: 18,
                  height: 18,
                }),
                Space(10),
                Column({}, [
                  Text({
                    str: `${track.title}  [${track.source === 'qq' ? 'QQ' : '网易云'}]`,
                    maxLines: 1,
                  }).style({
                    width: this.trackTextW,
                    fontSize: 14,
                    textColor: PALETTE.ink,
                  }),
                  Space(2),
                  Text({
                    str: track.album ? `${track.artist} · ${track.album}` : track.artist,
                    maxLines: 1,
                  }).style({
                    width: this.trackTextW,
                    fontSize: 12,
                    textColor: PALETTE.muted,
                  }),
                ]),
              ])
                .style({
                  width: this.innerW,
                  padding: 10,
                  background: PALETTE.surfaceSoft,
                  borderRadius: 11,
                })
                .onClick(() => void lyricsStore.selectTrack(track)),
          }).style({ width: this.innerW, height: 176 }),
        ]).style({ background: PALETTE.surface, borderRadius: 16 }),

        Space(12),

        // 4. Glasses Display Mode & Typography Settings Card
        Card({ width: this.cardW, padding: 14 }, [
          Row({ align: 'center' }, [
            Image({ res: '@icons/sliders.svg', fit: 'fit' }).style({
              width: 18,
              height: 18,
            }),
            Space(8),
            Text({ str: '眼镜显示与字号', maxLines: 1 }).style({
              fontSize: 15,
              textColor: PALETTE.ink,
            }),
          ]).style({ width: this.innerW }),
          Space(10),
          Row({ align: 'center', justify: 'between' }, [
            Text({ str: '双语', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 36,
                fontSize: 12,
                textColor: lyricsStore.modeFgBilingual,
                background: lyricsStore.modeBgBilingual,
                borderRadius: 10,
              })
              .onClick(() => lyricsStore.setDisplayMode('bilingual')),
            Space(7),
            Text({ str: '罗马音', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 36,
                fontSize: 12,
                textColor: lyricsStore.modeFgRomaji,
                background: lyricsStore.modeBgRomaji,
                borderRadius: 10,
              })
              .onClick(() => lyricsStore.setDisplayMode('romaji')),
            Space(7),
            Text({ str: '三语', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 36,
                fontSize: 12,
                textColor: lyricsStore.modeFgTrilingual,
                background: lyricsStore.modeBgTrilingual,
                borderRadius: 10,
              })
              .onClick(() => lyricsStore.setDisplayMode('trilingual')),
            Space(7),
            Text({ str: '仅原词', align: 'center', gravity: 'center', maxLines: 1 })
              .style({
                width: this.quarterBtnW,
                height: 36,
                fontSize: 12,
                textColor: lyricsStore.modeFgOriginal,
                background: lyricsStore.modeBgOriginal,
                borderRadius: 10,
              })
              .onClick(() => lyricsStore.setDisplayMode('original')),
          ]).style({ width: this.innerW }),
          Space(8),
          // 3-Way Optical HUD Layout Selector (live switch on glasses)
            Row({ align: 'center', justify: 'between' }, [
              Text({ str: '多行歌词', align: 'center', gravity: 'center', maxLines: 1 })
                .style({
                  width: this.thirdBtnW,
                  height: 36,
                  fontSize: 12,
                  textColor: lyricsStore.layoutFgStudio,
                  background: lyricsStore.layoutBgStudio,
                  borderRadius: 10,
                })
                .onClick(() => lyricsStore.setHudLayout('studio')),
              Space(8),
              Text({ str: '影院三行', align: 'center', gravity: 'center', maxLines: 1 })
                .style({
                  width: this.thirdBtnW,
                  height: 36,
                  fontSize: 12,
                  textColor: lyricsStore.layoutFgCinema,
                  background: lyricsStore.layoutBgCinema,
                  borderRadius: 10,
                })
                .onClick(() => lyricsStore.setHudLayout('cinema')),
              Space(8),
              Text({ str: '纯净大字', align: 'center', gravity: 'center', maxLines: 1 })
                .style({
                  width: this.thirdBtnW,
                  height: 36,
                  fontSize: 12,
                  textColor: lyricsStore.layoutFgPure,
                  background: lyricsStore.layoutBgPure,
                  borderRadius: 10,
                })
                .onClick(() => lyricsStore.setHudLayout('pure')),
            ]).style({ width: this.innerW }),
            Space(8),
            Row({ align: 'center', justify: 'between' }, [
              Text({ str: '小字 22', align: 'center', gravity: 'center', maxLines: 1 })
                .style({
                  width: this.thirdBtnW,
                  height: 36,
                  fontSize: 12,
                  textColor: lyricsStore.fontFgS,
                  background: lyricsStore.fontBgS,
                  borderRadius: 10,
                })
                .onClick(() => lyricsStore.applyFontPreset('S')),
              Space(8),
              Text({ str: '标准 26', align: 'center', gravity: 'center', maxLines: 1 })
                .style({
                  width: this.thirdBtnW,
                  height: 36,
                  fontSize: 12,
                  textColor: lyricsStore.fontFgM,
                  background: lyricsStore.fontBgM,
                  borderRadius: 10,
                })
                .onClick(() => lyricsStore.applyFontPreset('M')),
              Space(8),
              Text({ str: '大字 30', align: 'center', gravity: 'center', maxLines: 1 })
                .style({
                  width: this.thirdBtnW,
                  height: 36,
                  fontSize: 12,
                  textColor: lyricsStore.fontFgL,
                  background: lyricsStore.fontBgL,
                  borderRadius: 10,
                })
                .onClick(() => lyricsStore.applyFontPreset('L')),
            ]).style({ width: this.innerW }),
        ]).style({ background: PALETTE.surface, borderRadius: 16 }),

        Space(12),

        // 5. Full Lyric Timeline Jump List
        Card({ width: this.cardW, padding: 14 }, [
          Row({ align: 'center' }, [
            Image({ res: '@icons/list.svg', fit: 'fit' }).style({
              width: 18,
              height: 18,
            }),
            Space(8),
            Text({ str: '歌词时间轴 · 点击跳转进度', maxLines: 1 }).style({
              fontSize: 15,
              textColor: PALETTE.ink,
            }),
          ]).style({ width: this.innerW }),
          Space(10),
          LazyColumn<LyricPreviewRow>({
            data: lyricsStore.lyricPreviewRows,
            key: row => String(row.index),
            space: 5,
            estimatedItemSize: 48,
            item: row =>
              Column({}, [
                Text({ str: `[${row.timeLabel}]  ${row.text}`, maxLines: 1 }).style({
                  width: this.innerW,
                  fontSize: 13,
                  textColor: PALETTE.ink,
                }),
                Text({ str: row.sub, maxLines: 1 }).style({
                  width: this.innerW,
                  fontSize: 11,
                  textColor: PALETTE.hudSub,
                }),
              ])
                .style({
                  width: this.innerW,
                  padding: 9,
                  background: PALETTE.surfaceSoft,
                  borderRadius: 9,
                })
                .onClick(() => lyricsStore.jumpToLine(row.index)),
          }).style({ width: this.innerW, height: 220 }),
        ]).style({ background: PALETTE.surface, borderRadius: 16 }),

        Space(14),
        Text({
          str: '歌词投屏 v0.0.1 · 作者 Tokeii',
          align: 'center',
          maxLines: 1,
        }).style({
          width: this.cardW,
          fontSize: 11,
          textColor: PALETTE.subtle,
        }),
        Space(24),
      ]).style({
        width: this.viewW,
        padding: 16,
        background: PALETTE.canvas,
      }),
    ]).style({
      width: Dimension.percent(1.0),
      height: Dimension.percent(1.0),
      background: PALETTE.canvas,
    })
  }
}
