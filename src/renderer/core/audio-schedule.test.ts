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

  // The reason the audio kept cutting out on Wi-Fi: a fixed 120ms lead is
  // narrower than the link's jitter, so it starved over and over. The buffer
  // has to grow itself out of that.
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
    s.plan(10, 0);
    s.plan(11, 0);
    expect(s.starves).toBe(2);
  });
});

describe("advance", () => {
  it("consumes less timeline when playing fast", () => {
    expect(advance(5, 0.1, 1)).toBeCloseTo(5.1);
    expect(advance(5, 0.1, 1.02)).toBeLessThan(5.1);
  });
});
