// Key name mappings for the GNOME bridge.
//
// APT shortcuts use the names from ipc/KeyToCode.ts ("Ctrl + Shift + D").
// GNOME Shell grabs accelerators in GTK syntax ("<Control><Shift>d").

const MODIFIER_TO_ACCEL: Record<string, string> = {
  Ctrl: '<Control>',
  Shift: '<Shift>',
  Alt: '<Alt>'
}

const KEY_TO_KEYSYM: Record<string, string> = {
  Backspace: 'BackSpace',
  Tab: 'Tab',
  Enter: 'Return',
  CapsLock: 'Caps_Lock',
  Escape: 'Escape',
  Space: 'space',
  PageUp: 'Page_Up',
  PageDown: 'Page_Down',
  End: 'End',
  Home: 'Home',
  ArrowLeft: 'Left',
  ArrowUp: 'Up',
  ArrowRight: 'Right',
  ArrowDown: 'Down',
  Insert: 'Insert',
  Delete: 'Delete',
  NumpadMultiply: 'KP_Multiply',
  NumpadAdd: 'KP_Add',
  NumpadSubtract: 'KP_Subtract',
  NumpadDecimal: 'KP_Decimal',
  NumpadDivide: 'KP_Divide',
  Semicolon: 'semicolon',
  Equal: 'equal',
  Comma: 'comma',
  Minus: 'minus',
  Period: 'period',
  Slash: 'slash',
  Backquote: 'grave',
  BracketLeft: 'bracketleft',
  Backslash: 'backslash',
  BracketRight: 'bracketright',
  Quote: 'apostrophe'
}

function keyToKeysym (key: string): string | undefined {
  if (key in KEY_TO_KEYSYM) return KEY_TO_KEYSYM[key]
  if (/^[A-Z]$/.test(key)) return key.toLowerCase()
  if (/^[0-9]$/.test(key)) return key
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key
  const numpad = /^Numpad([0-9])$/.exec(key)
  if (numpad) return `KP_${numpad[1]}`
  return undefined
}

/** "Ctrl + Shift + D" -> "<Control><Shift>d", or undefined if a key has no GNOME equivalent. */
export function shortcutToAccelerator (shortcut: string): string | undefined {
  const keys = shortcut.split(' + ')
  let accel = ''
  let mainKey: string | undefined
  for (const key of keys) {
    if (key in MODIFIER_TO_ACCEL) {
      accel += MODIFIER_TO_ACCEL[key]
    } else {
      if (mainKey !== undefined) return undefined
      mainKey = keyToKeysym(key)
      if (mainKey === undefined) return undefined
    }
  }
  if (mainKey === undefined) return undefined
  return accel + mainKey
}

// Clutter modifier mask bits, as reported in the bridge's `modifiers` fields.
export const ModifierMask = {
  SHIFT: 1 << 0,
  CONTROL: 1 << 2,
  ALT: 1 << 3,
  BUTTON1: 1 << 8, // left
  BUTTON2: 1 << 9, // middle
  BUTTON3: 1 << 10 // right
}
