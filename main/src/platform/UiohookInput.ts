import type { EventEmitter } from 'events'
import { globalShortcut, screen } from 'electron'
import { uIOhook } from 'uiohook-napi'
import { KeyToElectron } from '../../../ipc/KeyToCode'
import type { InputBackend, InputEvents, ShortcutRegistration } from './InputBackend'

/** Stock input path: uiohook-napi for events and key presses, Electron for global shortcuts. */
export class UiohookInput implements InputBackend {
  readonly name = 'uiohook'
  readonly supportsWheel = true

  start () {
    uIOhook.start()
  }

  on<K extends keyof InputEvents> (event: K, listener: InputEvents[K]) {
    ;(uIOhook as EventEmitter).on(event, listener)
  }

  removeListener<K extends keyof InputEvents> (event: K, listener: InputEvents[K]) {
    ;(uIOhook as EventEmitter).removeListener(event, listener)
  }

  async registerShortcuts (shortcuts: ShortcutRegistration[]): Promise<string[]> {
    const failed: string[] = []
    for (const entry of shortcuts) {
      const accelerator = shortcutToElectron(entry.shortcut)
      if (!globalShortcut.register(accelerator, entry.handler)) {
        failed.push(entry.shortcut)
      }
      if (entry.testOnly) {
        globalShortcut.unregister(accelerator)
      }
    }
    return failed
  }

  unregisterShortcuts () {
    globalShortcut.unregisterAll()
  }

  keyTap (key: number, modifiers: number[] = []) {
    uIOhook.keyTap(key, modifiers)
  }

  keyToggle (key: number, toggle: 'down' | 'up') {
    uIOhook.keyToggle(key, toggle)
  }

  cursorScreenPoint () {
    return screen.getCursorScreenPoint()
  }
}

function shortcutToElectron (shortcut: string) {
  return shortcut
    .split(' + ')
    .map(k => KeyToElectron[k as keyof typeof KeyToElectron])
    .join('+')
}
