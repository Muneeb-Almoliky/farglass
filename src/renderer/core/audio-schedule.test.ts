import { describe, expect, it } from "vitest";
import { advance, Scheduler } from "./audio-schedule";

// Drives a scheduler with chunks of `chunk` seconds arriving every `arrival`
// seconds of wall clock, returning the backlog after the run.
function run(
  scheduler: Scheduler,
  { chunk, arrival, count, startBacklog = 0 }:
  { chunk: number; arrival: number; count: number; startBacklog?: number },
): { now: number; nextTime: number } {
  let now = 10;
  let nextTime = now + startBacklog;
  for (let i = 0; i < count; i++) {
    const plan = scheduler.plan(now, nextTime);
    nextTime = advance(plan.startAt, chunk, plan.rate);
    now += arrival;
  }
  return { now, nextTime };
}

describe("Scheduler", () => {
  it("primes to the target lead when nothing is queued", () => {
    const s = new Scheduler();
    const plan = s.plan(10, 0);
    expect(plan.reset).toBe(true);
    expect(plan.startAt).toBeGreaterThan(10);
    expect(plan.rate).toBe(1);
  });

  it("appends at the current end while the backlog is healthy", () => {
    const s = new Scheduler();
    const plan = s.plan(10, 10.12);
    expect(plan.reset).toBe(false);
    expect(plan.startAt).toBe(10.12);
    expect(plan.rate).toBe(1);
  });

  it("plays fractionally fast to drain a moderate excess", () => {
    const s = new Scheduler();
    const plan = s.plan(10, 10.25);
    expect(plan.reset).toBe(false);
    expect(plan.rate).toBeGreaterThan(1);
  });

  // The regression that made audio distort: a backwards jump with sources still
  // queued ahead of it overlaps them, and Web Audio sums the overlap. Any
  // backwards move has to ask for a reset so the caller stops them first.
  it("never moves the timeline backwards without asking for a reset", () => {
    const s = new Scheduler();
    for (let backlog = 0; backlog <= 2; backlog += 0.01) {
      const now = 10 + backlog;
      const plan = s.plan(now, now + backlog);
      if (plan.startAt < now + backlog) expect(plan.reset).toBe(true);
    }
  });

  it("settles near the minimum lead on a link that keeps up", () => {
    const s = new Scheduler();
    const { now, nextTime } = run(s, { chunk: 0.1, arrival: 0.1, count: 400, startBacklog: 0.3 });
    expect(nextTime - now).toBeGreaterThan(0);
    expect(nextTime - now).toBeLessThanOrEqual(0.15);
    expect(s.target).toBeCloseTo(0.12, 2);
  });

  // Why the audio kept cutting out on Wi-Fi: a fixed 120ms lead is narrower
  // than the link's jitter, so it starved over and over.
  it("grows the lead when the stream keeps starving", () => {
    const s = new Scheduler();
    const before = s.target;
    for (let i = 0; i < 5; i++) s.plan(10 + i, 0); // always empty
    expect(s.target).toBeGreaterThan(before);
    expect(s.target).toBeLessThanOrEqual(0.4);
  });

  it("caps how far the lead can grow", () => {
    const s = new Scheduler();
    for (let i = 0; i < 100; i++) s.plan(10 + i, 0);
    expect(s.target).toBeLessThanOrEqual(0.4);
  });

  // The lead has to outlast the gap between stalls. Decaying faster than they
  // recur means it sits at the minimum every time one lands, starves, and
  // never grows into a buffer that would have covered them.
  it("holds the grown lead across periodic starves", () => {
    const s = new Scheduler();
    let now = 10;
    for (let i = 0; i < 4; i++) {
      s.plan(now, 0); // the stall
      now += 12; // healthy playback until the next one
      s.plan(now, now + s.target);
    }
    expect(s.target).toBeGreaterThan(0.3);
  });

  it("brings the lead back down once the link is stable again", () => {
    const s = new Scheduler();
    for (let i = 0; i < 5; i++) s.plan(10 + i, 0);
    const grown = s.target;
    expect(grown).toBeGreaterThan(0.12);

    run(s, { chunk: 0.1, arrival: 0.1, count: 2000, startBacklog: grown });
    expect(s.target).toBeLessThan(grown);
    expect(s.target).toBeCloseTo(0.12, 2);
  });

  it("counts starves so a link that cannot keep up is visible", () => {
    const s = new Scheduler();
    expect(s.starves).toBe(0);
    s.plan(10, 0); // first chunk: priming, not a starve
    s.plan(11, 0);
    s.plan(12, 0);
    expect(s.starves).toBe(2);
  });

  // The timeline is empty at the start of every session. Counting that as a
  // starve logged a "the link is behind" warning on a link that was fine.
  it("does not count priming an empty timeline as a starve", () => {
    const s = new Scheduler();
    const plan = s.plan(10, 0);
    expect(plan.reset).toBe(true);
    expect(s.starves).toBe(0);
    expect(s.target).toBeCloseTo(0.12, 3);
  });
});

describe("advance", () => {
  it("consumes less timeline when playing fast", () => {
    expect(advance(5, 0.1, 1)).toBeCloseTo(5.1);
    expect(advance(5, 0.1, 1.02)).toBeLessThan(5.1);
  });
});
