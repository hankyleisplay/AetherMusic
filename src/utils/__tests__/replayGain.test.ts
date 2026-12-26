import test from "node:test";
import assert from "node:assert/strict";
import { computeReplayGainDb, dbToLinearGain } from "../replayGain.ts";

test("ReplayGain off mode always returns unity gain", () => {
  const res = computeReplayGainDb({
    mode: "off",
    trackReplayGainDb: -7.5,
    streamLoudnessDb: 4.2,
    preampDb: 3,
  });
  assert.equal(res.appliedDb, 0);
  assert.equal(res.linearGain, 1);
  assert.equal(res.source, "none");
});

test("ReplayGain uses local track tag with preamp and clipping clamp", () => {
  const res = computeReplayGainDb({
    mode: "track",
    trackReplayGainDb: -6.0,
    preampDb: 1.5,
  });
  assert.equal(res.appliedDb, -4.5);
  assert.equal(res.source, "local-tag");
  assert.ok(Math.abs(res.linearGain - dbToLinearGain(-4.5)) < 1e-6);

  // Positive gain clamped to +6 dB when preventClipping is active
  const boosted = computeReplayGainDb({
    mode: "track",
    trackReplayGainDb: 5.0,
    preampDb: 4.0,
    preventClipping: true,
  });
  assert.equal(boosted.appliedDb, 6);
});

test("ReplayGain converts YouTube loudnessDb to attenuation", () => {
  const res = computeReplayGainDb({
    mode: "track",
    streamLoudnessDb: 3.8,
    preampDb: 0,
  });
  assert.equal(res.appliedDb, -3.8);
  assert.equal(res.source, "youtube-loudness");
  assert.ok(res.linearGain < 1);
});
