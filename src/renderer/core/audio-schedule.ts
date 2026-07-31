// Decides where on the AudioContext timeline the next PCM chunk goes.
//
// Split out from audio.ts so it can be tested without a real AudioContext.
//
// The backlog is how far ahead of the playback clock we have already scheduled.
// It has to stay positive or playback gaps, and small or audio drifts behind
// the video (decoder.ts paints frames as soon as they decode, so there is no
// video-side buffer to hide it).
//
// Those two goals conflict, and which one should win depends on the link. A
// fixed lead can't serve both: too small and a bad Wi-Fi link starves it into
// constant dropouts, too large and a good link pays lip sync it didn't need to.
// So the lead adapts. It grows when the stream starves and decays back down
// once things are stable. Same idea as a jitter buffer in a VoIP client.

// The lead a healthy link settles at, and the ceiling a bad one is allowed to
// grow to. TARGET_MIN is inside the ~125ms window where a lagging soundtrack
// stops being noticeable; TARGET_MAX is well past it, but a stream that is
// audibly out of sync still beats one that cuts out.
const TARGET_MIN = 0.12;
const TARGET_MAX = 0.4;

// Each starve multiplies the lead. Growing faster than we shrink means a bad
// link reaches a workable buffer in a couple of dropouts rather than a dozen.
const GROW_FACTOR = 1.5;

// Quiet time before the lead starts coming back down, and how fast it does.
const STABLE_S = 5;
const SHRINK_PER_S = 0.02;

// Backlog above the lead by this much is drained off; above it by this much
// again there is too much to drain and the timeline is cut instead.
const DRAIN_MARGIN = 0.02;
const RESET_MARGIN = 0.25;

// Playing 2% fast shifts pitch about 34 cents. Inaudible on speech and most
// content, and only applied while there is excess to remove.
const DRAIN_RATE = 1.02;

export interface ChunkPlan {
  // Stop pending sources and restart the timeline. Never set for a backwards
  // move without this flag: that is the overlap case that sums into distortion.
  reset: boolean;
  // Absolute context time to start this chunk at.
  startAt: number;
  // playbackRate for this chunk.
  rate: number;
}

export class Scheduler {
  #target = TARGET_MIN;
  #stableFor = 0;
  #lastNow: number | null = null;
  #starves = 0;

  // Current lead, in seconds. Read for diagnostics.
  get target(): number {
    return this.#target;
  }

  // How many times the stream has starved this session. A number that keeps
  // climbing means the link can't sustain the bitrate, which is not something
  // this scheduler can fix.
  get starves(): number {
    return this.#starves;
  }

  plan(now: number, nextTime: number): ChunkPlan {
    const elapsed = this.#lastNow === null ? 0 : Math.max(0, now - this.#lastNow);
    this.#lastNow = now;

    const backlog = nextTime - now;

    // Starved: nothing is queued, so playback has already gapped. Widen the
    // lead so the next hiccup of this size is absorbed instead of heard.
    if (backlog <= 0) {
      this.#starves++;
      this.#stableFor = 0;
      this.#target = Math.min(this.#target * GROW_FACTOR, TARGET_MAX);
      return { reset: true, startAt: now + this.#target, rate: 1 };
    }

    this.#stableFor += elapsed;
    if (this.#stableFor > STABLE_S) {
      this.#target = Math.max(TARGET_MIN, this.#target - SHRINK_PER_S * elapsed);
    }

    // Too far ahead to drain in reasonable time; cut. The caller stops what is
    // already scheduled, so this is a clean seam rather than an overlap.
    if (backlog > this.#target + RESET_MARGIN) {
      return { reset: true, startAt: now + this.#target, rate: 1 };
    }

    return {
      reset: false,
      startAt: nextTime,
      rate: backlog > this.#target + DRAIN_MARGIN ? DRAIN_RATE : 1,
    };
  }
}

// Timeline consumed by a chunk of `duration` seconds played at `rate`.
export function advance(startAt: number, duration: number, rate: number): number {
  return startAt + duration / rate;
}
