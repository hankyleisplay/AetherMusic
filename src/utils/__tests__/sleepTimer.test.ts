import test from "node:test";
import assert from "node:assert/strict";
import {
  armSleepAfterCurrentTrack,
  armSleepTimerMinutes,
  cancelSleepTimer,
  clearSleepStopLock,
  createInitialSleepTimerState,
  evaluateSleepOnTrackEnd,
  evaluateSleepTimerTick,
  getSleepFadeFactor,
  getSleepRemainingSeconds,
  shouldBlockAutoContinuation,
} from "../sleepTimer.ts";

test("timestamp countdown does not drift when background WebView sleeps for 20 minutes", () => {
  const t0 = 1_700_000_000_000;
  const armed = armSleepTimerMinutes(15, t0);
  assert.equal(getSleepRemainingSeconds(armed, t0), 900);
  assert.equal(shouldBlockAutoContinuation(armed, t0 + 60_000), false);

  // Simulate background throttling: timer wakes up 20 minutes later in a single tick
  const tWake = t0 + 20 * 60_000;
  const tick = evaluateSleepTimerTick(armed, tWake);
  assert.equal(tick.shouldStop, true);
  assert.equal(tick.remainingSec, 0);
  assert.equal(tick.fadeFactor, 0);
  assert.equal(tick.nextState.mode, "off");
  assert.equal(tick.nextState.stoppedBySleep, true);
  assert.equal(shouldBlockAutoContinuation(tick.nextState, tWake), true);
});

test("fade-out factor smoothly attenuates during final 10 seconds before expiry", () => {
  const t0 = 1_700_000_000_000;
  const armed = armSleepTimerMinutes(1, t0); // 60s
  assert.equal(getSleepFadeFactor(armed, t0 + 40_000), 1);
  const f5 = getSleepFadeFactor(armed, t0 + 55_000);
  assert.ok(f5 > 0.45 && f5 < 0.55, `expected ~0.5, got ${f5}`);
  const f1 = getSleepFadeFactor(armed, t0 + 59_500);
  assert.ok(f1 >= 0.05 && f1 <= 0.1, `expected near floor, got ${f1}`);
  assert.equal(getSleepFadeFactor(armed, t0 + 60_000), 0);
});

test("expired sleep timer blocks auto-next, crossfade, auto-radio until manual user playback", () => {
  const t0 = 1_700_000_000_000;
  const armed = armSleepTimerMinutes(5, t0);
  const expired = evaluateSleepTimerTick(armed, t0 + 5 * 60_000).nextState;

  // Even after time moves forward, stoppedBySleep keeps blocking all automatic relays
  assert.equal(shouldBlockAutoContinuation(expired, t0 + 6 * 60_000), true);
  const onEnd = evaluateSleepOnTrackEnd(expired, t0 + 6 * 60_000);
  assert.equal(onEnd.shouldStop, true);

  // Manual playback clears the lock
  const resumed = clearSleepStopLock(expired);
  assert.equal(resumed.stoppedBySleep, false);
  assert.equal(shouldBlockAutoContinuation(resumed, t0 + 6 * 60_000), false);
});

test("finish-current-track mode blocks crossfade/gapless preload and stops on track end", () => {
  const t0 = 1_700_000_000_000;
  const trackMode = armSleepAfterCurrentTrack();

  // Crossfade & preload must be blocked while armed for end-of-track sleep
  assert.equal(shouldBlockAutoContinuation(trackMode, t0), true);

  const onEnd = evaluateSleepOnTrackEnd(trackMode, t0 + 180_000);
  assert.equal(onEnd.shouldStop, true);
  assert.equal(onEnd.nextState.mode, "off");
  assert.equal(onEnd.nextState.stoppedBySleep, true);
  assert.equal(shouldBlockAutoContinuation(onEnd.nextState, t0 + 181_000), true);
});

test("cancelSleepTimer resets state cleanly", () => {
  const initial = createInitialSleepTimerState();
  assert.equal(shouldBlockAutoContinuation(initial, Date.now()), false);
  const cancelled = cancelSleepTimer();
  assert.deepEqual(cancelled, initial);
});
