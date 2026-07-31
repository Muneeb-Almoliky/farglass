// Manages one scrcpy-server session on a device.
//
// Flow (scrcpy 3.x protocol, forward tunnel):
//   1. push scrcpy-server.jar to the device
//   2. `adb forward tcp:<port> localabstract:scrcpy_<scid>`, start the server
//      on the device via app_process; it listens on the abstract socket
//   3. we connect once per stream, in order: video, audio, control.
//      Connecting sequentially (rather than letting the device connect back
//      over a reverse tunnel) pins each socket's identity. With a reverse
//      tunnel, adb does not guarantee the order the connections arrive in, and
//      a swapped audio/control pair silently breaks both.
//   4. the local connect succeeds even before the server is up, because adb
//      owns the listening port; the server proves it is really there by
//      sending one dummy byte on the first socket, so we retry until that
//      byte arrives
//   5. video socket: 64-byte device name, then 12-byte codec meta (fourcc, w, h),
//      then packets framed as [u64be pts+flags][u32be len][payload]
//   6. audio socket: 4-byte codec id (0 = disabled by device, 1 = error), then
//      packets with the same framing; we request raw PCM (48 kHz stereo s16le)
//   7. control socket: we write binary control messages, device sends clipboard events

import net from "node:net";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import type { Adb } from "./adb";
import { vendorPath } from "./paths";
import type { SessionOptions, VideoMeta, VideoPacket } from "../shared/ipc";

export const SCRCPY_VERSION = "3.3.4";
const REMOTE_JAR = "/data/local/tmp/scrcpy-server.jar";
const CONNECT_TIMEOUT_MS = 15000;

const FLAG_CONFIG = 1n << 63n;
const FLAG_KEY_FRAME = 1n << 62n;
const PTS_MASK = FLAG_KEY_FRAME - 1n;

type Listener<A extends unknown[]> = (...args: A) => void;

interface SessionEvents {
  log: [string];
  "device-name": [string];
  "video-meta": [VideoMeta];
  "video-packet": [VideoPacket];
  "audio-packet": [Buffer];
  "device-clipboard": [string];
  "session-error": [Error];
  stopped: [];
}

// Typed on/once/emit overloads via declaration merging.
export interface ScrcpySession {
  on<K extends keyof SessionEvents>(event: K, listener: Listener<SessionEvents[K]>): this;
  once<K extends keyof SessionEvents>(event: K, listener: Listener<SessionEvents[K]>): this;
  emit<K extends keyof SessionEvents>(event: K, ...args: SessionEvents[K]): boolean;
}

export class ScrcpySession extends EventEmitter {
  private readonly adb: Adb;
  private readonly serial: string;
  private readonly opts: SessionOptions;
  private readonly scid: number;
  private readonly socketName: string;
  private port = 0;
  private sockets: net.Socket[] = [];
  private controlSock: net.Socket | null = null;
  private proc: ChildProcess | null = null;
  private stopped = false;

  constructor(adb: Adb, serial: string, opts: SessionOptions = {}) {
    super();
    this.adb = adb;
    this.serial = serial;
    this.opts = opts;
    this.scid = crypto.randomBytes(4).readUInt32BE(0) & 0x7fffffff;
    this.socketName = `localabstract:scrcpy_${this.scid.toString(16).padStart(8, "0")}`;
  }

  async start(): Promise<void> {
    await this.adb.push(this.serial, vendorPath("scrcpy-server.jar"), REMOTE_JAR);
    this.port = await this.adb.forward(this.serial, this.socketName);

    // Audio is always requested; devices that can't capture it report so on the
    // audio socket and we carry on with video only.
    const args = [
      `CLASSPATH=${REMOTE_JAR}`,
      "app_process", "/", "com.genymobile.scrcpy.Server",
      SCRCPY_VERSION,
      `scid=${this.scid.toString(16).padStart(8, "0")}`,
      "log_level=info",
      "tunnel_forward=true",
      "audio=true",
      "audio_codec=raw",
      "stay_awake=true",
      `video_bit_rate=${this.opts.bitRate || 8000000}`,
      `max_fps=${this.opts.maxFps || 60}`,
    ];
    if (this.opts.maxSize) args.push(`max_size=${this.opts.maxSize}`);

    this.proc = this.adb.shellSpawn(this.serial, args);
    const logLine = (d: Buffer) => {
      for (const line of d.toString().split(/\r?\n/)) {
        if (line.trim()) this.emit("log", `[server] ${line.trim()}`);
      }
    };
    this.proc.stdout?.on("data", logLine);
    this.proc.stderr?.on("data", logLine);
    this.proc.on("exit", (code) => {
      if (!this.stopped) this.fail(new Error(`scrcpy-server exited (code ${code})`));
    });

    const video = await this.connectFirst();
    this.attachVideo(video);
    video.resume();

    const audioSock = await this.connectNext();
    this.attachAudio(audioSock);
    audioSock.resume();

    const control = await this.connectNext();
    this.controlSock = control;
    this.attachControl(control);
    control.resume();
  }

