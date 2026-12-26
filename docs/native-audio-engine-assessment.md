# AetherMusic 原生音訊引擎架構評估報告

- **撰寫日期**：2026-12-26
- **對應版本**：v2026.12.0（評估階段，尚未動工改寫播放核心）
- **評估範圍**：Windows WASAPI 獨佔模式（Bit-Perfect）、Android 14+ USB DAC Bit-Perfect 輸出、Linux ALSA/PipeWire 直通，以及現有 Web Audio DSP（10 段 EQ、AutoEq 參數 EQ、ReplayGain、FFT 頻譜、Crossfade / Gapless）遷移方案。

---

## 1. 背景與現行架構限制

AetherMusic 目前（含 v2026.12.0）採用 **WebView `<audio>` + Web Audio API（32-bit Float DSP）+ 本機 Rust HTTP Range Proxy** 架構。此架構在跨平台開發效率、串流緩衝與 UI 整合上有明顯優勢，但在高階發燒音訊輸出上存在無法突破的硬限制：

| 項目 | 現行 Web Audio / WebView 架構 | 原生音訊引擎需求 |
|---|---|---|
| **Windows WASAPI 獨佔模式（Bit-Perfect）** | ❌ 做不到。WebView2 永遠走 Windows Audio Session 共享混音器（Shared Mode），強制重取樣至系統設定取樣率（如 48 kHz）並套用系統 APO。 | ✅ 需透過 WASAPI `AUDCLNT_SHAREMODE_EXCLUSIVE` + `IAudioClient` 直接對硬體／USB DAC 送出原始 PCM 取樣率（44.1 / 48 / 88.2 / 96 / 192 kHz）。 |
| **Android 14+ Bit-Perfect USB DAC** | ❌ 做不到。Android WebView `<audio>` 走系統混音管線（AudioFlinger），固定重取樣至 48 kHz。 | ✅ Android 14（API 34+）提供 `AudioManager.getSupportedMixerAttributes()` 與 `AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT` + 原生 `AudioTrack`（Kotlin/JNI）直通 USB DAC。 |
| **DSP 一致性與延遲** | Web Audio 內建 `BiquadFilterNode`、`AnalyserNode`、`GainNode`；但在 Android 鎖屏或 WebView 節流時容易出現 AudioContext 掛起。 | 若切到原生引擎，10 段 EQ、AutoEq 參數 EQ、ReplayGain、Crossfade、FFT 頻譜都必須同步搬移至原生 DSP 管線（Rust）。 |
| **取樣率自動切換** | ❌ 固定為 `AudioContext.sampleRate`。 | ✅ 依每首曲目（例如 44.1k FLAC → 96k FLAC）動態重新初始化輸出裝置取樣率。 |

---

## 2. 候選架構選項比較

### 選項 A：全平台純 Rust 原生音訊引擎（`symphonia` + `rodio`/`cpal`/`wasapi` + Android JNI `AudioTrack`）

- **解碼層**：純 Rust `symphonia`（支援 FLAC、ALAC、WAV、MP3、AAC、Ogg Vorbis、Opus/WebM，零外部動態函式庫依賴）。
- **DSP 層**：純 Rust 實作 RBJ 二階濾波器（Biquad，支援 10 段圖形 EQ + 16 組 AutoEq 參數 EQ）、ReplayGain 增益、軟拐點 Limiter、雙緩衝 Gapless / Crossfade 混音器，以及 `rustfft`（或實數 FFT）計算頻譜後以 30 FPS 推送輕量事件至前端 Canvas。
- **輸出後端**：
  - **Windows**：`wasapi` crate（支援 Shared 與 Exclusive Bit-Perfect 切換、自動跟隨曲目取樣率）。
  - **Linux**：`cpal` / ALSA / PipeWire（支援硬體直通）。
  - **Android**：Kotlin `AudioTrack`（API 34+ 偵測 USB DAC 時自動申請 `MIXER_BEHAVIOR_BIT_PERFECT`），由 Rust 透過 JNI 或鎖自由環形緩衝（RingBuffer）供 PCM 幀；無 USB DAC 時退回低延遲 `Oboe` / `AudioTrack` 標準模式。
  - **macOS（社群實驗版）**：CoreAudio `cpal` 共享模式（視社群貢獻再補 HOG Mode）。
