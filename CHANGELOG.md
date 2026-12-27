# Changelog

All notable changes to **AetherMusic** are documented in this file.

## [2026.12.1] - 2026-12-27

### 修復問題
- **Android 串流播放中斷**：本機 Proxy 改約 1 MiB 分段 Range 抓取（正確 206/Content-Range、段落短讀續抓、403/410 重新萃取），不再用一條開放式長連線串完整首；前端新增 stall watchdog，停滯滿 8 秒自動重載串流並 seek 回原位置（有限次數退避，睡眠停止鎖定期間不觸發）。實機效果待維護者驗證。
- **手機排版**：單欄響應式斷點 768px 拉高到 1024px，佇列／歌曲資訊改可開關抽屜面板，桌面版面不變。

## [2026.12.0] - 2026-12-26

### 修復問題
- **Android 串流與背景播放修復**：新增 5 組純 Rust InnerTube 用戶端備援、獨立非連線池 `Connection: close` HTTP 請求與串流 URL 探測；移除 Range Proxy 重複背景下載並改進 403/410 排除重試；修正 Android `MainActivity.onPause()` 凍結 WebView 與 `AudioContext` 掛起靜音問題，新增 `adb logcat -s AetherMusic` 診斷輸出。
- **睡眠定時器修復**：改採 `Date.now()` 目標時間戳與 `stoppedBySleep` 鎖定狀態，徹底阻擋背景漂移與到期後任何自動接力（下一首、Crossfade、Gapless、自動推薦、單曲循環），並補上單元測試。

### 新增功能
- **AutoEq 匯入與參數 EQ**：支援 Equalizer APO / AutoEq `.txt` 匯入匯出、最多 16 組濾波器（`PK/LSC/HSC/LP/HP`）與內建目標曲線。
- **本機音樂庫專輯牆**：掃描深度提高至 6 層 / 2000 首，支援曲目編號、年份、ReplayGain、MP4 封面與資料夾封面，新增專輯牆／全部曲目／藝人檢視。
- **ReplayGain 音量正規化**：整合本機標籤與 YouTube `loudnessDb` 響度資訊與防削波保護。
- **桌面懸浮歌詞、Discord Rich Presence、Last.fm Scrobble 與 JSON/M3U 歌單匯入**。
- **原生音訊引擎架構評估報告**：新增 `docs/native-audio-engine-assessment.md`。

### 移除與變更
- **完整移除 AI DJ Mix**（語音串場、Mood Vibes、Bass-Swap 轉場與相關 UI／設定），保留獨立的 Crossfade（0–12 秒）與 Gapless 無縫預載。
- **UI 減法與誠實標示**：設定頁分組摺疊、修正 Pure Direct 說法為「DSP 直通（繞過動態壓縮／限幅器）」、移除多餘徽章、移除右側重複歌詞分頁、底部播放列可顯示即時單句歌詞或迷你頻譜、提升次要文字對比度；明寫主力平台（Windows / Linux / Android）、macOS 社群實驗版與 iOS 不支援。
- **CI 與簽章硬化**：Android Release 嚴格檢查全部 4 個簽章 Secrets 並攔截 debug／CI 憑證；發布流程驗證繁體中文 Release notes 完整性。

## [2026.11.1] - 2026-11-30

### Native Android APK & Official Release Signing
- Committed customized native Android project (`src-tauri/gen/android`) targeting Android 16 (API 36) with dark edge-to-edge launch theme and `network_security_config.xml` for the local Rust audio Range proxy.
- Added native Kotlin `MediaPlaybackService` (Foreground Service `mediaPlayback`) with `MediaSessionCompat`, lock-screen & notification shade media controls (album artwork, progress seek, Previous / Play-Pause / Next), `AudioManager` AudioFocus ducking/pause-resume, headphone disconnect (`ACTION_AUDIO_BECOMING_NOISY`) auto-pause, and battery-aware partial WakeLock/WifiLock.
- Added `MainActivity` native bridge (`window.AetherAndroidMedia`) with Edge-to-Edge Safe Area CSS inset injection (`--android-safe-top/bottom/left/right`), background WebView autoplay permission, Android hardware/gesture back navigation (minimizing to background while playing), and native `Intent.ACTION_VIEW` external link handling.
- Upgraded mobile responsive UI (`<= 768px` & `<= 480px`) with dynamic viewport height (`100dvh`), Safe Area padding, 1-tap mobile Settings header button, touch-friendly controls, and clean mobile bottom navigation.
- Configured Gradle `signingConfigs` (`keystore.properties` + GitHub Actions Secrets) with v1/v2/v3 APK signing, R8 ProGuard keep rules, strict release signing enforcement in `.github/workflows/release.yml` (fail-fast if official keystore secret is missing), and mandatory `zipalign` + `apksigner verify --print-certs` verification.