  // First connection: retry until the server's dummy byte arrives. Any bytes
  // after it in the same chunk are pushed back for the video parser.
  private connectFirst(): Promise<net.Socket> {
    const deadline = Date.now() + CONNECT_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const attempt = () => {
        if (this.stopped) return reject(new Error("Session stopped"));
        if (Date.now() > deadline) {
          return reject(new Error("Timed out waiting for scrcpy-server to start"));
        }
        const sock = net.connect(this.port, "127.0.0.1");
        sock.setNoDelay(true);
        const retry = () => {
          sock.destroy();
          setTimeout(attempt, 100);
        };
        sock.once("error", retry);
        sock.once("close", retry);
        sock.once("data", (d: Buffer) => {
          sock.removeListener("error", retry);
          sock.removeListener("close", retry);
          sock.pause();
          if (d.length > 1) sock.unshift(d.subarray(1));
          this.sockets.push(sock);
          resolve(sock);
        });
      };
      attempt();
    });
  }

  // Later connections: the server is known to be listening by now.
  private connectNext(): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      const sock = net.connect(this.port, "127.0.0.1");
      sock.setNoDelay(true);
      sock.pause();
      sock.once("connect", () => {
        this.sockets.push(sock);
        resolve(sock);
      });
      sock.once("error", (err) => {
        sock.destroy();
        reject(err);
      });
    });
  }

  private attachVideo(sock: net.Socket): void {
    let buf: Buffer = Buffer.alloc(0);
    let state = "name";
    let need = 64;
    let ptsFlags = 0n;

    sock.on("data", (d: Buffer) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= need) {
        const chunk = buf.subarray(0, need);
        buf = buf.subarray(need);
        if (state === "name") {
          // The name field is a fixed 64 bytes, NUL-padded.
          const name = chunk.toString("utf8");
          const end = name.indexOf("\u0000");
          this.emit("device-name", end === -1 ? name : name.slice(0, end));
          state = "meta"; need = 12;
        } else if (state === "meta") {
          this.emit("video-meta", {
            codec: chunk.toString("ascii", 0, 4),
            width: chunk.readUInt32BE(4),
            height: chunk.readUInt32BE(8),
          });
          state = "header"; need = 12;
        } else if (state === "header") {
          ptsFlags = chunk.readBigUInt64BE(0);
          need = chunk.readUInt32BE(8);
          state = "payload";
        } else {
          this.emit("video-packet", {
            config: (ptsFlags & FLAG_CONFIG) !== 0n,
            key: (ptsFlags & FLAG_KEY_FRAME) !== 0n,
            pts: Number(ptsFlags & PTS_MASK),
            data: Buffer.from(chunk), // copy: chunk is a view into the pool
          });
          state = "header"; need = 12;
        }
      }
    });
    sock.on("close", () => { if (!this.stopped) this.fail(new Error("Video stream closed")); });
    sock.on("error", () => {});
  }

  // A dead audio stream must not kill the session: the device reports
  // "disabled" on Android < 11 and may close the socket; video keeps going.
  private attachAudio(sock: net.Socket): void {
    let buf: Buffer = Buffer.alloc(0);
    let state = "codec";
    let need = 4;

    sock.on("data", (d: Buffer) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= need) {
        const chunk = buf.subarray(0, need);
        buf = buf.subarray(need);
        if (state === "codec") {
          const id = chunk.readUInt32BE(0);
          if (id === 0 || id === 1) {
            this.emit("log", `[client] audio ${id === 0 ? "not supported by this device" : "failed on the device"}`);
            sock.destroy(); // nothing more will come; don't buffer it either
            return;
          }
          state = "header"; need = 12;
        } else if (state === "header") {
          need = chunk.readUInt32BE(8);
          state = "payload";
        } else {
          this.emit("audio-packet", Buffer.from(chunk));
          state = "header"; need = 12;
        }
      }
    });
    sock.on("close", () => { if (!this.stopped) this.emit("log", "[client] audio stream ended"); });
    sock.on("error", () => {});
  }

  private attachControl(sock: net.Socket): void {
    let buf: Buffer = Buffer.alloc(0);
    sock.on("data", (d: Buffer) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length > 0) {
        const type = buf[0];
        if (type === 0) { // device clipboard
          if (buf.length < 5) break;
          const len = buf.readUInt32BE(1);
          if (buf.length < 5 + len) break;
          this.emit("device-clipboard", buf.toString("utf8", 5, 5 + len));
          buf = buf.subarray(5 + len);
        } else if (type === 1) { // ack set clipboard
          if (buf.length < 9) break;
          buf = buf.subarray(9);
        } else {
          this.emit("log", `[client] ignoring unknown device message type ${type}`);
          buf = Buffer.alloc(0);
        }
      }
    });
    sock.on("error", () => {});
  }

  send(buf: Buffer): void {
    if (this.controlSock && !this.controlSock.destroyed) this.controlSock.write(buf);
  }

  private fail(err: Error): void {
    if (this.stopped) return;
    this.emit("session-error", err);
    this.stop();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const s of this.sockets) s.destroy();
    this.proc?.kill();
    if (this.port) this.adb.forwardRemove(this.serial, this.port);
    this.emit("stopped");
  }
}
