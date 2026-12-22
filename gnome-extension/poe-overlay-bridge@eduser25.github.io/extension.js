// PoE Overlay Bridge: GNOME Shell side of the GNOME/Wayland support in the Awakened PoE Trade
// fork (Path of Exile 1) and the Exiled Exchange 2 fork (Path of Exile 2). Both can be
// connected at once; each gets its own session.
//
// On GNOME/Wayland a regular client cannot see other windows, grab global keys or type into
// another window. This extension does exactly those three things, scoped to the game window:
//
//   - finds the game window by exact title and reports its focus, position and size; only titles
//     from the window-titles setting can be targeted, so a client cannot aim the other features at
//     an unrelated window such as a terminal;
//   - grabs the client's hotkeys only while the game window is focused;
//   - types keys from a small allowlist, and only while the game window is focused;
//   - streams the pointer position and modifier/button state, only while the game window or the
//     client's own window is focused, and only if the client asked for it.
//
// D-Bus: exported on gnome-shell's own connection (destination org.gnome.Shell).
// Every caller gets its own session, removed with all its grabs and pressed keys when the caller
// disconnects. Signals are sent only to the session's owner, never broadcast.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const API_VERSION = 1;
const OBJECT_PATH = '/org/gnome/Shell/Extensions/PoeOverlayBridge';
const IFACE_NAME = 'org.gnome.Shell.Extensions.PoeOverlayBridge';

const KEY_STEP_MS = 10;
const POINTER_POLL_MS = 16;

// Keys a client may type into the game: everything Awakened PoE Trade and Exiled Exchange 2 send
// (item copy, chat macros, stash search, stash tab scrolling). evdev codes.
const SENDABLE_KEYS = {
    Ctrl: 29, Shift: 42, Alt: 56,
    A: 30, C: 46, F: 33, V: 47,
    Enter: 28, Escape: 1, Home: 102, Delete: 111,
    ArrowUp: 103, ArrowLeft: 105, ArrowRight: 106,
};

const IFACE_XML = `
<node>
  <interface name="${IFACE_NAME}">
    <method name="GetVersion">
      <arg type="u" direction="out" name="version"/>
    </method>
    <method name="Start">
      <arg type="s" direction="in" name="windowTitle"/>
    </method>
    <method name="Stop"/>
    <method name="SetHotkeys">
      <arg type="as" direction="in" name="accelerators"/>
      <arg type="as" direction="out" name="failed"/>
    </method>
    <method name="SendKeys">
      <arg type="a(sb)" direction="in" name="events"/>
      <arg type="b" direction="out" name="sent"/>
    </method>
    <method name="ActivateTarget">
      <arg type="b" direction="out" name="activated"/>
    </method>
    <method name="SetPointerTracking">
      <arg type="b" direction="in" name="enabled"/>
    </method>
    <!-- Broadcast when the extension (re)starts: clients must call Start again. -->
    <signal name="Enabled">
      <arg type="u" name="version"/>
    </signal>
    <signal name="TargetState">
      <arg type="b" name="attached"/>
      <arg type="b" name="focused"/>
      <arg type="i" name="x"/>
      <arg type="i" name="y"/>
      <arg type="i" name="width"/>
      <arg type="i" name="height"/>
      <arg type="b" name="fullscreen"/>
    </signal>
    <signal name="Hotkey">
      <arg type="s" name="accelerator"/>
      <arg type="i" name="x"/>
      <arg type="i" name="y"/>
      <arg type="u" name="modifiers"/>
    </signal>
    <signal name="Pointer">
      <arg type="i" name="x"/>
      <arg type="i" name="y"/>
      <arg type="u" name="modifiers"/>
    </signal>
  </interface>
</node>`;

function log(msg) {
    console.log(`[poe-overlay-bridge] ${msg}`);
}

function allWindows() {
    return global.get_window_actors()
        .map(actor => actor.meta_window)
        .filter(win => win && !win.is_override_redirect());
}

function sleep(timeouts, ms) {
    return new Promise(resolve => {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            timeouts.delete(id);
            resolve();
            return GLib.SOURCE_REMOVE;
        });
        timeouts.add(id);
    });
}

