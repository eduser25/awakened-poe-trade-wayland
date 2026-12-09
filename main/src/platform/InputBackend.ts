// Global input for APT: hotkeys, synthetic key presses into the game, and the
// keyboard/mouse events APT watches (Alt to hide, widget areas, stash scroll).
//
// Two implementations:
// - UiohookInput: the stock path (uiohook-napi + Electron globalShortcut), for Windows,
//   macOS and Linux with the game on X11/XWayland.
// - GnomeInput: GNOME with the game as a native Wayland window, through the
//   "PoE Overlay Bridge" GNOME Shell extension.

import type { Point } from 'electron'
import type { UiohookKeyboardEvent, UiohookMouseEvent, UiohookWheelEvent } from 'uiohook-napi'

export interface ShortcutRegistration {
  /** APT shortcut string, e.g. "Ctrl + D" */
  shortcut: string
  /** Only check that the shortcut can be registered, then release it. */
  testOnly: boolean
  handler: () => void
}

export interface InputEvents {
  keydown: (e: UiohookKeyboardEvent) => void
  keyup: (e: UiohookKeyboardEvent) => void
  mousemove: (e: UiohookMouseEvent) => void
  mousedown: (e: UiohookMouseEvent) => void
  wheel: (e: UiohookWheelEvent) => void
}

export interface InputBackend {
  readonly name: string

  /** Whether `wheel` events are delivered (needed for stash tab scrolling). */
  readonly supportsWheel: boolean

  start: () => void

  on: <K extends keyof InputEvents>(event: K, listener: InputEvents[K]) => void
  removeListener: <K extends keyof InputEvents>(event: K, listener: InputEvents[K]) => void

  /**
   * Registers global shortcuts (active while the game is focused; the caller
   * registers on game focus and unregisters on blur).
   * Resolves with the shortcuts that could not be registered.
   */
  registerShortcuts: (shortcuts: ShortcutRegistration[]) => Promise<string[]>
  unregisterShortcuts: () => void

  /** Key codes are UiohookKey values. */
  keyTap: (key: number, modifiers?: number[]) => void
  keyToggle: (key: number, toggle: 'down' | 'up') => void

  /** Pointer position in screen coordinates, as of the latest input event. */
  cursorScreenPoint: () => Point
}
