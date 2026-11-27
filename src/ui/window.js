import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { icon } from './icons.js'

export function wireWindow(button, exitButton, report) {
  const win = isTauri() ? getCurrentWindow() : null
  let busy = false
  async function fullscreen() {
    return win ? win.isFullscreen() : Boolean(document.fullscreenElement)
  }
  async function refresh() {
    const full = await fullscreen()
    const action = full ? '窗口模式' : '全屏模式'
    button.innerHTML = icon(full ? 'window' : 'expand',16) + '<span>'+action+'</span>'
    button.setAttribute('aria-label', action)
    button.title = action + '（F11）'
  }
  async function toggle(onlyExit = false) {
    if (busy) return
    busy = true
    try {
      const full = await fullscreen()
      if (onlyExit && !full) return
      if (win) await win.setFullscreen(!full)
      else if (full) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      await refresh()
    } catch (error) {
      report('窗口切换失败，' + String(error))
    } finally { busy = false }
  }
  button.addEventListener('click', () => toggle())
  exitButton.hidden = !win
  if (win) exitButton.addEventListener('click', () => win.close().catch(error => report(String(error))))
  document.addEventListener('fullscreenchange', refresh)
  document.addEventListener('keydown', e => {
    if (e.repeat) return
    if (e.key === 'F11') { e.preventDefault(); toggle() }
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) toggle(true)
  })
  refresh().catch(error => report('无法读取窗口状态，' + String(error)))
}
