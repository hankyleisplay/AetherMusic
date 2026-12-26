import React, { useRef, useState } from "react";
import {
  Activity,
  Download,
  FolderOpen,
  Gauge,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
  Waves,
} from "lucide-react";
import type {
  EqPreset,
  EqSettings,
  ParametricEqBand,
  ParametricEqSettings,
  ReplayGainMode,
  StreamInfo,
  Track,
  VisualizerStyle,
} from "../types";
import {
  AUTOEQ_BUILTIN_PROFILES,
  formatAutoEqText,
  parseAutoEqText,
  type ParametricFilterType,
} from "../utils/autoEq";
import { SpectrumCanvas } from "./SpectrumCanvas";

export const EQ_BAND_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_10_FREQS = EQ_BAND_FREQS;
export const EQ_10_LABELS = ["31", "62", "125", "250", "500", "1K", "2K", "4K", "8K", "16K"];

export const EQ_PRESET_BANDS: Record<Exclude<EqPreset, "custom">, number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [5.5, 4.5, 3.0, 1.5, 0, -0.5, 0, 0.5, 1.0, 1.0],
  vocal: [-1.5, -1.0, 0, 1.5, 3.0, 3.5, 2.5, 1.5, 0.5, 0],
  pop: [1.5, 2.0, 1.0, 0, -0.5, 0.5, 2.0, 2.5, 2.0, 1.5],
  rock: [3.5, 2.5, 1.0, -0.5, -1.0, 0.5, 2.5, 3.5, 3.0, 2.0],
  classical: [0, 0, 0, 0, 0, 0, -0.5, -1.0, 1.5, 2.5],
  club: [4.5, 4.0, 2.5, 0.5, 0, 1.0, 2.0, 2.5, 3.0, 2.5],
  hires: [1.0, 0.5, 0, 0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0],
};

export function resolveEqBands(eq: EqSettings): number[] {
  if (eq.bands && eq.bands.length === 10) {
    return eq.bands;
  }
  if (eq.preset !== "custom" && EQ_PRESET_BANDS[eq.preset]) {
    return EQ_PRESET_BANDS[eq.preset];
  }
  if (eq.customBands && eq.customBands.length === 10) {
    return eq.customBands;
  }
  return [eq.low, eq.low, eq.low * 0.6, eq.mid * 0.5, eq.mid, eq.mid, eq.mid * 0.5, eq.high * 0.6, eq.high, eq.high];
}

const EQ_PRESET_ITEMS: { id: EqPreset; label: string }[] = [
  { id: "flat", label: "原音平坦" },
  { id: "hires", label: "細節解析" },
  { id: "vocal", label: "人聲清澈" },
  { id: "bass", label: "低頻強化" },
  { id: "pop", label: "流行" },
  { id: "rock", label: "搖滾" },
  { id: "classical", label: "古典" },
  { id: "club", label: "電子律動" },
  { id: "custom", label: "自訂" },
];

const DEFAULT_PARAMETRIC: ParametricEqSettings = {
  enabled: false,
  profileName: "",
  preampDb: 0,
  bands: [],
};

interface AudioStudioPanelProps {
  currentTrack: Track | null;
  streamInfo: StreamInfo | null;
  isPlaying: boolean;
  crossfadeSec: number;
  onCrossfadeChange: (sec: number) => void;
  eq: EqSettings;
  onEqPresetChange: (preset: EqPreset) => void;
  onEqBandChange: (bandIndex: number, value: number) => void;
  onEqReset: () => void;
  onParametricEqChange: (next: ParametricEqSettings) => void;
  replayGainMode: ReplayGainMode;
  replayGainPreampDb: number;
  appliedReplayGainDb: number;
  appliedReplayGainSource: "local-tag" | "youtube-loudness" | "none";
  onReplayGainModeChange: (mode: ReplayGainMode) => void;
  onReplayGainPreampChange: (db: number) => void;
  analyser: AnalyserNode | null;
  visualizerStyle: VisualizerStyle;
  onVisualizerStyleChange: (style: VisualizerStyle) => void;
  onImportLocalFiles: (files: FileList | null) => void;
  onNotify: (msg: string) => void;
}

