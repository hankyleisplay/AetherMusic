export type ParametricFilterType = "PK" | "LSC" | "HSC" | "LP" | "HP";

export interface ParametricEqBand {
  enabled: boolean;
  filterType: ParametricFilterType;
  freq: number;
  gain: number;
  q: number;
}

export interface ParametricEqSettings {
  enabled: boolean;
  profileName: string;
  preampDb: number;
  bands: ParametricEqBand[];
}

export interface AutoEqParseResult {
  preampDb: number;
  bands: ParametricEqBand[];
  warnings: string[];
}

export function normalizeFilterType(raw: string): ParametricFilterType {
  const upper = raw.trim().toUpperCase();
  if (upper === "LS" || upper === "LSC" || upper === "LOWSHELF") return "LSC";
  if (upper === "HS" || upper === "HSC" || upper === "HIGHSHELF") return "HSC";
  if (upper === "LP" || upper === "LPQ" || upper === "LOWPASS") return "LP";
  if (upper === "HP" || upper === "HPQ" || upper === "HIGHPASS") return "HP";
  return "PK";
}

export function mapFilterTypeToBiquad(filterType: string): BiquadFilterType {
  switch (normalizeFilterType(filterType)) {
    case "LSC":
      return "lowshelf";
    case "HSC":
      return "highshelf";
    case "LP":
      return "lowpass";
    case "HP":
      return "highpass";
    default:
      return "peaking";
  }
}

export function parseAutoEqText(input: string, maxBands: number = 16): AutoEqParseResult {
  let preampDb = 0;
  const bands: ParametricEqBand[] = [];
  const warnings: string[] = [];

  const lines = input.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.startsWith("#") || rawLine.startsWith("//")) {
      continue;
    }

    const preampMatch = /^Preamp\s*:\s*([+-]?\d+(?:\.\d+)?)\s*(?:dB)?/i.exec(rawLine);
    if (preampMatch) {
      const val = Number.parseFloat(preampMatch[1]);
      if (Number.isFinite(val)) {
        preampDb = Math.max(-24, Math.min(12, Math.round(val * 100) / 100));
      }
      continue;
    }

    const filterMatch =
      /^Filter(?:\s+\d+)?\s*:\s*(ON|OFF)\s+(PK|LS|LSC|HS|HSC|LP|LPQ|HP|HPQ)\s+Fc\s+(\d+(?:\.\d+)?)\s*(?:Hz)?(?:\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*(?:dB)?)?(?:\s+Q\s+(\d+(?:\.\d+)?))?/i.exec(
        rawLine,
      );
    if (filterMatch) {
      if (bands.length >= maxBands) {
        warnings.push(`第 ${i + 1} 行超過上限（最多 ${maxBands} 組濾波器），已略過`);
        continue;
      }
      const enabled = filterMatch[1].toUpperCase() === "ON";
      const filterType = normalizeFilterType(filterMatch[2]);
      const freq = Number.parseFloat(filterMatch[3]);
      const gain = filterMatch[4] !== undefined ? Number.parseFloat(filterMatch[4]) : 0;
      const q = filterMatch[5] !== undefined ? Number.parseFloat(filterMatch[5]) : 0.71;

      if (!Number.isFinite(freq) || freq < 20 || freq > 22000) {
        warnings.push(`第 ${i + 1} 行頻率超出範圍 (${filterMatch[3]} Hz)，已略過`);
        continue;
      }
      bands.push({
        enabled,
        filterType,
        freq: Math.round(freq * 10) / 10,
        gain: Math.max(-24, Math.min(24, Number.isFinite(gain) ? Math.round(gain * 100) / 100 : 0)),
        q: Math.max(0.1, Math.min(20, Number.isFinite(q) ? Math.round(q * 1000) / 1000 : 0.71)),
      });
    }
  }

  return { preampDb, bands, warnings };
}

export function formatAutoEqText(settings: ParametricEqSettings): string {
  const lines: string[] = [];
  if (settings.profileName.trim()) {
    lines.push(`# AetherMusic Parametric EQ - ${settings.profileName.trim()}`);
  }
  lines.push(`Preamp: ${settings.preampDb.toFixed(1)} dB`);
  settings.bands.forEach((b, idx) => {
    const state = b.enabled ? "ON" : "OFF";
    lines.push(
      `Filter ${idx + 1}: ${state} ${b.filterType} Fc ${b.freq} Hz Gain ${b.gain.toFixed(1)} dB Q ${b.q.toFixed(2)}`,
    );
  });
  return lines.join("\n");
}

export interface AutoEqBuiltinProfile {
  id: string;
  name: string;
  description: string;
  preampDb: number;
  bands: ParametricEqBand[];
}

export const AUTOEQ_BUILTIN_PROFILES: AutoEqBuiltinProfile[] = [
  {
    id: "harman-2018",
    name: "Harman Over-Ear 2018",
    description: "經典 Harman 曲線，適度增強低頻下潛與高頻空氣感",
    preampDb: -4.2,
    bands: [
      { enabled: true, filterType: "LSC", freq: 105, gain: 4.0, q: 0.71 },
      { enabled: true, filterType: "PK", freq: 240, gain: -1.4, q: 1.1 },
      { enabled: true, filterType: "PK", freq: 1800, gain: 1.5, q: 1.4 },
      { enabled: true, filterType: "PK", freq: 3200, gain: 2.2, q: 1.8 },
      { enabled: true, filterType: "HSC", freq: 10000, gain: 1.2, q: 0.71 },
    ],
  },
  {
    id: "ief-neutral",
    name: "IEF Neutral (Crinacle)",
    description: "自然中性取向，中頻人聲直白準確",
    preampDb: -2.0,
    bands: [
      { enabled: true, filterType: "LSC", freq: 85, gain: 1.8, q: 0.71 },
      { enabled: true, filterType: "PK", freq: 260, gain: -0.8, q: 1.0 },
      { enabled: true, filterType: "PK", freq: 2800, gain: 1.2, q: 1.6 },
      { enabled: true, filterType: "PK", freq: 6500, gain: -1.5, q: 2.5 },
    ],
  },
  {
    id: "warm-studio",
    name: "Warm Studio (防刺耳)",
    description: "柔化 6–8 kHz 齒音並補強中低頻厚度，適合長時間聆聽",
    preampDb: -3.0,
    bands: [
      { enabled: true, filterType: "LSC", freq: 120, gain: 2.6, q: 0.71 },
      { enabled: true, filterType: "PK", freq: 380, gain: 1.0, q: 1.0 },
      { enabled: true, filterType: "PK", freq: 6200, gain: -2.4, q: 2.2 },
      { enabled: true, filterType: "HSC", freq: 11000, gain: -1.2, q: 0.71 },
    ],
  },
  {
    id: "flat",
    name: "Flat (清空濾波器)",
    description: "停用所有參數濾波器",
    preampDb: 0,
    bands: [],
  },
];
