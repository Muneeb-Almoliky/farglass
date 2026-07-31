// Plays the raw PCM audio stream (48 kHz stereo s16le) through Web Audio.
//
// Chunks are scheduled back to back on a shared timeline. Where each one goes
// is decided by planChunk() in audio-schedule.ts; this file owns the Web Audio
// plumbing and the set of sources that have been scheduled but not yet played.
//
// Keeping that set is what makes a reset safe. Moving the timeline backwards
// without stopping the sources queued ahead of it leaves them playing under the
// new chunk, and Web Audio sums the overlap into the gain node as distortion.

import { advance, Scheduler } from "./audio-schedule";

const SAMPLE_RATE = 48000;
const CHANNELS = 2;

export interface AudioStats {
  // Seconds of audio scheduled but not yet heard. This is the A/V offset.
  backlog: number;
  // Lead the adaptive buffer has settled on.
  target: number;
  // Times the stream has run dry this session.
  starves: number;
}

export class AudioPlayer {
  #ctx: AudioContext | null = null;
  #gain: GainNode | null = null;
  #nextTime = 0;
  #scheduled = new Set<AudioBufferSourceNode>();
  #scheduler = new Scheduler();
  muted = false;

  start(): void {
    if (this.#ctx) return;
    this.#ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: "interactive" });
    this.#gain = this.#ctx.createGain();
    this.#gain.connect(this.#ctx.destination);
    this.#nextTime = 0;
    this.#scheduler = new Scheduler();
    this.setMuted(this.muted); // mute survives reconnects
  }

  stats(): AudioStats {
    const backlog = this.#ctx ? Math.max(0, this.#nextTime - this.#ctx.currentTime) : 0;
    return { backlog, target: this.#scheduler.target, starves: this.#scheduler.starves };
  }

  push(bytes: Uint8Array): void {
    if (!this.#ctx || !this.#gain) return;
    const frames = Math.floor(bytes.byteLength / (CHANNELS * 2));
    if (frames === 0) return;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const buffer = this.#ctx.createBuffer(CHANNELS, frames, SAMPLE_RATE);
    for (let ch = 0; ch < CHANNELS; ch++) {
      const out = buffer.getChannelData(ch);
      for (let i = 0; i < frames; i++) {
        out[i] = view.getInt16((i * CHANNELS + ch) * 2, true) / 0x8000;
      }
    }

    const plan = this.#scheduler.plan(this.#ctx.currentTime, this.#nextTime);
    if (plan.reset) this.#stopScheduled();

    const source = this.#ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = plan.rate;
    source.connect(this.#gain);
    source.start(plan.startAt);

    this.#scheduled.add(source);
    source.onended = () => this.#scheduled.delete(source);

    this.#nextTime = advance(plan.startAt, buffer.duration, plan.rate);
  }

  // Drops everything queued but not yet heard, so the timeline can be moved
  // without leaving sources playing across the seam.
  #stopScheduled(): void {
    for (const source of this.#scheduled) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Already finished; nothing to stop.
      }
    }
    this.#scheduled.clear();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.#gain) this.#gain.gain.value = muted ? 0 : 1;
  }

  stop(): void {
    this.#stopScheduled();
    this.#ctx?.close();
    this.#ctx = null;
    this.#gain = null;
    this.#nextTime = 0;
  }
}
