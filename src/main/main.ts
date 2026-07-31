import { app, BrowserWindow, ipcMain, clipboard } from "electron";
import { join } from "node:path";
import crypto from "node:crypto";
import QRCode from "qrcode";
import { Adb } from "./adb";
import { QrPairing } from "./pairing";
import { buildAssetPath } from "./paths";
import { ScrcpySession } from "./scrcpy";
import type { SessionOptions } from "../shared/ipc";

let win: BrowserWindow | null = null;
let session: ScrcpySession | null = null;
let qrPairing: QrPairing | null = null;
let qrPairingId: string | null = null;
const adb = new Adb();

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function send(channel: string, payload?: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1180,
    height: 820,
    backgroundColor: "#111318",
    title: "Farglass",
    icon: buildAssetPath("icon.png"),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);

  // Nothing in the UI should ever open a window or navigate; a link that got
  // this far would be a bug or an injection, so refuse both and log it.
  win.webContents.setWindowOpenHandler(({ url }) => {
    send("log", `[client] blocked attempt to open a window: ${url}`);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (url === win?.webContents.getURL()) return; // in-page reload
    event.preventDefault();
    send("log", `[client] blocked navigation to ${url}`);
  });

  // electron-vite sets this when serving the renderer from its dev server.
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(join(__dirname, "../renderer/index.html"));
}

function stopSession(): void {
  if (session) {
    session.stop();
    session = null;
  }
}

ipcMain.handle("adb:list", async () => {
  try {
    return { ok: true, devices: await adb.devices() };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
});

ipcMain.handle("adb:wifi", async (_e, serial: string) => {
  try {
    return { ok: true, address: await adb.connectWifi(serial) };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
});

ipcMain.handle("adb:connect", async (_e, hostPort: string) => {
  try {
    return { ok: true, message: await adb.connect(hostPort) };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
});

ipcMain.handle("adb:disconnect", async (_e, hostPort: string) => {
  try {
    await adb.disconnect(hostPort);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
});

// Wait for the device to advertise its _adb-tls-connect service and connect
// to it. After pairing there can be a short gap before it appears.
async function connectDiscovered(ip: string, cancelled: () => boolean): Promise<string | null> {
  for (let i = 0; i < 15 && !cancelled(); i++) {
    const services = await adb.mdnsServices().catch(() => []);
    const svc = services.find((s) => s.kind === "connect" && (!ip || s.address.startsWith(`${ip}:`)));
    if (svc) {
      await adb.connect(svc.address);
      return svc.address;
    }
    await sleep(1000);
  }
  return null;
}

// QR pairing mirrors Android Studio's flow: we show a QR containing a service
// name and password, the phone scans it and starts advertising an
// _adb-tls-pairing service, we discover it over mDNS and pair with the
// password from the QR. Discovery details live in pairing.ts.
ipcMain.handle("pair:qr-start", async (_e, id: string) => {
  qrPairing?.cancel();
  qrPairing = null;
  qrPairingId = null;
  const password = crypto.randomBytes(6).toString("hex");
  const name = `farglass-${crypto.randomBytes(3).toString("hex")}`;
  let qr: string;
  try {
    // Generous quiet zone and high resolution: phone cameras reject QR codes
    // with a thin border or with modules distorted by downscaling.
    qr = await QRCode.toDataURL(`WIFI:T:ADB;S:${name};P:${password};;`, {
      margin: 4,
      width: 512,
      color: { dark: "#000000ff", light: "#ffffffff" },
    });
  } catch (err) {
    return { ok: false, error: message(err) };
  }

  qrPairing = new QrPairing(adb, { password });
  qrPairingId = id;
  qrPairing.on("status", (ev) => send("pair-event", ev));
  qrPairing.start();
  return { ok: true, qr };
});

ipcMain.handle("pair:qr-cancel", (_e, id: string) => {
  // A cancel for a run that has already been replaced is stale; ignore it.
  if (qrPairingId !== id) return;
  qrPairing?.cancel();
  qrPairing = null;
  qrPairingId = null;
});

ipcMain.handle("pair:manual", async (_e, hostPort: string, code: string) => {
  try {
    await adb.pair(hostPort, code);
    const addr = await connectDiscovered(hostPort.split(":")[0], () => false);
    return { ok: true, connected: addr };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
});

ipcMain.handle("session:start", async (_e, serial: string, opts: SessionOptions) => {
  stopSession();
  const s = new ScrcpySession(adb, serial, opts);
  session = s;
  s.on("log", (line) => send("log", line));
  s.on("device-name", (name) => send("session-event", { type: "device-name", name }));
  s.on("video-meta", (meta) => send("session-event", { type: "video-meta", ...meta }));
  s.on("video-packet", (p) => send("video-packet", p));
  s.on("audio-packet", (data) => send("audio-packet", data));
  s.on("device-clipboard", (text) => {
    clipboard.writeText(text);
    send("log", "[client] device clipboard copied to laptop");
  });
  s.on("session-error", (err) => send("session-event", { type: "error", error: err.message }));
  s.on("stopped", () => {
    if (session === s) session = null;
    send("session-event", { type: "stopped" });
  });
  try {
    await s.start();
    return { ok: true };
  } catch (err) {
    s.stop();
    if (session === s) session = null;
    return { ok: false, error: message(err) };
  }
});

ipcMain.handle("session:stop", async () => {
  stopSession();
  return { ok: true };
});

ipcMain.on("session:control", (_e, data: Uint8Array) => {
  session?.send(Buffer.from(data));
});

ipcMain.handle("clipboard:read", () => clipboard.readText());

// Otherwise Chromium blocks playback until the user clicks the page.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

app.whenReady().then(createWindow);
app.on("before-quit", stopSession);
app.on("window-all-closed", () => app.quit());
