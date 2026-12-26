import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTOEQ_BUILTIN_PROFILES,
  formatAutoEqText,
  mapFilterTypeToBiquad,
  parseAutoEqText,
} from "../autoEq.ts";

test("parseAutoEqText parses standard AutoEq ParametricEQ.txt format", () => {
  const sample = `
# Sony WH-1000XM5 AutoEq
Preamp: -6.4 dB
Filter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70
Filter 2: ON PK Fc 235 Hz Gain -3.2 dB Q 1.41
Filter 3: OFF PK Fc 1500 Hz Gain 1.8 dB Q 2.00
Filter 4: ON HSC Fc 10000 Hz Gain -2.1 dB Q 0.71
`;
  const parsed = parseAutoEqText(sample);
  assert.equal(parsed.preampDb, -6.4);
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.bands.length, 4);
  assert.deepEqual(parsed.bands[0], {
    enabled: true,
    filterType: "LSC",
    freq: 105,
    gain: 5.5,
    q: 0.7,
  });
  assert.equal(parsed.bands[2].enabled, false);
  assert.equal(mapFilterTypeToBiquad(parsed.bands[0].filterType), "lowshelf");
  assert.equal(mapFilterTypeToBiquad(parsed.bands[1].filterType), "peaking");
  assert.equal(mapFilterTypeToBiquad(parsed.bands[3].filterType), "highshelf");
});

test("formatAutoEqText round-trips back through parseAutoEqText", () => {
  const harman = AUTOEQ_BUILTIN_PROFILES[0];
  const exported = formatAutoEqText({
    enabled: true,
    profileName: harman.name,
    preampDb: harman.preampDb,
    bands: harman.bands,
  });
  const reparsed = parseAutoEqText(exported);
  assert.equal(reparsed.preampDb, harman.preampDb);
  assert.equal(reparsed.bands.length, harman.bands.length);
  assert.equal(reparsed.bands[0].freq, harman.bands[0].freq);
});

test("parseAutoEqText caps bands at maxBands and records warning", () => {
  const many = Array.from({ length: 20 }, (_, i) => `Filter ${i + 1}: ON PK Fc ${100 + i * 100} Hz Gain 1.0 dB Q 1.0`).join("\n");
  const parsed = parseAutoEqText(many, 16);
  assert.equal(parsed.bands.length, 16);
  assert.equal(parsed.warnings.length, 4);
});