- **優點**：完全脫離 WebView 音訊限制；Android 背景播放與鎖屏徹底不受 WebView 節流影響；所有平台（桌面＋手機）DSP 與解碼邏輯 100% 統一；授權純粹相容 GPL-3.0。
- **缺點**：工程量最大，需自行維護串流 HTTP Range 讀取器（`MediaSource`）與 seek/buffer 狀態機。

### 選項 B：漸進雙軌制（保留 Web Audio 作為預設，新增「原生 Bit-Perfect 引擎」供本機無損與高階選項切換）

- **運作方式**：
  - 雲端串流（Opus/AAC）與一般聆聽預設仍走穩定的現有代理／Web Audio 管線。
  - 針對**本機無損音檔（FLAC / WAV / ALAC）**或手動啟用「原生音訊引擎（實驗）」時，改由 Rust 解碼並直通 WASAPI Exclusive / Android 14+ USB DAC `AudioTrack`。
  - 在 Bit-Perfect 模式下明確提示「啟用 Bit-Perfect 時將自動旁路 EQ / ReplayGain / Crossfade，以確保位元無損直出」。
- **優點**：風險最低、可最快讓 Windows WASAPI Exclusive 與 Android 14+ USB DAC 落地；不會在遷移期間弄壞現有雲端串流播放與 Seek 體驗。
- **缺點**：短期內存在兩套播放狀態同步邏輯（需封裝統一的 `PlaybackBackend` trait / 前端抽象層）。

### 選項 C：整合外部 C/C++ 引擎（`libmpv` 或 `FFmpeg` + `SDL`/`AudioTrack`）

- **優點**：格式相容度最高，內建串流緩衝與硬解。
- **缺點**：需在 Windows / Linux / Android（arm64）分別打包原生 `.dll` / `.so`，安裝檔體積暴增 30–60 MB；Android 14+ `MIXER_BEHAVIOR_BIT_PERFECT` 仍需自行魔改輸出後端；跨平台 CI 維護成本高。**不建議採用**。

---

## 3. DSP 與功能遷移盤點

若要將完整音訊鏈移至 Rust 原生引擎，各模組工作盤點如下：

| 模組 | 現行實作 | 遷移至 Rust 原生引擎做法 | 預估工時 |
|---|---|---|---|
| **解碼與串流 Seek** | `<audio>` + Rust Range Proxy | `symphonia` + 非同步 Range-backed `Read + Seek` 環形緩衝（支援雲端串流與本機檔） | 1.5–2 週 |
| **10 段 EQ + AutoEq 參數 EQ** | Web Audio `BiquadFilterNode` | 純 Rust Direct Form II Transposed Biquad（RBJ 公式，支援 `PK/LSC/HSC/LP/HP`，64-bit 係數防高 Q 值震盪） | 3–4 天 |
| **ReplayGain + Limiter** | Web Audio `GainNode` + `DynamicsCompressorNode` | 純 Rust 線性增益平滑（防爆音 ramp）+ Look-ahead Soft Limiter | 2–3 天 |
| **Gapless / Crossfade** | 雙 `<audio>` Deck + `GainNode` ramp | 單輸出執行緒＋預載下一首解碼器（Gapless 零樣本間隔；Crossfade 等功率曲線混音） | 4–5 天 |
| **即時 FFT 頻譜** | Web Audio `AnalyserNode` | 獨立分析執行緒讀取最近 1024 取樣做 Hann 窗 + FFT，以 ~30Hz 透過 Tauri Channel 送 64 個正規化 bar 值至 Canvas | 2–3 天 |
| **Windows WASAPI Exclusive** | 未支援 | `wasapi` crate（Event-driven exclusive mode + 格式協商 + 裝置拔插恢復） | 1–1.5 週 |
| **Android 14+ Bit-Perfect USB DAC** | 未支援 | Kotlin `AudioManager.setPreferredMixerAttributes` (`MIXER_BEHAVIOR_BIT_PERFECT`) + `AudioTrack` + JNI/FFI PCM 串流 | 1.5–2 週 |

