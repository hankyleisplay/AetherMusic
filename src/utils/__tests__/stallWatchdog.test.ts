import assert from "node:assert/strict";
import test from "node:test";
import {
  createStallWatchdogState,
  evaluateStallTick,
  STALL_MAX_ATTEMPTS,
  STALL_THRESHOLD_MS,
  type StallTickInput,
} from "../stallWatchdog.ts";

function tick(overrides: Partial<StallTickInput>): StallTickInput {
  return {
    reqId: 1,
    nowMs: 0,
    currentTimeSec: 10,
    isPlaying: true,
    stoppedBySleep: false,
    isStreamTrack: true,
    ...overrides,
  };
}

test("healthy advancing playback never reloads", () => {
  let state = createStallWatchdogState(1, 0);
  for (let i = 1; i <= 20; i++) {
    const r = evaluateStallTick(state, tick({ nowMs: i * 2000, currentTimeSec: 10 + i * 2 }));
    state = r.state;
    assert.equal(r.shouldReload, false);
  }
});

test("stalled currentTime triggers reload after threshold", () => {
  let state = createStallWatchdogState(1, 0);
  state = evaluateStallTick(state, tick({ nowMs: 0, currentTimeSec: 10 })).state;
  const before = evaluateStallTick(
    state,
    tick({ nowMs: STALL_THRESHOLD_MS - 1, currentTimeSec: 10 }),
  );
  assert.equal(before.shouldReload, false);
  const at = evaluateStallTick(before.state, tick({ nowMs: STALL_THRESHOLD_MS, currentTimeSec: 10 }));
  assert.equal(at.shouldReload, true);
  assert.equal(at.state.attempts, 1);
});

test("sleep stop lock never auto-resumes", () => {
  let state = createStallWatchdogState(1, 0);
  for (let i = 0; i < 10; i++) {
    const r = evaluateStallTick(
      state,
      tick({ nowMs: i * 5000, currentTimeSec: 10, stoppedBySleep: true }),
    );
    state = r.state;
    assert.equal(r.shouldReload, false);
  }
});

test("paused and local tracks are exempt", () => {
  let state = createStallWatchdogState(1, 0);
  const paused = evaluateStallTick(state, tick({ nowMs: 60_000, isPlaying: false }));
  assert.equal(paused.shouldReload, false);
  const local = evaluateStallTick(paused.state, tick({ nowMs: 120_000, isStreamTrack: false }));
  assert.equal(local.shouldReload, false);
});

test("attempts are capped with backoff", () => {
  let state = createStallWatchdogState(1, 0);
  state = evaluateStallTick(state, tick({ nowMs: 0, currentTimeSec: 10 })).state;
  let now = 0;
  let reloads = 0;
  for (let i = 0; i < 200; i++) {
    now += 2000;
    const r = evaluateStallTick(state, tick({ nowMs: now, currentTimeSec: 10 }));
    state = r.state;
    if (r.shouldReload) reloads += 1;
  }
  assert.equal(reloads, STALL_MAX_ATTEMPTS);
});

test("new request resets budget", () => {
  let state = createStallWatchdogState(1, 0);
  state = evaluateStallTick(state, tick({ nowMs: 0, currentTimeSec: 10 })).state;
  state = evaluateStallTick(state, tick({ nowMs: STALL_THRESHOLD_MS })).state;
  assert.equal(state.attempts, 1);
  const next = evaluateStallTick(state, tick({ reqId: 2, nowMs: STALL_THRESHOLD_MS + 1000 }));
  assert.equal(next.state.attempts, 0);
  assert.equal(next.shouldReload, false);
});

test("sustained progress after reload restores budget", () => {
  let state = createStallWatchdogState(1, 0);
  state = evaluateStallTick(state, tick({ nowMs: 0, currentTimeSec: 10 })).state;
  state = evaluateStallTick(state, tick({ nowMs: STALL_THRESHOLD_MS })).state;
  assert.equal(state.attempts, 1);
  // 40s of healthy playback after the reload.
  for (let i = 1; i <= 20; i++) {
    state = evaluateStallTick(
      state,
      tick({ nowMs: STALL_THRESHOLD_MS + i * 2000, currentTimeSec: 10 + i * 2 }),
    ).state;
  }
  assert.equal(state.attempts, 0);
});
