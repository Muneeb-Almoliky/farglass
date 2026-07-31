// Translates mouse, wheel and keyboard events on the canvas into scrcpy
// control messages. Right-click maps to Back, middle-click to Home,
// Ctrl+C/Ctrl+V sync the clipboard.

import * as msg from "./protocol";
import type { Frame } from "./protocol";

// The slice of session state the input layer needs, provided by App.tsx.
export interface InputSession {
  active(): boolean;
  frame(): Frame;
  send(buffer: ArrayBuffer): void;
  readClipboard(): Promise<string>;
}

// Returns a function that removes every listener it attached.
export function attachInput(canvas: HTMLCanvasElement, session: InputSession): () => void {
  let dragging = false;

  const pos = (e: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    const { width, height } = session.frame();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * width);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * height);
    return {
      x: Math.max(0, Math.min(width - 1, x)),
      y: Math.max(0, Math.min(height - 1, y)),
    };
  };

  const ready = () => session.active() && session.frame().width > 0;

  const onMouseDown = (e: MouseEvent) => {
    if (!ready()) return;
    canvas.focus();
    e.preventDefault();
    if (e.button === 0) {
      dragging = true;
      const { x, y } = pos(e);
      session.send(msg.touch(msg.TouchAction.DOWN, x, y, session.frame(), {
        actionButton: msg.Button.PRIMARY,
        buttons: msg.Button.PRIMARY,
      }));
    } else if (e.button === 1) {
      session.send(msg.keycode(msg.KeyAction.DOWN, msg.AKey.HOME));
    } else if (e.button === 2) {
      session.send(msg.backOrScreenOn(msg.KeyAction.DOWN));
    }
  };

  const onMouseMove = (e: MouseEvent) => {
    if (!dragging || !ready()) return;
    const { x, y } = pos(e);
    session.send(msg.touch(msg.TouchAction.MOVE, x, y, session.frame(), {
      buttons: msg.Button.PRIMARY,
    }));
  };

  // Bound to window so releases outside the canvas still end the gesture.
  const onMouseUp = (e: MouseEvent) => {
    if (!ready()) return;
    if (e.button === 0 && dragging) {
      dragging = false;
      const { x, y } = pos(e);
      session.send(msg.touch(msg.TouchAction.UP, x, y, session.frame(), {
        pressure: 0,
        actionButton: msg.Button.PRIMARY,
      }));
    } else if (e.button === 1) {
      session.send(msg.keycode(msg.KeyAction.UP, msg.AKey.HOME));
    } else if (e.button === 2) {
      session.send(msg.backOrScreenOn(msg.KeyAction.UP));
    }
  };

  const onContextMenu = (e: MouseEvent) => e.preventDefault();

  const onWheel = (e: WheelEvent) => {
    if (!ready()) return;
    e.preventDefault();
    const { x, y } = pos(e);
    const step = (delta: number) => (delta > 0 ? -1 : delta < 0 ? 1 : 0);
    session.send(msg.scroll(x, y, session.frame(), step(e.deltaX), step(e.deltaY)));
  };

  const onKeyDown = async (e: KeyboardEvent) => {
    if (!session.active()) return;
    e.preventDefault();

    const combo = e.ctrlKey || e.metaKey;
    if (combo && e.key.toLowerCase() === "v") {
      const clip = await session.readClipboard();
      if (clip) session.send(msg.setClipboard(clip, true));
      return;
    }
    if (combo && e.key.toLowerCase() === "c") {
      // The device performs the copy and pushes its clipboard back to us.
      session.send(msg.getClipboard(msg.CopyKey.COPY));
      return;
    }

    const keycode = msg.browserKeyMap[e.key];
    if (keycode !== undefined) {
      session.send(msg.keycode(msg.KeyAction.DOWN, keycode));
    } else if (e.key.length === 1 && !combo && !e.altKey) {
      session.send(msg.text(e.key));
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (!session.active()) return;
    const keycode = msg.browserKeyMap[e.key];
    if (keycode !== undefined) session.send(msg.keycode(msg.KeyAction.UP, keycode));
  };

  canvas.addEventListener("mousedown", onMouseDown);
  canvas.addEventListener("mousemove", onMouseMove);
  canvas.addEventListener("contextmenu", onContextMenu);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("keyup", onKeyUp);
  window.addEventListener("mouseup", onMouseUp);

  return () => {
    canvas.removeEventListener("mousedown", onMouseDown);
    canvas.removeEventListener("mousemove", onMouseMove);
    canvas.removeEventListener("contextmenu", onContextMenu);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("keydown", onKeyDown);
    canvas.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("mouseup", onMouseUp);
  };
}
