import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type {
  Bridge, PairEvent, SessionEvent, SessionOptions, Unsubscribe, VideoPacket,
} from "../shared/ipc";

function subscribe<T>(channel: string, cb: (payload: T) => void): Unsubscribe {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.off(channel, listener);
  };
}

const bridge = {
  listDevices: () => ipcRenderer.invoke("adb:list"),
  connectWifi: (serial: string) => ipcRenderer.invoke("adb:wifi", serial),
  connectManual: (hostPort: string) => ipcRenderer.invoke("adb:connect", hostPort),
  disconnectDevice: (hostPort: string) => ipcRenderer.invoke("adb:disconnect", hostPort),

  pairQrStart: (id: string) => ipcRenderer.invoke("pair:qr-start", id),
  pairQrCancel: (id: string) => ipcRenderer.invoke("pair:qr-cancel", id),
  pairManual: (hostPort: string, code: string) => ipcRenderer.invoke("pair:manual", hostPort, code),
  onPairEvent: (cb: (ev: PairEvent) => void) => subscribe("pair-event", cb),

  startSession: (serial: string, opts: SessionOptions) => ipcRenderer.invoke("session:start", serial, opts),
  stopSession: () => ipcRenderer.invoke("session:stop"),
  sendControl: (buffer: ArrayBuffer) => ipcRenderer.send("session:control", new Uint8Array(buffer)),
  readClipboard: () => ipcRenderer.invoke("clipboard:read"),

  onVideoPacket: (cb: (packet: VideoPacket) => void) => subscribe<VideoPacket>("video-packet", cb),
  onAudioPacket: (cb: (data: Uint8Array) => void) => subscribe<Uint8Array>("audio-packet", cb),
  onSessionEvent: (cb: (ev: SessionEvent) => void) => subscribe<SessionEvent>("session-event", cb),
  onLog: (cb: (line: string) => void) => subscribe<string>("log", cb),
} satisfies Bridge;

contextBridge.exposeInMainWorld("bridge", bridge);
