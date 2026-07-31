// IPC payload types, shared by the main process, the preload bridge and the
// renderer.

export interface Device {
  // The transport to run a session over. USB when the phone is reachable both
  // ways, since it is the faster path.
  serial: string;
  // Every adb transport reaching this one phone. adb lists a device once per
  // transport, so a phone on USB and Wi-Fi at once appears twice; those rows
  // are merged into a single entry.
  serials: string[];
  state: string;
  model: string;
}

// adb identifies network devices two ways, and both can be disconnected:
//   10.44.192.221:5555                            from `adb connect`
//   adb-R5CT30ABCDE-Xyz._adb-tls-connect._tcp     auto-connected over mDNS
// A USB device is a bare hardware serial and has no disconnect at all; it goes
// away when the cable does.
export function isNetworkSerial(serial: string): boolean {
  return serial.includes(":") || serial.includes("_adb-tls-") || serial.endsWith("._tcp");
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
