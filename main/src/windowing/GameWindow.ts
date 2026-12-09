import type { BrowserWindow } from 'electron'
import { EventEmitter } from 'events'
import { OverlayController, AttachEvent } from 'electron-overlay-window'
import type { GnomeBridge, TargetState } from '../platform/gnome/GnomeBridge'

export interface GameWindow {
  on: (event: 'active-change', listener: (isActive: boolean) => void) => this
}
export class GameWindow extends EventEmitter {
  private _isActive = false
  private _isTracking = false
  private overlayWindow?: BrowserWindow
  private lastTarget?: TargetState
  private attachSent = false

  get bounds () { return OverlayController.targetBounds }

  get isActive () { return this._isActive }

  set isActive (active: boolean) {
    if (this.isActive !== active) {
      this._isActive = active
      this.emit('active-change', this._isActive)
    }
  }

  get uiSidebarWidth () {
    // sidebar is 370px at 800x600
    const ratio = 370 / 600
    return Math.round(this.bounds.height * ratio)
  }

  /**
   * @param bridge On GNOME with the game as a native Wayland window, the extension
   *   tracks the game window instead of electron-overlay-window's X11 tracking.
   */
  constructor (private bridge?: GnomeBridge) {
    super()
  }

  attach (window: BrowserWindow | undefined, title: string) {
    if (!this._isTracking) {
      this.overlayWindow = window
      OverlayController.events.on('focus', () => { this.isActive = true })
      OverlayController.events.on('blur', () => { this.isActive = false })
      // Still needed with the bridge: it makes the overlay override-redirect and
      // implements activateOverlay(). Its X11 tracking never finds a Wayland window.
      OverlayController.attachByTitle(window, title, { hasTitleBarOnMac: true })
      if (this.bridge) {
        this.bridge.on('target-state', this.handleTargetState)
        this.bridge.start(title)
      }
      this._isTracking = true
    }
  }

  onAttach (cb: (hasAccess: boolean | undefined) => void) {
    OverlayController.events.on('attach', (e: AttachEvent) => {
      cb(e.hasAccess)
    })
  }

  /** Gives keyboard focus to the overlay window. */
  activateOverlay () {
    OverlayController.activateOverlay()
  }

  /** Gives keyboard focus back to the game. */
  focusTarget () {
    if (this.bridge) {
      // OverlayController.focusTarget() would set X11 focus to the (unknown) X11 target,
      // i.e. to nothing. Do its JS-side part and let the compositor activate the game.
      ;(OverlayController as unknown as { focusNext?: string }).focusNext = 'target'
      this.overlayWindow?.setIgnoreMouseEvents(true)
      this.bridge.activateTarget()
    } else {
      OverlayController.focusTarget()
    }
  }

  screenshot () {
    return OverlayController.screenshot()
  }

  // Translates the extension's state into the events electron-overlay-window's
  // native X11 tracker would emit, so its overlay logic works unchanged.
  private handleTargetState = (state: TargetState) => {
    const prev = this.lastTarget
    this.lastTarget = state
    const events = OverlayController.events

    // Event order matches the native tracker: blur before detach, focus after attach.
    if (!state.attached) {
      if (this.attachSent) {
        this.attachSent = false
        if (prev?.focused) events.emit('blur')
        events.emit('detach')
      }
      return
    }

    if (!this.attachSent) {
      // Like the X11 tracker, attach when the game window first gets focus.
      if (!state.focused) return
      this.attachSent = true
      events.emit('attach', {
        hasAccess: undefined,
        isFullscreen: state.fullscreen,
        x: state.x,
        y: state.y,
        width: state.width,
        height: state.height
      } satisfies AttachEvent)
      events.emit('focus')
      return
    }

    if (!prev || state.x !== prev.x || state.y !== prev.y ||
        state.width !== prev.width || state.height !== prev.height) {
      events.emit('moveresize', { x: state.x, y: state.y, width: state.width, height: state.height })
    }
    if (!prev || state.fullscreen !== prev.fullscreen) {
      events.emit('fullscreen', { isFullscreen: state.fullscreen })
    }
    if (!prev || state.focused !== prev.focused) {
      events.emit(state.focused ? 'focus' : 'blur')
    }
  }
}
