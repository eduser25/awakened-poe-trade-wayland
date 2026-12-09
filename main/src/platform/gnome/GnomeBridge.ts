// Client for the "PoE Overlay Bridge" GNOME Shell extension (gnome-extension/ in this repo).
//
// With the game running as a native Wayland window, an X11 client like APT cannot see the
// game window, grab keys while it is focused, or type into it. The extension does those
// things inside the compositor, scoped to the game window, and exposes them over D-Bus.

import { EventEmitter } from 'events'
import * as dbusNative from '@homebridge/dbus-native'
import type { Logger } from '../../RemoteLogger'

const DESTINATION = 'org.gnome.Shell'
const OBJECT_PATH = '/org/gnome/Shell/Extensions/PoeOverlayBridge'
const INTERFACE = 'org.gnome.Shell.Extensions.PoeOverlayBridge'
const SUPPORTED_API = 1
const DETECT_TIMEOUT_MS = 1500

export interface TargetState {
  attached: boolean
  focused: boolean
  x: number
  y: number
  width: number
  height: number
  fullscreen: boolean
}

export interface HotkeyEvent {
  accelerator: string
  x: number
  y: number
  modifiers: number
}

export interface PointerState {
  x: number
  y: number
  modifiers: number
}

/** One key event for SendKeys: key name from the extension's allowlist, pressed or released. */
export type KeyEvent = [key: string, pressed: boolean]

// The package's own typings do not cover the API used here.
interface DbusError { name: string, message: string }
interface DbusMessage {
  destination: string
  path: string
  interface: string
  member: string
  signature?: string
  body?: unknown[]
}
interface DbusConnection extends EventEmitter {
  end: () => void
}
interface DbusBus {
  connection: DbusConnection
  signals: EventEmitter
  invoke: (msg: DbusMessage, callback: (error: DbusError | null | undefined, ...values: unknown[]) => void) => void
  addMatch: (rule: string, callback?: (error: unknown) => void) => void
  mangle: (path: string, iface: string, member: string) => string
}
const dbus = dbusNative as unknown as { sessionBus: () => DbusBus }

export interface GnomeBridge {
  on: ((event: 'target-state', listener: (state: TargetState) => void) => this) &
    ((event: 'hotkey', listener: (e: HotkeyEvent) => void) => this) &
    ((event: 'pointer', listener: (e: PointerState) => void) => this)
}

export class GnomeBridge extends EventEmitter {
  private windowTitle?: string
  private hotkeys: string[] = []
  private pointerTracking = false

  /**
   * Connects to the extension if this is a Wayland session and the extension is enabled.
   * Returns undefined otherwise; callers then use the stock X11 input path.
   */
  static async connect (logger: Logger): Promise<GnomeBridge | undefined> {
    if (process.platform !== 'linux') return
    if (process.env.APT_GNOME_BRIDGE === '0') return
    if (!process.env.WAYLAND_DISPLAY && process.env.XDG_SESSION_TYPE !== 'wayland') return

    let bus: DbusBus
    try {
      bus = dbus.sessionBus()
    } catch (e) {
      logger.write(`error [GnomeBridge] Cannot connect to the session bus: ${(e as Error).message}`)
      return
    }
    bus.connection.on('error', (e: Error) => {
      logger.write(`error [GnomeBridge] D-Bus connection: ${e.message}`)
    })

    let version: number
    try {
      const [v] = await withTimeout(call(bus, 'GetVersion'), DETECT_TIMEOUT_MS)
      version = v as number
    } catch (e) {
      logger.write(`info [GnomeBridge] GNOME extension "PoE Overlay Bridge" not found (${(e as Error).message}). Using the X11 input path, which only works if the game runs under XWayland.`)
      bus.connection.end()
      return
    }
    if (version !== SUPPORTED_API) {
      logger.write(`error [GnomeBridge] Extension API version ${version} is not supported (expected ${SUPPORTED_API}). Update the extension and the app together.`)
      bus.connection.end()
      return
    }

    logger.write(`info [GnomeBridge] Using GNOME extension "PoE Overlay Bridge" (API ${version}).`)
    return new GnomeBridge(bus, logger)
  }

