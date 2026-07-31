// IPC payload types, shared by the main process, the preload bridge and the
// renderer.

export interface Device {
  serial: string;
  state: string;
  model: string;
}

export interface SessionOptions {
  maxSize?: number;
  bitRate?: number;
  maxFps?: number;
}

export interface VideoMeta {
  codec: string;
  width: number;
  height: number;
}

export interface VideoPacket {
  config: boolean;
  key: boolean;
  pts: number;
  // A Node Buffer on the main side; arrives in the renderer as a Uint8Array.
  data: Uint8Array;
}

export type SessionEvent =
  | { type: "device-name"; name: string }
  | ({ type: "video-meta" } & VideoMeta)
  | { type: "error"; error: string }
  | { type: "stopped" };

export type PairEvent =
  | { type: "found"; address: string }
  | { type: "paired" }
  | { type: "connected"; address: string }
  | { type: "paired-only" }
  | { type: "attempt-failed"; address: string; error: string }
  | { type: "log"; message: string }
  | { type: "error"; error: string }
  | { type: "timeout" };

export type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };

// Returned by every subscription so the caller can detach on unmount.
export type Unsubscribe = () => void;

// Exposed on `window.bridge` by the preload script.
export interface Bridge {
  listDevices(): Promise<Result<{ devices: Device[] }>>;
  connectWifi(serial: string): Promise<Result<{ address: string }>>;
  connectManual(hostPort: string): Promise<Result<{ message: string }>>;
  disconnectDevice(hostPort: string): Promise<Result>;

  // `id` is minted by the renderer so a cancel that arrives after the next
  // start has already begun is ignored instead of killing it.
  pairQrStart(id: string): Promise<Result<{ qr: string }>>;
  pairQrCancel(id: string): Promise<void>;
  pairManual(hostPort: string, code: string): Promise<Result<{ connected: string | null }>>;
  onPairEvent(cb: (ev: PairEvent) => void): Unsubscribe;

  startSession(serial: string, opts: SessionOptions): Promise<Result>;
  stopSession(): Promise<Result>;
  sendControl(buffer: ArrayBuffer): void;
  readClipboard(): Promise<string>;

  onVideoPacket(cb: (packet: VideoPacket) => void): Unsubscribe;
  onAudioPacket(cb: (data: Uint8Array) => void): Unsubscribe;
  onSessionEvent(cb: (ev: SessionEvent) => void): Unsubscribe;
  onLog(cb: (line: string) => void): Unsubscribe;
}
