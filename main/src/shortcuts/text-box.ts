import { UiohookKey as Key } from 'uiohook-napi'
import process from 'process';
import type { HostClipboard } from './HostClipboard'
import type { OverlayWindow } from '../windowing/OverlayWindow'
import type { InputBackend } from '../platform/InputBackend'

const PLACEHOLDER_LAST = '@last'
const AUTO_CLEAR = [
  '#', // Global
  '%', // Party
  '@', // Whisper
  '$', // Trade
  '&', // Guild
  '/' // Command
]

export function typeInChat (text: string, send: boolean, clipboard: HostClipboard, input: InputBackend) {
  clipboard.restoreShortly((clipboard) => {
    const modifiers = process.platform === 'darwin' ? [Key.Meta] : [Key.Ctrl]

    if (text.startsWith(PLACEHOLDER_LAST)) {
      text = text.slice(`${PLACEHOLDER_LAST} `.length)
      clipboard.writeText(text)
      input.keyTap(Key.Enter, modifiers)
    } else if (text.endsWith(PLACEHOLDER_LAST)) {
      text = text.slice(0, -PLACEHOLDER_LAST.length)
      clipboard.writeText(text)
      input.keyTap(Key.Enter, modifiers)
      input.keyTap(Key.Home)
      // press twice to focus input when using controller
      input.keyTap(Key.Home)
      input.keyTap(Key.Delete)
    } else {
      clipboard.writeText(text)
      input.keyTap(Key.Enter)
      if (!AUTO_CLEAR.includes(text[0])) {
        input.keyTap(Key.A, modifiers)
      }
    }

    input.keyTap(Key.V, modifiers)

    if (send) {
      input.keyTap(Key.Enter)
      // restore the last chat
      input.keyTap(Key.Enter)
      input.keyTap(Key.ArrowUp)
      input.keyTap(Key.ArrowUp)
      input.keyTap(Key.Escape)
    }
  })
}

export function stashSearch (
  text: string,
  clipboard: HostClipboard,
  overlay: OverlayWindow,
  input: InputBackend
) {
  clipboard.restoreShortly((clipboard) => {
    overlay.assertGameActive()
    clipboard.writeText(text)
    input.keyTap(Key.F, [Key.Ctrl])
    input.keyTap(Key.V, [process.platform === 'darwin' ? Key.Meta : Key.Ctrl])
    input.keyTap(Key.Enter)
  })
}
