import { AppFunction, AppToolDesc, paramDesc } from 'rapp'
import type { DisplayMode } from '../lyrics/lrcEngine.ts'
import { lyricsStore } from '../lyrics/store.ts'

@AppFunction(
  '歌词投屏（作者 Tokeii）雷鸟眼镜歌词提词与音乐同步工具，当用户说我正在听某首歌、帮我显示歌词、换个版本、暂停继续、切换双语罗马音或同步剪贴板分享链接时直接调用',
)
export class LyricsAppFunctions {
  @AppToolDesc(
    '搜索歌曲并立即将歌词投屏到雷鸟眼镜。当用户说「我正在听某某歌曲」「现在听的是XX」「打开XX的歌词」「放一首XX」时调用',
  )
  async show_song_lyrics(
    @paramDesc('歌名或歌手+歌名，例如：光良 童话、周杰伦 晴天、米津玄师 Lemon') query: string,
  ): Promise<{ ok: boolean; message: string; status: ReturnType<typeof lyricsStore.getSummaryStatus> }> {
    const message = await lyricsStore.searchAndPlayTop(query, 0, true)
    return {
      ok: !message.startsWith('未找到'),
      message,
      status: lyricsStore.getSummaryStatus(),
    }
  }

  @AppToolDesc(
    '切换到当前搜索结果的下一个候选版本。当用户说「换个版本」「不是这首」「换一版」「下一个版本」时调用',
  )
  async switch_song_version(): Promise<{
    ok: boolean
    message: string
    status: ReturnType<typeof lyricsStore.getSummaryStatus>
  }> {
    const message = await lyricsStore.switchToNextVersion()
    return {
      ok: !message.includes('没有更多') && !message.includes('失败'),
      message,
      status: lyricsStore.getSummaryStatus(),
    }
  }

  @AppToolDesc('读取手机剪贴板中的网易云音乐或QQ音乐分享链接、LRC歌词或文本并立即同步到眼镜提词')
  async sync_from_clipboard(): Promise<{
    ok: boolean
    message: string
    status: ReturnType<typeof lyricsStore.getSummaryStatus>
  }> {
    const message = await lyricsStore.loadFromClipboard(false)
    return {
      ok: !message.includes('失败') && message !== '剪贴板为空',
      message,
      status: lyricsStore.getSummaryStatus(),
    }
  }

  @AppToolDesc('控制眼镜歌词滚动：支持 play 播放、pause 暂停、toggle 切换、prev 上一句、next 下一句')
  control_lyrics(
    @paramDesc('控制动作：play、pause、toggle、prev、next') action: string,
  ): { ok: boolean; message: string; status: ReturnType<typeof lyricsStore.getSummaryStatus> } {
    const normalized = action.trim().toLowerCase()
    if (normalized === 'play' || normalized === 'resume') {
      lyricsStore.setPlaying(true)
    } else if (normalized === 'pause' || normalized === 'stop') {
      lyricsStore.setPlaying(false)
    } else if (normalized === 'prev' || normalized === 'previous') {
      lyricsStore.stepLine(-1)
    } else if (normalized === 'next') {
      lyricsStore.stepLine(1)
    } else {
      lyricsStore.togglePlayPause()
    }
    return {
      ok: true,
      message: `已执行 ${normalized}`,
      status: lyricsStore.getSummaryStatus(),
    }
  }

  @AppToolDesc('切换眼镜端歌词显示模式：bilingual 双语、romaji 罗马音、trilingual 三语、original 仅原词')
  set_lyrics_mode(
    @paramDesc('模式名称：bilingual、romaji、trilingual、original') mode: string,
  ): { ok: boolean; message: string; status: ReturnType<typeof lyricsStore.getSummaryStatus> } {
    const m = mode.trim().toLowerCase()
    const valid: DisplayMode =
      m === 'romaji' || m === 'trilingual' || m === 'original' ? m : 'bilingual'
    lyricsStore.setDisplayMode(valid)
    return {
      ok: true,
      message: `已切换显示模式为 ${valid}`,
      status: lyricsStore.getSummaryStatus(),
    }
  }

  @AppToolDesc('微调眼镜歌词提前或延后时间偏移（单位：秒，正数提前、负数延后）')
  adjust_lyrics_offset(
    @paramDesc('偏移增量秒数，例如 0.5 或 -1.0') delta_seconds: number,
  ): { ok: boolean; message: string; offsetLabel: string } {
    lyricsStore.adjustOffset(Math.round(delta_seconds * 1000))
    return {
      ok: true,
      message: `已调整时间偏移 ${delta_seconds} 秒`,
      offsetLabel: lyricsStore.offsetLabel.get(),
    }
  }

  @AppToolDesc('通过雷鸟插件反向控制手机真实音乐播放器（网易云/QQ音乐等）：支持 next 下一首、prev 上一首、pause 暂停、play 继续播放、toggle 切换')
  async control_music_player(
    @paramDesc('控播动作：next、prev、pause、play、toggle') action: string,
  ): Promise<{ ok: boolean; message: string; status: ReturnType<typeof lyricsStore.getSummaryStatus> }> {
    const normalized = action.trim().toLowerCase()
    const mapped =
      normalized === 'next' || normalized === 'prev' || normalized === 'pause' || normalized === 'play'
        ? normalized
        : 'toggle'
    const ok = await lyricsStore.sendPlayerControl(mapped)
    return {
      ok,
      message: ok ? `已向手机音乐播放器发送 ${mapped}` : '本机插件桥接未就绪',
      status: lyricsStore.getSummaryStatus(),
    }
  }

  @AppToolDesc('开启或静音暂停应用内默认听唱对齐与语音识歌功能')
  toggle_vocal_sync(
    @paramDesc('true 为开启听唱对齐，false 为静音暂停') enabled: boolean,
  ): { ok: boolean; message: string; status: ReturnType<typeof lyricsStore.getSummaryStatus> } {
    lyricsStore.toggleVocalSync(enabled)
    return {
      ok: true,
      message: enabled ? '已开启持续听唱对齐' : '已静音暂停听唱对齐',
      status: lyricsStore.getSummaryStatus(),
    }
  }
}