  private constructor (
    private bus: DbusBus,
    private logger: Logger
  ) {
    super()
    bus.addMatch(`type='signal',interface='${INTERFACE}',path='${OBJECT_PATH}'`)

    this.onSignal('TargetState', ([attached, focused, x, y, width, height, fullscreen]) => {
      this.emit('target-state', {
        attached: Boolean(attached),
        focused: Boolean(focused),
        x: x as number,
        y: y as number,
        width: width as number,
        height: height as number,
        fullscreen: Boolean(fullscreen)
      } satisfies TargetState)
    })
    this.onSignal('Hotkey', ([accelerator, x, y, modifiers]) => {
      this.emit('hotkey', { accelerator, x, y, modifiers } as HotkeyEvent)
    })
    this.onSignal('Pointer', ([x, y, modifiers]) => {
      this.emit('pointer', { x, y, modifiers } as PointerState)
    })
    this.onSignal('Enabled', () => {
      this.logger.write('info [GnomeBridge] Extension restarted, registering again.')
      this.resync()
    })
  }

  start (windowTitle: string) {
    this.windowTitle = windowTitle
    this.invoke('Start', 's', [windowTitle])
  }

  /** Grabs the accelerators while the game is focused. Resolves with the ones that could not be grabbed. */
  async setHotkeys (accelerators: string[]): Promise<string[]> {
    this.hotkeys = accelerators
    try {
      const [failed] = await call(this.bus, 'SetHotkeys', 'as', [accelerators])
      return failed as string[]
    } catch (e) {
      this.logger.write(`error [GnomeBridge] SetHotkeys: ${(e as Error).message}`)
      return accelerators
    }
  }

  /** Types into the game window. Resolves false if the game was not focused. */
  async sendKeys (events: KeyEvent[]): Promise<boolean> {
    try {
      const [sent] = await call(this.bus, 'SendKeys', 'a(sb)', [events])
      return Boolean(sent)
    } catch (e) {
      this.logger.write(`error [GnomeBridge] SendKeys: ${(e as Error).message}`)
      return false
    }
  }

  activateTarget () {
    this.invoke('ActivateTarget')
  }

  setPointerTracking (enabled: boolean) {
    this.pointerTracking = enabled
    this.invoke('SetPointerTracking', 'b', [enabled])
  }

  private resync () {
    if (this.windowTitle !== undefined) this.invoke('Start', 's', [this.windowTitle])
    this.invoke('SetHotkeys', 'as', [this.hotkeys])
    this.invoke('SetPointerTracking', 'b', [this.pointerTracking])
  }

  private invoke (member: string, signature?: string, body?: unknown[]) {
    call(this.bus, member, signature, body).catch((e: Error) => {
      this.logger.write(`error [GnomeBridge] ${member}: ${e.message}`)
    })
  }

  private onSignal (member: string, handler: (body: unknown[]) => void) {
    this.bus.signals.on(this.bus.mangle(OBJECT_PATH, INTERFACE, member), (body: unknown[]) => {
      handler(body ?? [])
    })
  }
}

function call (bus: DbusBus, member: string, signature?: string, body?: unknown[]): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    bus.invoke({
      destination: DESTINATION,
      path: OBJECT_PATH,
      interface: INTERFACE,
      member,
      ...(signature ? { signature, body } : {})
    }, (error, ...values) => {
      if (error) {
        reject(new Error(`${error.name}: ${error.message}`))
      } else {
        resolve(values)
      }
    })
  })
}

function withTimeout<T> (promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no reply in ${ms} ms`)), ms)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error: unknown) => { clearTimeout(timer); reject(error) }
    )
  })
}