class Session {
    constructor(bridge, sender) {
        this._bridge = bridge;
        this.sender = sender;
        this.pid = 0;
        this.title = null;

        this._target = null;
        this._targetSignals = [];
        this._focused = false;
        this._lastState = '';

        this._hotkeys = [];
        this._grabs = new Map(); // binding action -> {accel, name}

        this._pointerWanted = false;
        this._pointerTimer = 0;
        this._lastPointer = '';

        this._pressed = new Set(); // evdev codes currently held by this session
        this._sendChain = Promise.resolve();
        this._timeouts = new Set();
        this._destroyed = false;

        this._watchId = Gio.bus_watch_name_on_connection(Gio.DBus.session, sender,
            Gio.BusNameWatcherFlags.NONE, null, () => bridge.endSession(sender));

        Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
            'org.freedesktop.DBus', 'GetConnectionUnixProcessID',
            new GLib.Variant('(s)', [sender]), new GLib.VariantType('(u)'),
            Gio.DBusCallFlags.NONE, -1, null, (conn, res) => {
                try {
                    [this.pid] = conn.call_finish(res).deepUnpack();
                } catch (e) {
                    log(`cannot get pid of ${sender}: ${e.message}`);
                }
                this._updatePointerTimer();
            });
    }

    destroy() {
        this._destroyed = true;
        this._ungrab();
        this._releaseAll();
        this._stopPointerTimer();
        this._detach();
        for (const id of this._timeouts)
            GLib.source_remove(id);
        this._timeouts.clear();
        if (this._watchId) {
            Gio.bus_unwatch_name(this._watchId);
            this._watchId = 0;
        }
    }

    _emit(name, signature, values) {
        if (this._destroyed)
            return;
        try {
            Gio.DBus.session.emit_signal(this.sender, OBJECT_PATH, IFACE_NAME, name,
                new GLib.Variant(signature, values));
        } catch (e) {
            log(`emit ${name} failed: ${e.message}`);
        }
    }

    // ---- target window ----

    start(title) {
        this.title = title;
        this._detach();
        const focus = global.display.focus_window;
        const match = this.matches(focus) ? focus : allWindows().find(w => this.matches(w));
        if (match)
            this._attach(match);
        this.update();
    }

    stop() {
        this.title = null;
        this._detach();
        this.update();
    }

    matches(win) {
        return !!win && this.title !== null && this._bridge.isAllowedTitle(this.title) &&
            !win.is_override_redirect() && win.get_title() === this.title;
    }

    // Called by the bridge on focus changes, new windows and title changes.
    consider(win) {
        if (this.matches(win) && win !== this._target) {
            this._detach();
            this._attach(win);
        }
        this.update();
    }

    _attach(win) {
        this._target = win;
        const update = () => this.update();
        this._targetSignals = [
            win.connect('position-changed', update),
            win.connect('size-changed', update),
            win.connect('notify::fullscreen', update),
            win.connect('notify::minimized', update),
            win.connect('notify::title', update),
            win.connect('unmanaged', () => {
                this._detach();
                this.update();
            }),
        ];
        log(`attached "${win.get_title()}" for ${this.sender}`);
    }

    _detach() {
        if (this._target) {
            for (const id of this._targetSignals)
                this._target.disconnect(id);
        }
        this._target = null;
        this._targetSignals = [];
    }

    update() {
        if (this._destroyed)
            return;
        const target = this._target && this.matches(this._target) ? this._target : null;
        const focused = !!target && global.display.focus_window === target;
        if (focused !== this._focused) {
            this._focused = focused;
            if (focused)
                this._grab();
            else
                this._ungrab();
        }
        this._updatePointerTimer();

        let state;
        if (target) {
            const r = target.get_frame_rect();
            state = [true, focused, r.x, r.y, r.width, r.height, target.is_fullscreen()];
        } else {
            state = [false, false, 0, 0, 0, 0, false];
        }
        const key = JSON.stringify(state);
        if (key !== this._lastState) {
            this._lastState = key;
            this._emit('TargetState', '(bbiiiib)', state);
        }
    }

    activateTarget() {
        if (!this._target)
            return false;
        this._target.activate(global.display.get_current_time_roundtrip());
        return true;
    }

    // ---- hotkeys ----

    setHotkeys(accels) {
        this._ungrab();
        this._hotkeys = [...new Set(accels)];
        const failed = [];
        if (this._focused)
            failed.push(...this._grab());
        return failed;
    }

    _grab() {
        const failed = [];
        for (const accel of this._hotkeys) {
            const action = global.display.grab_accelerator(accel, Meta.KeyBindingFlags.NONE);
            if (action === Meta.KeyBindingAction.NONE) {
                failed.push(accel);
                continue;
            }
            const name = Meta.external_binding_name_for_action(action);
            Main.wm.allowKeybinding(name, Shell.ActionMode.NORMAL);
            this._grabs.set(action, {accel, name});
            this._bridge.ownAction(action, this);
        }
        if (failed.length)
            log(`could not grab ${JSON.stringify(failed)} for ${this.sender}`);
        return failed;
    }

    _ungrab() {
        for (const [action, {name}] of this._grabs) {
            global.display.ungrab_accelerator(action);
            Main.wm.allowKeybinding(name, Shell.ActionMode.NONE);
            this._bridge.disownAction(action);
        }
        this._grabs.clear();
    }

    onAccelerator(action) {
        const grab = this._grabs.get(action);
        if (!grab || !this._focused)
            return;
        const [x, y, mods] = global.get_pointer();
        this._emit('Hotkey', '(siiu)', [grab.accel, x, y, mods]);
    }

    // ---- key injection ----

    sendKeys(events) {
        for (const [name] of events) {
            if (!(name in SENDABLE_KEYS))
                return Promise.reject(new Error(`key "${name}" is not allowed`));
        }
        // Serialize calls so sequences from one client never interleave.
        const run = this._sendChain.then(() => this._sendSequence(events));
        this._sendChain = run.catch(() => {});
        return run;
    }

    async _sendSequence(events) {
        const pressedHere = [];
        try {
            for (let i = 0; i < events.length; i++) {
                const [name, pressed] = events[i];
                const code = SENDABLE_KEYS[name];
                if (pressed) {
                    if (!this._focused || this._destroyed)
                        return false;
                    this._notify(code, true);
                    this._pressed.add(code);
                    pressedHere.push(code);
                } else if (this._pressed.has(code)) {
                    // Only release what this session pressed: a release of a key the user
                    // physically holds would corrupt the seat's modifier state.
                    this._notify(code, false);
                    this._pressed.delete(code);
                }
                if (i < events.length - 1)
                    await sleep(this._timeouts, KEY_STEP_MS);
            }
            return true;
        } finally {
            // Never leave keys pressed between calls.
            for (const code of pressedHere.reverse()) {
                if (this._pressed.has(code)) {
                    this._notify(code, false);
                    this._pressed.delete(code);
                }
            }
        }
    }

    _notify(code, pressed) {
        this._bridge.keyboard?.notify_key(GLib.get_monotonic_time(), code,
            pressed ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED);
    }

    _releaseAll() {
        for (const code of this._pressed)
            this._notify(code, false);
        this._pressed.clear();
    }

    // ---- pointer ----

    setPointerTracking(enabled) {
        this._pointerWanted = enabled;
        this._updatePointerTimer();
    }

    _pointerAllowed() {
        if (!this._pointerWanted || this._destroyed)
            return false;
        if (this._focused)
            return true;
        const focus = global.display.focus_window;
        return !!focus && this.pid !== 0 && focus.get_pid() === this.pid;
    }

    _updatePointerTimer() {
        if (this._pointerAllowed()) {
            if (!this._pointerTimer) {
                this._lastPointer = '';
                this._pointerTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POINTER_POLL_MS, () => {
                    this._pollPointer();
                    return GLib.SOURCE_CONTINUE;
                });
            }
        } else {
            this._stopPointerTimer();
        }
    }

    _stopPointerTimer() {
        if (this._pointerTimer) {
            GLib.source_remove(this._pointerTimer);
            this._pointerTimer = 0;
        }
    }

    _pollPointer() {
        if (!this._pointerAllowed()) {
            this._stopPointerTimer();
            return;
        }
        const [x, y, mods] = global.get_pointer();
        const key = `${x},${y},${mods}`;
        if (key !== this._lastPointer) {
            this._lastPointer = key;
            this._emit('Pointer', '(iiu)', [x, y, mods]);
        }
    }
}