export const AudioStudioPanel: React.FC<AudioStudioPanelProps> = ({
  currentTrack,
  streamInfo,
  isPlaying,
  crossfadeSec,
  onCrossfadeChange,
  eq,
  onEqPresetChange,
  onEqBandChange,
  onEqReset,
  onParametricEqChange,
  replayGainMode,
  replayGainPreampDb,
  appliedReplayGainDb,
  appliedReplayGainSource,
  onReplayGainModeChange,
  onReplayGainPreampChange,
  analyser,
  visualizerStyle,
  onVisualizerStyleChange,
  onImportLocalFiles,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoEqFileRef = useRef<HTMLInputElement | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");

  const bands10 = resolveEqBands(eq);
  const peq: ParametricEqSettings = eq.parametric ?? DEFAULT_PARAMETRIC;

  const updatePeq = (patch: Partial<ParametricEqSettings>) => {
    onParametricEqChange({ ...peq, ...patch });
  };

  const handleImportAutoEqText = (text: string, profileName?: string) => {
    const res = parseAutoEqText(text, 16);
    if (res.bands.length === 0 && res.preampDb === 0) {
      onNotify("未偵測到有效的 AutoEq / Equalizer APO 濾波器語法");
      return;
    }
    onParametricEqChange({
      enabled: true,
      profileName: profileName || "已匯入 AutoEq 設定",
      preampDb: res.preampDb,
      bands: res.bands,
    });
    const warnSuffix = res.warnings.length > 0 ? `（略過 ${res.warnings.length} 行）` : "";
    onNotify(`已套用 ${res.bands.length} 組參數濾波器，Preamp ${res.preampDb.toFixed(1)} dB${warnSuffix}`);
    setShowPasteBox(false);
    setPasteText("");
  };

  const handleAutoEqFileChange = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const baseName = file.name.replace(/\.txt$/i, "");
      handleImportAutoEqText(content, baseName);
    } catch {
      onNotify("讀取 AutoEq 檔案失敗");
    }
  };

  const handleExportAutoEq = () => {
    const txt = formatAutoEqText(peq);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(txt).then(
        () => onNotify("已複製 AutoEq 設定文字到剪貼簿"),
        () => onNotify("複製失敗"),
      );
    }
  };

  const handleUpdateBand = (idx: number, patch: Partial<ParametricEqBand>) => {
    const nextBands = peq.bands.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    updatePeq({ bands: nextBands });
  };

  const handleAddBand = () => {
    if (peq.bands.length >= 16) {
      onNotify("最多支援 16 組參數濾波器");
      return;
    }
    updatePeq({
      enabled: true,
      bands: [
        ...peq.bands,
        { enabled: true, filterType: "PK", freq: 1000, gain: 0, q: 1.0 },
      ],
    });
  };

  const handleRemoveBand = (idx: number) => {
    updatePeq({ bands: peq.bands.filter((_, i) => i !== idx) });
  };

  const sourceLabel =
    appliedReplayGainSource === "local-tag"
      ? "本機 ReplayGain 標籤"
      : appliedReplayGainSource === "youtube-loudness"
        ? "YouTube 串流響度資訊"
        : "目前曲目無響度標籤";

  return (
    <div className="audio-studio-view">
      {/* Header + Live Spectrum */}
      <div className="studio-card studio-hero-card">
        <div className="studio-card-head">
          <div>
            <h2>
              <Sliders size={20} /> 音效控制台
            </h2>
            <p className="studio-desc">
              10 段圖形等化器、AutoEq 參數 EQ、ReplayGain 音量正規化與無縫淡入淡出皆於 Web Audio 32-bit 浮點管線即時運算。
            </p>
          </div>
          <div className="studio-head-actions">
            <div className="viz-style-group">
              {(["bars", "wave", "aurora"] as VisualizerStyle[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`chip-btn ${visualizerStyle === st ? "active" : ""}`}
                  onClick={() => onVisualizerStyleChange(st)}
                >
                  {st === "bars" ? "頻譜柱" : st === "wave" ? "波形" : "極光"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="studio-spectrum-box">
          <SpectrumCanvas
            analyser={analyser}
            isPlaying={isPlaying}
            variant="wide"
            mode={visualizerStyle}
          />
          <div className="studio-stream-meta">
            <span>
              {currentTrack ? `${currentTrack.title} · ${currentTrack.artist}` : "尚未播放曲目"}
            </span>
            {streamInfo && (
              <span className="studio-format-readout">
                {streamInfo.acodec.toUpperCase()} · {streamInfo.abr} · {streamInfo.sampleRate}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* AutoEq & Parametric EQ */}
      <div className="studio-card">
        <div className="studio-card-head">
          <div>
            <h3>
              <Activity size={18} /> AutoEq 匯入與參數 EQ（Parametric EQ）
            </h3>
            <p className="studio-desc">
              相容標準 AutoEq / Equalizer APO ParametricEQ <code>.txt</code> 格式（最多 16 組濾波器，支援 PK / LSC / HSC / LP / HP），與 10 段 EQ 串聯生效。
            </p>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={peq.enabled}
              onChange={(e) => updatePeq({ enabled: e.target.checked })}
            />
            <span>{peq.enabled ? "已啟用" : "已停用"}</span>
          </label>
        </div>

        <div className="autoeq-toolbar">
          <input
            ref={autoEqFileRef}
            type="file"
            accept=".txt,text/plain"
            style={{ display: "none" }}
            onChange={(e) => {
              void handleAutoEqFileChange(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="primary-btn"
            onClick={() => autoEqFileRef.current?.click()}
          >
            <Upload size={15} /> 匯入 AutoEq .txt
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => setShowPasteBox((v) => !v)}
          >
            貼上 AutoEq 文字
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={handleExportAutoEq}
            disabled={peq.bands.length === 0}
          >
            <Download size={15} /> 複製設定文字
          </button>
          <button type="button" className="ghost-btn" onClick={handleAddBand}>
            <Plus size={15} /> 新增濾波器
          </button>
        </div>

        <div className="autoeq-presets">
          {AUTOEQ_BUILTIN_PROFILES.map((prof) => (
            <button
              key={prof.id}
              type="button"
              className={`chip-btn ${peq.profileName === prof.name ? "active" : ""}`}
              title={prof.description}
              onClick={() => {
                onParametricEqChange({
                  enabled: prof.bands.length > 0,
                  profileName: prof.name,
                  preampDb: prof.preampDb,
                  bands: prof.bands.map((b) => ({ ...b })),
                });
                onNotify(
                  prof.bands.length > 0
                    ? `已套用預設曲線：${prof.name}`
                    : "已清空參數 EQ 濾波器",
                );
              }}
            >
              {prof.name}
            </button>
          ))}
        </div>

        {showPasteBox && (
          <div className="autoeq-paste-box">
            <textarea
              rows={5}
              placeholder={"貼上 AutoEq ParametricEQ.txt 內容，例如：\nPreamp: -6.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.71\nFilter 2: ON PK Fc 235 Hz Gain -3.2 dB Q 1.41"}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
            <div className="autoeq-paste-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => handleImportAutoEqText(pasteText, "貼上的 AutoEq 設定")}
              >
                解析並套用
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  setShowPasteBox(false);
                  setPasteText("");
                }}
              >
                取消
              </button>
            </div>
          </div>
        )}

        <div className="peq-preamp-row">
          <div className="peq-preamp-label">
            <span>前級衰減（Preamp）{peq.profileName ? ` · ${peq.profileName}` : ""}</span>
            <strong>{peq.preampDb > 0 ? `+${peq.preampDb.toFixed(1)}` : peq.preampDb.toFixed(1)} dB</strong>
          </div>
          <input
            type="range"
            min={-15}
            max={6}
            step={0.1}
            value={peq.preampDb}
            onChange={(e) => updatePeq({ preampDb: Number(e.target.value) })}
          />
        </div>

        {peq.bands.length > 0 ? (
          <div className="peq-band-table">
            <div className="peq-band-header">
              <span>啟用</span>
              <span>類型</span>
              <span>頻率 (Hz)</span>
              <span>增益 (dB)</span>
              <span>Q 值</span>
              <span />
            </div>
            {peq.bands.map((band, idx) => (
              <div key={idx} className={`peq-band-row ${band.enabled ? "" : "muted"}`}>
                <input
                  type="checkbox"
                  checked={band.enabled}
                  onChange={(e) => handleUpdateBand(idx, { enabled: e.target.checked })}
                />
                <select
                  value={band.filterType}
                  onChange={(e) =>
                    handleUpdateBand(idx, { filterType: e.target.value as ParametricFilterType })
                  }
                >
                  <option value="PK">PK (峰值)</option>
                  <option value="LSC">LSC (低頻架)</option>
                  <option value="HSC">HSC (高頻架)</option>
                  <option value="LP">LP (低通)</option>
                  <option value="HP">HP (高通)</option>
                </select>
                <input
                  type="number"
                  min={20}
                  max={22000}
                  step={1}
                  value={band.freq}
                  onChange={(e) =>
                    handleUpdateBand(idx, {
                      freq: Math.max(20, Math.min(22000, Number(e.target.value) || 20)),
                    })
                  }
                />
                <input
                  type="number"
                  min={-24}
                  max={24}
                  step={0.1}
                  value={band.gain}
                  onChange={(e) =>
                    handleUpdateBand(idx, {
                      gain: Math.max(-24, Math.min(24, Number(e.target.value) || 0)),
                    })
                  }
                />
                <input
                  type="number"
                  min={0.1}
                  max={20}
                  step={0.05}
                  value={band.q}
                  onChange={(e) =>
                    handleUpdateBand(idx, {
                      q: Math.max(0.1, Math.min(20, Number(e.target.value) || 0.71)),
                    })
                  }
                />
                <button
                  type="button"
                  className="icon-btn"
                  title="移除此濾波器"
                  onClick={() => handleRemoveBand(idx)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="studio-empty-hint">
            尚未載入參數濾波器。可匯入耳機型號的 AutoEq <code>.txt</code> 檔，或從上方選擇預設目標曲線。
          </p>
        )}
      </div>

      {/* 10-Band Graphic EQ */}
      <div className="studio-card">
        <div className="studio-card-head">
          <div>
            <h3>10 段圖形等化器（31 Hz – 16 kHz）</h3>
            <p className="studio-desc">可快速套用音色預設，或微調各頻段增益（-12 dB ~ +12 dB）。</p>
          </div>
          <button type="button" className="ghost-btn" onClick={onEqReset}>
            <RotateCcw size={14} /> 重設平坦
          </button>
        </div>

        <div className="eq-preset-row">
          {EQ_PRESET_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`chip-btn ${eq.preset === item.id ? "active" : ""}`}
              onClick={() => onEqPresetChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="eq-10-grid">
          {bands10.map((val, idx) => (
            <div key={EQ_10_FREQS[idx]} className="eq-10-band">
              <span className="eq-val">{val > 0 ? `+${val.toFixed(0)}` : val.toFixed(0)}</span>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={val}
                aria-label={`${EQ_10_LABELS[idx]} Hz`}
                onChange={(e) => onEqBandChange(idx, Number(e.target.value))}
              />
              <span className="eq-freq">{EQ_10_LABELS[idx]}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ReplayGain + Crossfade + Local File Quick Import */}
      <div className="studio-grid-2">
        <div className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3>
                <Gauge size={18} /> ReplayGain 音量正規化
              </h3>
              <p className="studio-desc">
                自動讀取本機音檔 ReplayGain 標籤或 YouTube 串流響度資訊，避免換曲時音量忽大忽小。
              </p>
            </div>
          </div>

          <div className="seg-buttons">
            {(
              [
                { id: "off", label: "關閉" },
                { id: "track", label: "單曲正規化" },
                { id: "album", label: "專輯正規化" },
              ] as { id: ReplayGainMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                className={`chip-btn ${replayGainMode === m.id ? "active" : ""}`}
                onClick={() => onReplayGainModeChange(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="peq-preamp-row" style={{ marginTop: 14 }}>
            <div className="peq-preamp-label">
              <span>ReplayGain 補償增益</span>
              <strong>
                {replayGainPreampDb > 0
                  ? `+${replayGainPreampDb.toFixed(1)}`
                  : replayGainPreampDb.toFixed(1)}{" "}
                dB
              </strong>
            </div>
            <input
              type="range"
              min={-6}
              max={6}
              step={0.5}
              value={replayGainPreampDb}
              onChange={(e) => onReplayGainPreampChange(Number(e.target.value))}
            />
          </div>

          <div className="rg-readout">
            <span>
              目前套用：
              <strong>
                {appliedReplayGainDb > 0
                  ? `+${appliedReplayGainDb.toFixed(2)}`
                  : appliedReplayGainDb.toFixed(2)}{" "}
                dB
              </strong>
            </span>
            <span className="rg-source">{sourceLabel}</span>
          </div>
        </div>

        <div className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3>
                <Waves size={18} /> 淡入淡出與無縫預載
              </h3>
              <p className="studio-desc">
                設為 0 秒時採純粹無縫預載切換；設為 1–12 秒時於曲目尾端自動進行平滑淡入淡出過渡。
              </p>
            </div>
          </div>

          <div className="peq-preamp-row">
            <div className="peq-preamp-label">
              <span>Crossfade 過渡秒數</span>
              <strong>{crossfadeSec === 0 ? "關閉（無縫接軌）" : `${crossfadeSec} 秒`}</strong>
            </div>
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={crossfadeSec}
              onChange={(e) => onCrossfadeChange(Number(e.target.value))}
            />
          </div>

          <div className="studio-local-import">
            <input
              ref={fileInputRef}
              type="file"
              accept=".flac,.wav,.mp3,.m4a,.alac,.ogg,.opus,.aiff,audio/*"
              multiple
              style={{ display: "none" }}
              onChange={(e) => {
                onImportLocalFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="ghost-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              <FolderOpen size={15} /> 快速匯入本機無損／高解析音檔（FLAC / WAV / ALAC）
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
