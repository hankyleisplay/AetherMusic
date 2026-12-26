export type ReplayGainMode = "off" | "track" | "album";

export interface ReplayGainInput {
  mode: ReplayGainMode;
  trackReplayGainDb?: number | null;
  streamLoudnessDb?: number | null;
  preampDb?: number;
  preventClipping?: boolean;
}

export interface ReplayGainResult {
  appliedDb: number;
  linearGain: number;
  source: "local-tag" | "youtube-loudness" | "none";
}

export function dbToLinearGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function computeReplayGainDb(input: ReplayGainInput): ReplayGainResult {
  if (input.mode === "off") {
    return { appliedDb: 0, linearGain: 1, source: "none" };
  }

  const preamp = Number.isFinite(input.preampDb) ? Number(input.preampDb) : 0;
  const maxDb = input.preventClipping === false ? 12 : 6;
  const minDb = -18;

  if (typeof input.trackReplayGainDb === "number" && Number.isFinite(input.trackReplayGainDb)) {
    const raw = input.trackReplayGainDb + preamp;
    const clamped = Math.max(minDb, Math.min(maxDb, Math.round(raw * 100) / 100));
    return {
      appliedDb: clamped,
      linearGain: dbToLinearGain(clamped),
      source: "local-tag",
    };
  }

  // YouTube InnerTube `loudnessDb` is loudness above -14 LUFS:
  // positive loudnessDb means track is louder than target -> attenuate by -loudnessDb.
  if (typeof input.streamLoudnessDb === "number" && Number.isFinite(input.streamLoudnessDb)) {
    const raw = -input.streamLoudnessDb + preamp;
    const clamped = Math.max(minDb, Math.min(maxDb, Math.round(raw * 100) / 100));
    return {
      appliedDb: clamped,
      linearGain: dbToLinearGain(clamped),
      source: "youtube-loudness",
    };
  }

  if (preamp !== 0) {
    const clamped = Math.max(minDb, Math.min(maxDb, Math.round(preamp * 100) / 100));
    return {
      appliedDb: clamped,
      linearGain: dbToLinearGain(clamped),
      source: "none",
    };
  }

  return { appliedDb: 0, linearGain: 1, source: "none" };
}
