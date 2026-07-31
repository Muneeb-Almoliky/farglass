// Control message encoding for the scrcpy 3.x protocol.
// Field layouts mirror control_msg_serialize() in the server sources.

export const Type = {
  INJECT_KEYCODE: 0,
  INJECT_TEXT: 1,
  INJECT_TOUCH: 2,
  INJECT_SCROLL: 3,
  BACK_OR_SCREEN_ON: 4,
  EXPAND_NOTIFICATION_PANEL: 5,
  GET_CLIPBOARD: 8,
  SET_CLIPBOARD: 9,
  SET_DISPLAY_POWER: 10,
  ROTATE_DEVICE: 11,
} as const;

export const KeyAction = { DOWN: 0, UP: 1 } as const;
export const TouchAction = { DOWN: 0, UP: 1, MOVE: 2 } as const;
export const Button = { PRIMARY: 1 } as const;
export const CopyKey = { NONE: 0, COPY: 1, CUT: 2 } as const;

const POINTER_ID_MOUSE = 0xffffffffffffffffn;

export const AKey = {
  HOME: 3,
  BACK: 4,
  VOLUME_UP: 24,
  VOLUME_DOWN: 25,
  POWER: 26,
  TAB: 61,
  ENTER: 66,
  DEL: 67,
  ESCAPE: 111,
  FORWARD_DEL: 112,
  DPAD_UP: 19,
  DPAD_DOWN: 20,
  DPAD_LEFT: 21,
  DPAD_RIGHT: 22,
  PAGE_UP: 92,
  PAGE_DOWN: 93,
  MOVE_HOME: 122,
  MOVE_END: 123,
  APP_SWITCH: 187,
} as const;

// KeyboardEvent.key → Android keycode, for keys that can't go through text injection.
export const browserKeyMap: Record<string, number | undefined> = {
  Enter: AKey.ENTER,
  Backspace: AKey.DEL,
  Delete: AKey.FORWARD_DEL,
  Tab: AKey.TAB,
  Escape: AKey.ESCAPE,
  ArrowUp: AKey.DPAD_UP,
  ArrowDown: AKey.DPAD_DOWN,
  ArrowLeft: AKey.DPAD_LEFT,
  ArrowRight: AKey.DPAD_RIGHT,
  PageUp: AKey.PAGE_UP,
  PageDown: AKey.PAGE_DOWN,
  Home: AKey.MOVE_HOME,
  End: AKey.MOVE_END,
};

// The video frame size a pointer event is measured against.
export interface Frame {
  width: number;
  height: number;
}

interface TouchOptions {
  pressure?: number;
  actionButton?: number;
  buttons?: number;
}

const encoder = new TextEncoder();
let clipboardSequence = 1n;

function writer(size: number): { view: DataView; buffer: ArrayBuffer } {
  const buffer = new ArrayBuffer(size);
  return { view: new DataView(buffer), buffer };
}

export function keycode(action: number, code: number, metaState = 0): ArrayBuffer {
  const { view, buffer } = writer(14);
  view.setUint8(0, Type.INJECT_KEYCODE);
  view.setUint8(1, action);
  view.setInt32(2, code);
  view.setInt32(6, 0); // repeat
  view.setInt32(10, metaState);
  return buffer;
}

export function text(str: string): ArrayBuffer {
  const bytes = encoder.encode(str);
  const { view, buffer } = writer(5 + bytes.length);
  view.setUint8(0, Type.INJECT_TEXT);
  view.setUint32(1, bytes.length);
  new Uint8Array(buffer, 5).set(bytes);
  return buffer;
}

// Positions are absolute pixels within the current video frame; the frame size
// is included so the server can reject events raced against a rotation.
export function touch(
  action: number,
  x: number,
  y: number,
  frame: Frame,
  { pressure = 1, actionButton = 0, buttons = 0 }: TouchOptions = {},
): ArrayBuffer {
  const { view, buffer } = writer(32);
  view.setUint8(0, Type.INJECT_TOUCH);
  view.setUint8(1, action);
  view.setBigUint64(2, POINTER_ID_MOUSE);
  view.setInt32(10, x);
  view.setInt32(14, y);
  view.setUint16(18, frame.width);
  view.setUint16(20, frame.height);
  view.setUint16(22, Math.round(pressure * 0xffff));
  view.setInt32(24, actionButton);
  view.setInt32(28, buttons);
  return buffer;
}

export function scroll(x: number, y: number, frame: Frame, hscroll: number, vscroll: number): ArrayBuffer {
  const fixedPoint = (f: number) => Math.round(Math.max(-1, Math.min(1, f)) * 0x7fff);
  const { view, buffer } = writer(21);
  view.setUint8(0, Type.INJECT_SCROLL);
  view.setInt32(1, x);
  view.setInt32(5, y);
  view.setUint16(9, frame.width);
  view.setUint16(11, frame.height);
  view.setInt16(13, fixedPoint(hscroll));
  view.setInt16(15, fixedPoint(vscroll));
  view.setInt32(17, 0);
  return buffer;
}

export function backOrScreenOn(action: number): ArrayBuffer {
  const { view, buffer } = writer(2);
  view.setUint8(0, Type.BACK_OR_SCREEN_ON);
  view.setUint8(1, action);
  return buffer;
}

export function setDisplayPower(on: boolean): ArrayBuffer {
  const { view, buffer } = writer(2);
  view.setUint8(0, Type.SET_DISPLAY_POWER);
  view.setUint8(1, on ? 1 : 0);
  return buffer;
}

export function getClipboard(copyKey: number = CopyKey.NONE): ArrayBuffer {
  const { view, buffer } = writer(2);
  view.setUint8(0, Type.GET_CLIPBOARD);
  view.setUint8(1, copyKey);
  return buffer;
}

export function setClipboard(str: string, paste: boolean): ArrayBuffer {
  const bytes = encoder.encode(str);
  const { view, buffer } = writer(14 + bytes.length);
  view.setUint8(0, Type.SET_CLIPBOARD);
  view.setBigUint64(1, clipboardSequence++);
  view.setUint8(9, paste ? 1 : 0);
  view.setUint32(10, bytes.length);
  new Uint8Array(buffer, 14).set(bytes);
  return buffer;
}

export function simple(type: number): ArrayBuffer {
  const { view, buffer } = writer(1);
  view.setUint8(0, type);
  return buffer;
}
