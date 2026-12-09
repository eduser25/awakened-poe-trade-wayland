import { EventEmitter } from 'events'
import { EventType, UiohookKey } from 'uiohook-napi'
import type { UiohookKeyboardEvent, UiohookMouseEvent } from 'uiohook-napi'
import type { InputBackend, InputEvents, ShortcutRegistration } from '../InputBackend'
import type { GnomeBridge, KeyEvent, PointerState } from './GnomeBridge'
import type { Logger } from '../../RemoteLogger'
import { ModifierMask, shortcutToAccelerator } from './keys'

// Keys APT types into the game, by UiohookKey code. Must match the extension's allowlist.
const SENDABLE_KEYS: Record<number, string> = {
  [UiohookKey.Ctrl]: 'Ctrl',
  [UiohookKey.Shift]: 'Shift',
  [UiohookKey.Alt]: 'Alt',
  [UiohookKey.A]: 'A',
  [UiohookKey.C]: 'C',
  [UiohookKey.F]: 'F',
  [UiohookKey.V]: 'V',
  [UiohookKey.Enter]: 'Enter',
  [UiohookKey.Escape]: 'Escape',
  [UiohookKey.Home]: 'Home',
  [UiohookKey.Delete]: 'Delete',
  [UiohookKey.ArrowUp]: 'ArrowUp',
  [UiohookKey.ArrowLeft]: 'ArrowLeft',
  [UiohookKey.ArrowRight]: 'ArrowRight'
}

const MODIFIER_KEYS: Array<[mask: number, keycode: number]> = [
  [ModifierMask.SHIFT, UiohookKey.Shift],
  [ModifierMask.CONTROL, UiohookKey.Ctrl],
  [ModifierMask.ALT, UiohookKey.Alt]
]

// uiohook button numbers: 1 = left, 2 = right, 3 = middle
const BUTTONS: Array<[mask: number, button: number]> = [
  [ModifierMask.BUTTON1, 1],
  [ModifierMask.BUTTON3, 2],
  [ModifierMask.BUTTON2, 3]
]

/**
 * Input through the "PoE Overlay Bridge" GNOME Shell extension.
 *
 * - Shortcuts become GNOME accelerators, grabbed by the compositor only while the game is focused.
 * - Key presses are batched per tick and typed into the game by the compositor.
 *   Releases of keys this backend did not press are dropped: the game never saw the hotkey
 *   (the compositor consumed it), and releasing a key the user physically holds would
 *   corrupt the modifier state.
 * - The pointer stream (position, modifiers, buttons) is turned into uiohook-style
 *   mousemove/mousedown events and keydown/keyup events for Shift/Ctrl/Alt.
 *   Other keys are not observable, and wheel events are not delivered yet.
 */
export class GnomeInput implements InputBackend {
  readonly name = 'gnome'
  readonly supportsWheel = false

  private events = new EventEmitter()
  private handlers = new Map<string, () => void>()
  private cursor = { x: 0, y: 0 }
  private modifiers = 0
  private pending: KeyEvent[] = []
  private pressed = new Set<string>()

  constructor (
    private bridge: GnomeBridge,
    private logger: Logger
  ) {
    bridge.on('hotkey', (e) => {
      this.cursor = { x: e.x, y: e.y }
      this.handlers.get(e.accelerator)?.()
    })
    bridge.on('pointer', (e) => { this.handlePointer(e) })
  }

  start () {
    this.bridge.setPointerTracking(true)
  }

  on<K extends keyof InputEvents> (event: K, listener: InputEvents[K]) {
    this.events.on(event, listener)
  }

  removeListener<K extends keyof InputEvents> (event: K, listener: InputEvents[K]) {
    this.events.removeListener(event, listener)
  }

  async registerShortcuts (shortcuts: ShortcutRegistration[]): Promise<string[]> {
    this.handlers.clear()
    const failed: string[] = []
    const accelToShortcut = new Map<string, string>()
    for (const entry of shortcuts) {
      // Grabs are only active while the game is focused, so there is nothing to test.
      if (entry.testOnly) continue
      const accel = shortcutToAccelerator(entry.shortcut)
      if (accel === undefined) {
        failed.push(entry.shortcut)
        continue
      }
      this.handlers.set(accel, entry.handler)
      accelToShortcut.set(accel, entry.shortcut)
    }
    const failedAccels = await this.bridge.setHotkeys([...accelToShortcut.keys()])
    return failed.concat(failedAccels.map(accel => accelToShortcut.get(accel) ?? accel))
  }

