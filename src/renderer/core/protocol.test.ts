// Byte-level checks against control_msg_serialize() in the scrcpy 3.x server.
// A wrong offset here produces input that the device silently misreads, so the
// layouts are asserted field by field rather than by round-tripping.

import { describe, expect, it } from "vitest";
import * as msg from "./protocol";

const view = (buf: ArrayBuffer) => new DataView(buf);

describe("keycode", () => {
  it("lays out type, action, keycode, repeat and metaState", () => {
    const buf = msg.keycode(msg.KeyAction.DOWN, msg.AKey.HOME, 0x1000);
    expect(buf.byteLength).toBe(14);
    const v = view(buf);
    expect(v.getUint8(0)).toBe(msg.Type.INJECT_KEYCODE);
    expect(v.getUint8(1)).toBe(msg.KeyAction.DOWN);
    expect(v.getInt32(2)).toBe(msg.AKey.HOME);
    expect(v.getInt32(6)).toBe(0); // repeat
    expect(v.getInt32(10)).toBe(0x1000);
  });
});

describe("text", () => {
  it("prefixes the UTF-8 byte length, not the character count", () => {
    const buf = msg.text("é");
    const v = view(buf);
    expect(v.getUint8(0)).toBe(msg.Type.INJECT_TEXT);
    expect(v.getUint32(1)).toBe(2);
    expect(buf.byteLength).toBe(7);
    expect([...new Uint8Array(buf, 5)]).toEqual([0xc3, 0xa9]);
  });
});

describe("touch", () => {
  it("encodes position, frame size, pressure and buttons", () => {
    const buf = msg.touch(msg.TouchAction.DOWN, 100, 200, { width: 1080, height: 2400 }, {
      actionButton: msg.Button.PRIMARY,
      buttons: msg.Button.PRIMARY,
    });
    expect(buf.byteLength).toBe(32);
    const v = view(buf);
    expect(v.getUint8(0)).toBe(msg.Type.INJECT_TOUCH);
    expect(v.getUint8(1)).toBe(msg.TouchAction.DOWN);
    expect(v.getBigUint64(2)).toBe(0xffffffffffffffffn); // mouse pointer id
    expect(v.getInt32(10)).toBe(100);
    expect(v.getInt32(14)).toBe(200);
    expect(v.getUint16(18)).toBe(1080);
    expect(v.getUint16(20)).toBe(2400);
    expect(v.getUint16(22)).toBe(0xffff); // default pressure 1.0
    expect(v.getInt32(24)).toBe(msg.Button.PRIMARY);
    expect(v.getInt32(28)).toBe(msg.Button.PRIMARY);
  });

  it("sends zero pressure on release", () => {
    const buf = msg.touch(msg.TouchAction.UP, 0, 0, { width: 10, height: 10 }, { pressure: 0 });
    expect(view(buf).getUint16(22)).toBe(0);
  });
});

describe("scroll", () => {
  it("clamps scroll amounts into the 16-bit fixed-point range", () => {
    const buf = msg.scroll(5, 6, { width: 1080, height: 2400 }, -4, 4);
    expect(buf.byteLength).toBe(21);
    const v = view(buf);
    expect(v.getUint8(0)).toBe(msg.Type.INJECT_SCROLL);
    expect(v.getInt32(1)).toBe(5);
    expect(v.getInt32(5)).toBe(6);
    expect(v.getInt16(13)).toBe(-0x7fff);
    expect(v.getInt16(15)).toBe(0x7fff);
  });
});

describe("setClipboard", () => {
  it("increments the sequence number on every call", () => {
    const first = view(msg.setClipboard("a", true)).getBigUint64(1);
    const second = view(msg.setClipboard("b", false)).getBigUint64(1);
    expect(second).toBe(first + 1n);
  });

  it("encodes the paste flag and payload length", () => {
    const buf = msg.setClipboard("hi", true);
    const v = view(buf);
    expect(v.getUint8(0)).toBe(msg.Type.SET_CLIPBOARD);
    expect(v.getUint8(9)).toBe(1);
    expect(v.getUint32(10)).toBe(2);
    expect(buf.byteLength).toBe(16);
  });
});

describe("small messages", () => {
  it("encodes backOrScreenOn, setDisplayPower and simple", () => {
    expect(view(msg.backOrScreenOn(msg.KeyAction.UP)).getUint8(1)).toBe(msg.KeyAction.UP);
    expect(view(msg.setDisplayPower(false)).getUint8(1)).toBe(0);
    expect(view(msg.setDisplayPower(true)).getUint8(1)).toBe(1);
    expect(view(msg.getClipboard(msg.CopyKey.COPY)).getUint8(1)).toBe(msg.CopyKey.COPY);

    const rotate = msg.simple(msg.Type.ROTATE_DEVICE);
    expect(rotate.byteLength).toBe(1);
    expect(view(rotate).getUint8(0)).toBe(msg.Type.ROTATE_DEVICE);
  });
});
