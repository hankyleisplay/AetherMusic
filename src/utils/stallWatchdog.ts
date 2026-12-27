/**
 * Stall watchdog for streamed playback.
 *
 * On Android the WebView <audio> element can sit in `waiting`/`stalled`
 * forever when the upstream stream stalls: no `error` event fires, so the
 * existing onError retry never triggers and playback just goes silent
 * ("a little sound, then nothing"). This module holds the pure decision
 * logic; App.tsx polls it and reloads the stream (seeking back to the
 * stall position) when it says so.
 */

export interface StallWatchdogState {
  /** Play request this state belongs to; a new request resets everything. */
  reqId: number;
  /** Last observed currentTime (seconds). */
  lastTimeSec: number;
  /** Wall-clock ms when currentTime last advanced. */
  lastAdvanceMs: number;
  /** Reload attempts already used for this request. */
  attempts: number;
  /** Earliest wall-clock ms the next reload may fire (backoff). */
  nextAllowedMs: number;
  /** Wall-clock ms of the last reload, for sustained-progress reset. */
  lastReloadMs: number;
}

export const STALL_THRESHOLD_MS = 8_000;
export const STALL_MAX_ATTEMPTS = 3;
/** Backoff before attempt 1/2/3 may fire again after a reload. */
export const STALL_BACKOFF_MS = [8_000, 16_000, 32_000];
/** Healthy playback this long after a reload restores the attempt budget. */
export const STALL_RECOVERY_MS = 30_000;

export function createStallWatchdogState(reqId: number, nowMs: number): StallWatchdogState {
  return {
    reqId,
    lastTimeSec: 0,
    lastAdvanceMs: nowMs,
    attempts: 0,
    nextAllowedMs: 0,
    lastReloadMs: 0,
  };
}

export interface StallTickInput {
  reqId: number;
  nowMs: number;
  currentTimeSec: number;
  /** Audio element is supposed to be playing (not paused/ended). */
  isPlaying: boolean;
  /** Sleep-timer stop lock: never auto-resume. */
  stoppedBySleep: boolean;
  /** Only streamed tracks can stall this way; local files are exempt. */
  isStreamTrack: boolean;
}

export interface StallTickResult {
  state: StallWatchdogState;
  shouldReload: boolean;
}

export function evaluateStallTick(
  prev: StallWatchdogState,
  input: StallTickInput,
): StallTickResult {
  // New track/request: fresh budget, grace period from now.
  if (input.reqId !== prev.reqId) {
    return { state: createStallWatchdogState(input.reqId, input.nowMs), shouldReload: false };
  }

  const state: StallWatchdogState = { ...prev };

  // Not playing (paused, ended, sleep-locked, local file): keep the
  // advance clock fresh so resuming later does not instantly "stall".
  if (!input.isPlaying || input.stoppedBySleep || !input.isStreamTrack) {
    state.lastTimeSec = input.currentTimeSec;
    state.lastAdvanceMs = input.nowMs;
    return { state, shouldReload: false };
  }

  const advanced = input.currentTimeSec > state.lastTimeSec + 0.25;
  if (advanced) {
    state.lastTimeSec = input.currentTimeSec;
    state.lastAdvanceMs = input.nowMs;
    // Sustained healthy playback after a reload earns the budget back.
    if (
      state.attempts > 0 &&
      state.lastReloadMs > 0 &&
      input.nowMs - state.lastReloadMs >= STALL_RECOVERY_MS
    ) {
      state.attempts = 0;
      state.nextAllowedMs = 0;
    }
    return { state, shouldReload: false };
  }

  // Seek backwards / track restart within same request: resync baseline.
  if (input.currentTimeSec < state.lastTimeSec - 1) {
    state.lastTimeSec = input.currentTimeSec;
    state.lastAdvanceMs = input.nowMs;
    return { state, shouldReload: false };
  }

  const stalledForMs = input.nowMs - state.lastAdvanceMs;
  if (
    stalledForMs >= STALL_THRESHOLD_MS &&
    state.attempts < STALL_MAX_ATTEMPTS &&
    input.nowMs >= state.nextAllowedMs
  ) {
    state.attempts += 1;
    state.lastReloadMs = input.nowMs;
    state.lastAdvanceMs = input.nowMs;
    state.lastTimeSec = input.currentTimeSec;
    const backoff =
      STALL_BACKOFF_MS[Math.min(state.attempts - 1, STALL_BACKOFF_MS.length - 1)];
    state.nextAllowedMs = input.nowMs + backoff;
    return { state, shouldReload: true };
  }

  return { state, shouldReload: false };
}