**總計預估工作量**：
- **選項 B（先做本機無損 Bit-Perfect 雙軌版）**：約 **3–4 週**。
- **選項 A（全平台雲端＋本機全面原生引擎＋完整 DSP 遷移）**：約 **6–8 週**（含各硬體 DAC / 藍牙 / 電話中斷回歸測試）。

---

## 4. 風險分析

1. **Windows WASAPI 獨佔衝突**：獨佔模式下其他應用程式（如瀏覽器、Discord）無法同時發聲；需提供清楚的 UI 提示、自動退回 Shared Mode 機制，以及處理 USB DAC 熱拔插（`AUDCLNT_E_DEVICE_INVALIDATED`）。
2. **Android 廠商 ROM 與 USB DAC 差異**：Android 14 的 `MIXER_BEHAVIOR_BIT_PERFECT` 需裝置與外接 USB DAC 均宣告支援，部分品牌機仍會退回系統混音器；此外需妥善處理 USB 權限、耳機拔插、來電 AudioFocus 恢復。
3. **無實機自動化測試環境**：GitHub Actions 與雲端 VM 均無實體 USB DAC 與 Android 手機，原生音訊輸出必須由維護者在 Windows 實體機與 Android 14+ 實機接上 USB DAC 驗證。
4. **雲端串流格式變動**：YouTube WebM/Opus 與 fragmented MP4 (`moof/mdat`) 串流在 `symphonia` 下的即時 Seek 與不完整片段容錯需完整測試，避免倒退。

---

## 5. 建議的漸進遷移路線圖（推薦：先選項 B，逐步演進至選項 A）

```
Phase 1（約 2 週）：建立 Rust AudioEngine 抽象層 + 本機檔 symphonia 解碼 + 純 Rust DSP（Biquad EQ / ReplayGain / Limiter / FFT）
   ↓
Phase 2（約 1.5 週）：Windows WASAPI Shared / Exclusive（Bit-Perfect）後端落地，開放「實驗性原生引擎」開關
   ↓
Phase 3（約 2 週）：Android 原生 AudioTrack + Android 14+ USB DAC Bit-Perfect 實作，徹底解決 Android WebView 音訊與背景節流風險
   ↓
Phase 4（約 1.5 週）：接入雲端 HTTP Range 串流至 symphonia，達成全平台單一原生引擎後，再安全退役 Web Audio 播放路徑
```

---

## 6. 待 Lee 拍板的決策事項

請檢視以上評估並確認後續方向（未拍板前不會動工重寫播放核心）：

1. **優先採用哪個路線？**
   - 建議採 **選項 B → 漸進演進至選項 A**（先以開關形式上線原生引擎＋Windows WASAPI Exclusive／Android 14+ USB DAC，保留 Web Audio 作為穩定保底，待實機驗證無誤再全面切換）。
2. **Bit-Perfect 模式下的 DSP 行為**：
   - 啟用 Bit-Perfect 時，是否強制自動旁路 EQ / ReplayGain / Crossfade（標準發燒播放器做法，保證真正的位元直通），僅在 Shared / 一般模式啟用 DSP？
3. **實機驗證環境**：
   - Phase 2 / Phase 3 開發前，確認手邊可測試的 Windows DAC 型號與 Android 14+ 手機／USB DAC 小尾巴型號，方便我們針對對應取樣率與格式優先驗證。
