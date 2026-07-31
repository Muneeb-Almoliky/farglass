// Decodes the H.264 elementary stream onto a canvas using WebCodecs.
//
// scrcpy delivers Annex B packets: a config packet (SPS/PPS) at stream start
// and after every restart (e.g. rotation), then one packet per frame. With no
// `description` in the decoder config, Chromium expects exactly this format;
// we prepend the cached SPS/PPS to each keyframe so seeking past a restart is
// always self-contained.

import type { VideoPacket } from "../../shared/ipc";

export interface DecoderStats {
  // Milliseconds of delay the device-to-laptop path has accumulated since the
  // session started. Flat means the link is keeping up; climbing means it is
  // not, and no amount of client-side buffering will fix that.
  arrivalLagMs: number;
  // Packets handed to the decoder but not yet decoded. Climbing means the
  // decoder is the bottleneck, which is a local problem.
  queued: number;
}

export interface RendererOptions {
  onResize?: (renderer: ScreenRenderer) => void;
  onFirstFrame?: () => void;
}

export class ScreenRenderer {
  #canvas: HTMLCanvasElement;
  #ctx: CanvasRenderingContext2D;
  #decoder: VideoDecoder | null = null;
  #config: Uint8Array | null = null;
  #framesThisSecond = 0;
  #seenFrame = false;
  #firstPts: number | null = null;
  #firstArrival: number | null = null;
  #arrivalLagMs = 0;
  #onResize?: (renderer: ScreenRenderer) => void;
  #onFirstFrame?: () => void;

  width = 0;
  height = 0;

  constructor(canvas: HTMLCanvasElement, { onResize, onFirstFrame }: RendererOptions = {}) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext("2d")!;
    this.#onResize = onResize;
    this.#onFirstFrame = onFirstFrame;
  }

  push(packet: VideoPacket): void {
    const data = new Uint8Array(packet.data);
    if (packet.config) {
      this.#config = data;
      this.#configure(codecStringFromSps(data));
      return;
    }
    if (this.#decoder?.state !== "configured") return;

    this.#trackArrival(packet.pts);

    let payload = data;
    if (packet.key && this.#config) {
      payload = new Uint8Array(this.#config.length + data.length);
      payload.set(this.#config);
      payload.set(data, this.#config.length);
    }
    try {
      this.#decoder.decode(new EncodedVideoChunk({
        type: packet.key ? "key" : "delta",
        timestamp: packet.pts || 0,
        data: payload,
      }));
    } catch (err) {
      console.error("decode failed", err);
    }
  }

  #configure(codec: string): void {
    this.close();
    this.#decoder = new VideoDecoder({
      output: (frame) => this.#paint(frame),
      error: (err) => console.error("decoder error", err),
    });
    this.#decoder.configure({ codec, optimizeForLatency: true });
  }

  #paint(frame: VideoFrame): void {
    if (frame.displayWidth !== this.#canvas.width || frame.displayHeight !== this.#canvas.height) {
      this.setSize(frame.displayWidth, frame.displayHeight);
    }
    this.#ctx.drawImage(frame, 0, 0);
    frame.close();
    this.#framesThisSecond++;
    if (!this.#seenFrame) {
      this.#seenFrame = true;
      this.#onFirstFrame?.();
    }
  }

  // Compares how long a packet took to reach us against how much device time
  // it represents. The device stamps each packet with a capture pts, so if
  // arrival time pulls ahead of pts time, packets are taking progressively
  // longer to arrive and the delay is upstream of this process: the encoder
  // or the link, not the decoder. Measured relative to the first packet, so
  // only the growth matters, not the absolute offset.
  #trackArrival(pts: number): void {
    if (!pts) return;
    const now = performance.now();
    if (this.#firstPts === null) {
      this.#firstPts = pts;
      this.#firstArrival = now;
      return;
    }
    const devicePassed = (pts - this.#firstPts) / 1000;
    const localPassed = now - this.#firstArrival!;
    this.#arrivalLagMs = localPassed - devicePassed;
  }

  stats(): DecoderStats {
    return {
      arrivalLagMs: this.#arrivalLagMs,
      queued: this.#decoder?.decodeQueueSize ?? 0,
    };
  }

  // Frames painted since the last call, for the fps readout.
  takeFrameCount(): number {
    const n = this.#framesThisSecond;
    this.#framesThisSecond = 0;
    return n;
  }

  setSize(width: number, height: number): void {
    this.width = this.#canvas.width = width;
    this.height = this.#canvas.height = height;
    this.#onResize?.(this);
  }

  close(): void {
    if (this.#decoder && this.#decoder.state !== "closed") this.#decoder.close();
    this.#decoder = null;
  }

  reset(): void {
    this.close();
    this.#config = null;
    this.#seenFrame = false;
    this.#firstPts = null;
    this.#firstArrival = null;
    this.#arrivalLagMs = 0;
    this.width = this.height = 0;
  }
}

// Build "avc1.PPCCLL" from the profile, constraint and level bytes of the SPS.
// Exported for tests; the fallback is baseline 3.1, which every device supports.
export function codecStringFromSps(data: Uint8Array): string {
  for (let i = 0; i + 5 < data.length; i++) {
    if (data[i] !== 0 || data[i + 1] !== 0) continue;
    let off: number;
    if (data[i + 2] === 1) off = i + 3;
    else if (data[i + 2] === 0 && data[i + 3] === 1) off = i + 4;
    else continue;
    if ((data[off] & 0x1f) === 7) {
      const hex = (b: number) => b.toString(16).padStart(2, "0");
      return `avc1.${hex(data[off + 1])}${hex(data[off + 2])}${hex(data[off + 3])}`;
    }
    i = off;
  }
  return "avc1.42e01f";
}
