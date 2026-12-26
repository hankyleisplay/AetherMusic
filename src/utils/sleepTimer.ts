export type SleepTimerMode = "off" | "timer" | "track";

export interface SleepTimerState {
  mode: SleepTimerMode;
  targetEndMs: number | null;
  stoppedBySleep: boolean;
}

export function createInitialSleepTimerState(): SleepTimerState {
  return {
    mode: "off",
    targetEndMs: null,
    stoppedBySleep: false,
  };
}

export function armSleepTimerMinutes(minutes: number, nowMs: number = Date.now()): SleepTimerState {
  const safeMinutes = Number.isFinite(minutes) ? Math.max(0.1, minutes) : 15;
  return {
    mode: "timer",
    targetEndMs: nowMs + Math.round(safeMinutes * 60_000),
    stoppedBySleep: false,
  };
}

export function armSleepAfterCurrentTrack(): SleepTimerState {
  return {
    mode: "track",
    targetEndMs: null,
    stoppedBySleep: false,
  };
}

export function cancelSleepTimer(): SleepTimerState {
  return {
    mode: "off",
    targetEndMs: null,
    stoppedBySleep: false,
  };
}

export function clearSleepStopLock(state: SleepTimerState): SleepTimerState {
  if (!state.stoppedBySleep) return state;
  return {
    ...state,
    stoppedBySleep: false,
  };
}

export function getSleepRemainingSeconds(state: SleepTimerState, nowMs: number = Date.now()): number {
  if (state.mode !== "timer" || state.targetEndMs === null) {
    return 0;
  }
  const remMs = state.targetEndMs - nowMs;
  if (remMs <= 0) return 0;
  return Math.ceil(remMs / 1000);
}

export function getSleepFadeFactor(
  state: SleepTimerState,
  nowMs: number = Date.now(),
  fadeWindowSec: number = 10,
): number {
  if (state.stoppedBySleep) return 0;
  if (state.mode !== "timer" || state.targetEndMs === null) return 1;
  const remMs = state.targetEndMs - nowMs;
  if (remMs <= 0) return 0;
  const windowMs = Math.max(1000, fadeWindowSec * 1000);
  if (remMs >= windowMs) return 1;
  return Math.max(0.05, remMs / windowMs);
}

export function evaluateSleepTimerTick(
  state: SleepTimerState,
  nowMs: number = Date.now(),
  fadeWindowSec: number = 10,
): {
  shouldStop: boolean;
  nextState: SleepTimerState;
  remainingSec: number;
  fadeFactor: number;
} {
  if (state.mode === "timer" && state.targetEndMs !== null && nowMs >= state.targetEndMs) {
    return {
      shouldStop: true,
      nextState: {
        mode: "off",
        targetEndMs: null,
        stoppedBySleep: true,
      },
      remainingSec: 0,
      fadeFactor: 0,
    };
  }
  return {
    shouldStop: false,
    nextState: state,
    remainingSec: getSleepRemainingSeconds(state, nowMs),
    fadeFactor: getSleepFadeFactor(state, nowMs, fadeWindowSec),
  };
}

export function evaluateSleepOnTrackEnd(
  state: SleepTimerState,
  nowMs: number = Date.now(),
): {
  shouldStop: boolean;
  nextState: SleepTimerState;
} {
  if (state.stoppedBySleep) {
    return { shouldStop: true, nextState: state };
  }
  if (state.mode === "track") {
    return {
      shouldStop: true,
      nextState: {
        mode: "off",
        targetEndMs: null,
        stoppedBySleep: true,
      },
    };
  }
  if (state.mode === "timer" && state.targetEndMs !== null && nowMs >= state.targetEndMs) {
    return {
      shouldStop: true,
      nextState: {
        mode: "off",
        targetEndMs: null,
        stoppedBySleep: true,
      },
    };
  }
  return { shouldStop: false, nextState: state };
}

/**
 * Returns true whenever automatic playback continuation (crossfade, gapless
 * preload, auto-next, auto-radio, or repeat-one relay) MUST be blocked.
 */
export function shouldBlockAutoContinuation(
  state: SleepTimerState,
  nowMs: number = Date.now(),
): boolean {
  if (state.stoppedBySleep) return true;
  if (state.mode === "track") return true;
  if (state.mode === "timer" && state.targetEndMs !== null && nowMs >= state.targetEndMs) {
    return true;
  }
  return false;
}