## [2026.11.0] - 2026-11-18

### Version & Release Pipeline
- Adopted CalVer `YYYY.MM.PATCH` versioning starting with `2026.11.0` across `package.json`, `Cargo.toml`, `tauri.conf.json`, and UI status views (dynamically queried via `@tauri-apps/api/app`).
- Added full 4-platform GitHub Actions release matrix (`windows-latest`, `macos-latest` Universal `.dmg`, `ubuntu-22.04` `.deb` & `.AppImage`, `ubuntu-latest` signed Android `.apk`) in `.github/workflows/release.yml` and `.github/workflows/cross-platform.yml`.

### Discovery, Search & Smart Recommendations
- Dynamic Home Dashboard with personalized **Jump Back In (近期常聽)**, **Daily Mix (為你推薦)** seeded by listening taste, **Top Charts (熱門排行榜)**, and **Moods & Genres (依曲風/心情探索)**.
- Expanded multi-category search (`歌曲`, `藝人`, `專輯`, `播放清單`, `MV 影片`, `綜合`) with live YTMAPI search suggestions and persistent search history.
- Added dedicated **Artist & Album Detail** views displaying top tracks, albums, and similar artists.

### Library, Playlists, Local Scanner & Sound Capsule
- Full custom playlist management (create, rename, upload cover art, delete) with automatic duplicate detection and one-click deduplication (`一鍵移除重複歌曲`).
- In-playlist keyword filtering, sorting (`加入時間 / 歌名 / 藝人`), and drag-and-drop track reordering persisted to local storage.
- One-click import from YouTube / YouTube Music public playlist URLs and export to `.json` and `.m3u` formats.
- Local lossless music folder scanner (`.flac`, `.wav`, `.mp3`, `.ogg`, `.m4a`, `.alac`, `.aiff`, `.opus`) with pure-Rust ID3v2 / Vorbis / MP4 tag & embedded cover art parsing, streamed via local HTTP Range proxy.
- Added **Sound Capsule (個人聆聽統計)** showing cumulative/monthly listening time, Top 10 most played tracks, and favorite artists ranking.

### Audio Engine & Immersive Experience
- Added Gapless Playback preloading alongside configurable 0–12s DJ Crossfade transitions.
- Upgraded DSP equalizer to a **10-Band Graphic EQ** (`31Hz`–`16kHz`) with built-in presets (`Flat`, `Bass`, `Vocal`, `Pop`, `Rock`, `Classical`, `Club`, `Hi-Res`) and custom profile persistence, plus a **Loudness Normalization** toggle.
- Multi-style real-time Web Audio FFT visualizer (`Bars`, `Wave`, `Aurora`).
- Per-track persistent `±0.5s` lyrics timing offset storage.
- Added **Sleep Timer** (`15/30/45/60m` or end-of-track with 10-second smooth volume fade-out) and desktop **Mini Player** floating mode.

### Cross-Platform OS Integration & Reliability
- Standardized Tauri `app_data_dir` / `app_cache_dir` path resolution and 2GB LRU audio cache.
- Added cross-platform single-instance wakeup lock (`instance.port` + `/focus`), platform-isolated window effects (`#[cfg(target_os = "...")]`), and global media/keyboard shortcuts (`Ctrl/Cmd+Alt+Space`, etc.).
- Fixed app self-update download/installer execution, external browser URL opening, and `yt-dlp` standalone fallback.

## [0.2.1] - 2026-11-18
- Replaced Liquid Glass with crisp dark studio UI, redesigned app icon, fixed engine re-detection, and added Pure Direct audio path.

## [0.2.0] - 2026-11-18
- Initial cross-platform release with AI DJ Mix, dual-deck crossfade, local HTTP Range proxy, Windows SMTC, system tray, and 2GB LRU audio cache.