export default class PoeOverlayBridgeExtension extends Extension {
    enable() {
        this._sessions = new Map(); // sender -> Session
        this._actionOwners = new Map(); // binding action -> Session
        this._titleWatches = new Map(); // MetaWindow -> signal ids

        this._settings = this.getSettings();
        this._allowedTitles = new Set(this._settings.get_strv('window-titles'));
        this._settingsSignal = this._settings.connect('changed::window-titles', () => {
            this._allowedTitles = new Set(this._settings.get_strv('window-titles'));
            // Re-match every session: a title may have been added or removed.
            for (const session of this._sessions.values())
                session.start(session.title);
        });

        const seat = global.stage.context.get_backend().get_default_seat();
        this.keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);

        this._dbus = Gio.DBusExportedObject.wrapJSObject(IFACE_XML, this);
        this._dbus.export(Gio.DBus.session, OBJECT_PATH);

        this._displaySignals = [
            global.display.connect('notify::focus-window', () => this._onWindowEvent(global.display.focus_window)),
            global.display.connect('window-created', (display, win) => this._onWindowCreated(win)),
            global.display.connect('accelerator-activated',
                (display, action) => this._actionOwners.get(action)?.onAccelerator(action)),
        ];
        Gio.DBus.session.emit_signal(null, OBJECT_PATH, IFACE_NAME, 'Enabled',
            new GLib.Variant('(u)', [API_VERSION]));
        log(`enabled (API ${API_VERSION})`);
    }

    disable() {
        for (const id of this._displaySignals)
            global.display.disconnect(id);
        this._displaySignals = [];
        for (const win of [...this._titleWatches.keys()])
            this._unwatchTitle(win);
        for (const session of this._sessions.values())
            session.destroy();
        this._sessions.clear();
        this._actionOwners.clear();
        this._dbus?.unexport();
        this._dbus = null;
        this.keyboard = null;
        this._settings.disconnect(this._settingsSignal);
        this._settings = null;
        this._allowedTitles = null;
        log('disabled');
    }

    // ---- bookkeeping used by sessions ----

    isAllowedTitle(title) {
        return this._allowedTitles.has(title);
    }

    ownAction(action, session) {
        this._actionOwners.set(action, session);
    }

    disownAction(action) {
        this._actionOwners.delete(action);
    }

    endSession(sender) {
        const session = this._sessions.get(sender);
        if (!session)
            return;
        session.destroy();
        this._sessions.delete(sender);
        log(`session ended: ${sender}`);
    }

    _session(invocation, create = false) {
        const sender = invocation.get_sender();
        let session = this._sessions.get(sender);
        if (!session && create) {
            session = new Session(this, sender);
            this._sessions.set(sender, session);
            log(`session started: ${sender}`);
        }
        return session;
    }

    _onWindowEvent(win) {
        for (const session of this._sessions.values())
            session.consider(win);
    }

    // Wine may set the title after the window is created: watch it until it settles.
    _onWindowCreated(win) {
        this._onWindowEvent(win);
        if (this._titleWatches.has(win))
            return;
        this._titleWatches.set(win, [
            win.connect('notify::title', () => this._onWindowEvent(win)),
            win.connect('unmanaged', () => this._unwatchTitle(win)),
        ]);
    }

    _unwatchTitle(win) {
        for (const id of this._titleWatches.get(win) ?? [])
            win.disconnect(id);
        this._titleWatches.delete(win);
    }

    // ---- D-Bus methods (the Async form gives access to the caller) ----

    GetVersionAsync(params, invocation) {
        invocation.return_value(new GLib.Variant('(u)', [API_VERSION]));
    }

    StartAsync([windowTitle], invocation) {
        // The title is kept even when it is not allowed, so adding it in the preferences
        // later takes effect without the client calling Start again.
        this._session(invocation, true).start(windowTitle);
        if (this.isAllowedTitle(windowTitle)) {
            invocation.return_value(null);
        } else {
            invocation.return_error_literal(Gio.DBusError, Gio.DBusError.ACCESS_DENIED,
                `Window title "${windowTitle}" is not in the PoE Overlay Bridge extension's ` +
                'list of game titles. Add it in the extension\'s preferences.');
        }
    }

    StopAsync(params, invocation) {
        this._session(invocation)?.stop();
        invocation.return_value(null);
    }

    SetHotkeysAsync([accelerators], invocation) {
        const failed = this._session(invocation, true).setHotkeys(accelerators);
        invocation.return_value(new GLib.Variant('(as)', [failed]));
    }

    SendKeysAsync([events], invocation) {
        const session = this._session(invocation);
        if (!session) {
            invocation.return_value(new GLib.Variant('(b)', [false]));
            return;
        }
        session.sendKeys(events)
            .then(sent => invocation.return_value(new GLib.Variant('(b)', [sent])))
            .catch(e => invocation.return_error_literal(Gio.DBusError, Gio.DBusError.INVALID_ARGS, e.message));
    }

    ActivateTargetAsync(params, invocation) {
        const activated = this._session(invocation)?.activateTarget() ?? false;
        invocation.return_value(new GLib.Variant('(b)', [activated]));
    }

    SetPointerTrackingAsync([enabled], invocation) {
        this._session(invocation, true).setPointerTracking(enabled);
        invocation.return_value(null);
    }
}
