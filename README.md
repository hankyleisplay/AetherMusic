# AetherMusic

AetherMusic is a cross-platform cloud and local music player built with Tauri v2, Rust, React and TypeScript. It offers local library scanning, synchronized lyrics, EQ, crossfade and gapless playback.

[Download the latest release](https://github.com/hankyleisplay/AetherMusic/releases/latest) | [Changelog](CHANGELOG.md)

Windows x64, Linux x86_64 and Android arm64 are primary targets. macOS is experimental and untested; package availability varies by release. iOS is not supported. Check the release notes and SHA256SUMS.txt before installing.

Android playback changes in v2026.12.1 await real-device verification; see the release notes for details.


跨平台雲端與本機音樂播放器，採用 **Tauri v2 + Rust + React + TypeScript** 建置。

## 平台支援狀態

| 平台 | 支援等級 | 備註 |
|---|---|---|
| **Windows (x64)** | 主力平台 | `.exe` (NSIS) / `.msi`，支援系統匣背景播放、SMTC 媒體控制、桌面懸浮歌詞、Discord RPC |
| **Linux (x86_64)** | 主力平台 | `.AppImage` / `.deb`，支援 MPRIS、桌面懸浮歌詞、Discord RPC |
| **Android (arm64-v8a)** | 主力平台 | 正式 Release 簽章 APK，支援前景 `MediaPlaybackService`、鎖屏控制與手勢返回 |
| **macOS (Universal)** | 社群實驗版 | 維護者無 Mac 實機可測試，僅依賴 CI 建置；失敗不阻擋主力平台發布 |
| **iOS** | 不支援 | 目前無 iOS 版本 |

## 主要功能（v2026.12.0）

- **雲端串流與本機音樂庫**：
  - 桌面端支援 `yt-dlp` 搭配內建 Rust 非同步 HTTP Range 代理（`127.0.0.1`），並具備純 Rust 多用戶端 InnerTube 備援（供 Android 與無 `yt-dlp` 環境使用）。
  - 串流音質如實顯示實際編碼格式（Opus / AAC）、位元率與取樣率；支援 **DSP 直通（繞過動態壓縮／限幅器）** 切換。
  - **本機音樂庫掃描與專輯牆**：遞迴掃描 FLAC / WAV / ALAC / MP3 / M4A / OGG / OPUS，純 Rust 解析 ID3v2 / Vorbis / MP4 標籤、曲目編號、年份、ReplayGain、內嵌與資料夾封面，提供專輯牆、全部曲目與藝人檢視。
- **專業音效與等化器（Audio Studio）**：
  - **AutoEq 匯入與參數 EQ（Parametric EQ）**：相容 Equalizer APO / AutoEq `.txt` 檔，最多 16 組濾波器（`PK` / `LSC` / `HSC` / `LP` / `HP`）、Preamp 調整與內建 Harman / IEF Neutral / Warm Studio 曲線。
  - **10 段圖形等化器（31 Hz – 16 kHz）** 與即時 FFT 頻譜視覺化（頻譜柱 / 波形 / 極光）。
  - **ReplayGain 音量正規化**：自動讀取本機 ReplayGain 標籤或 YouTube `loudnessDb`，並具防削波保護。
  - **Crossfade（0–12 秒）與 Gapless 無縫預載**：純淨平滑跨曲過渡（AI DJ Mix 已於 v2026.12.0 完整移除）。
- **同步歌詞與個人歌單**：
  - 三層同步歌詞引擎（LRCLIB → YTMAPI → `yt-dlp` 字幕），單一沉浸式中央歌詞舞台（點擊跳轉、每首獨立偏移記憶），桌面版另支援可拖曳置頂的**桌面懸浮歌詞視窗**。
  - 完整個人歌單管理、去重、YouTube 歌單匯入、本機 **JSON / M3U 歌單匯入與匯出**、2 GB LRU 離線快取與附封面標籤下載。
  - 支援 **Discord Rich Presence**（桌面版 IPC）、**Last.fm Scrobble** 與時間戳精準計時的**睡眠定時器**。

## 原生音訊引擎架構評估

針對 Windows WASAPI 獨佔模式（Bit-Perfect）與 Android 14+ Bit-Perfect USB DAC 輸出，詳見架構評估報告：

- [原生音訊引擎架構評估報告 (`docs/native-audio-engine-assessment.md`)](./docs/native-audio-engine-assessment.md)

## 授權

本專案採用 **GNU General Public License v3.0 (GPL-3.0)** 開源授權 — 詳見 [LICENSE](./LICENSE)。