  unregisterShortcuts () {
    this.handlers.clear()
    this.bridge.setHotkeys([]).catch(() => {})
  }

  keyTap (key: number, modifiers: number[] = []) {
    const name = SENDABLE_KEYS[key]
    const modNames = modifiers.map(m => SENDABLE_KEYS[m])
    if (name === undefined || modNames.includes(undefined as unknown as string)) {
      this.logger.write(`error [GnomeInput] Key ${key} (modifiers ${modifiers.join(',')}) cannot be sent on GNOME.`)
      return
    }
    for (const mod of modNames) this.queue(mod, true)
    this.queue(name, true)
    this.queue(name, false)
    for (const mod of [...modNames].reverse()) this.queue(mod, false)
  }

  keyToggle (key: number, toggle: 'down' | 'up') {
    const name = SENDABLE_KEYS[key]
    if (name === undefined) {
      // Releases of hotkey keys land here (e.g. "D" of Ctrl + D); they never reached the game.
      if (toggle === 'down') {
        this.logger.write(`error [GnomeInput] Key ${key} cannot be sent on GNOME.`)
      }
      return
    }
    this.queue(name, toggle === 'down')
  }

  cursorScreenPoint () {
    return { ...this.cursor }
  }

  private queue (name: string, pressed: boolean) {
    if (pressed) {
      this.pressed.add(name)
    } else {
      if (!this.pressed.has(name)) return
      this.pressed.delete(name)
    }
    if (this.pending.length === 0) {
      process.nextTick(() => { this.flush() })
    }
    this.pending.push([name, pressed])
  }

  private flush () {
    const events = this.pending
    this.pending = []
    // The extension releases everything at the end of each call.
    this.pressed.clear()
    if (!events.length) return
    this.bridge.sendKeys(events).then((sent) => {
      if (!sent) {
        this.logger.write('warn [GnomeInput] Keys not sent: the game window was not focused.')
      }
    }).catch(() => {})
  }

  private handlePointer (e: PointerState) {
    const prev = this.modifiers
    const moved = e.x !== this.cursor.x || e.y !== this.cursor.y
    this.modifiers = e.modifiers
    this.cursor = { x: e.x, y: e.y }

    for (const [mask, keycode] of MODIFIER_KEYS) {
      const was = (prev & mask) !== 0
      const is = (e.modifiers & mask) !== 0
      if (!was && is) {
        this.events.emit('keydown', this.keyboardEvent(EventType.EVENT_KEY_PRESSED, keycode))
      } else if (was && !is) {
        this.events.emit('keyup', this.keyboardEvent(EventType.EVENT_KEY_RELEASED, keycode))
      }
    }

    if (moved) {
      this.events.emit('mousemove', this.mouseEvent(EventType.EVENT_MOUSE_MOVED, 0))
    }

    for (const [mask, button] of BUTTONS) {
      if ((prev & mask) === 0 && (e.modifiers & mask) !== 0) {
        this.events.emit('mousedown', this.mouseEvent(EventType.EVENT_MOUSE_PRESSED, button))
      }
    }
  }

  private modifierFlags () {
    return {
      altKey: (this.modifiers & ModifierMask.ALT) !== 0,
      ctrlKey: (this.modifiers & ModifierMask.CONTROL) !== 0,
      metaKey: false,
      shiftKey: (this.modifiers & ModifierMask.SHIFT) !== 0
    }
  }

  private keyboardEvent (type: UiohookKeyboardEvent['type'], keycode: number): UiohookKeyboardEvent {
    return { type, time: Date.now(), ...this.modifierFlags(), keycode }
  }

  private mouseEvent (type: UiohookMouseEvent['type'], button: number): UiohookMouseEvent {
    return { type, time: Date.now(), ...this.modifierFlags(), x: this.cursor.x, y: this.cursor.y, button, clicks: button ? 1 : 0 }
  }
}
