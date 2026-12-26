#![allow(dead_code)]

use crate::models::{AppState, CachedStream, LyricLine, StreamInfo, YtDlpRunner};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tokio::process::Command;

const STREAM_TTL_SECS: u64 = 1500; // 25 minutes

#[allow(unused_variables)]
fn apply_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

pub fn build_ytdlp_command(runner: &YtDlpRunner, args: &[&str]) -> Command {
    let mut cmd = match runner {
        YtDlpRunner::Executable(exe) => {
            let mut c = Command::new(exe);
            c.args(args);
            c
        }
        YtDlpRunner::PythonModule(py) => {
            let mut c = Command::new(py);
            c.arg("-m").arg("yt_dlp");
            c.args(args);
            c
        }
    };
    if let Ok(path_val) = std::env::var("PATH") {
        if path_val.contains('"') {
            cmd.env("PATH", path_val.replace('"', ""));
        }
    }
    apply_no_window(&mut cmd);
    cmd
}

async fn test_runner(runner: &YtDlpRunner) -> Option<String> {
    let mut cmd = build_ytdlp_command(runner, &["--version"]);
    let output = tokio::time::timeout(Duration::from_secs(6), cmd.output())
        .await
        .ok()?
        .ok()?;
    if output.status.success() {
        let ver = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !ver.is_empty() {
            return Some(ver);
        }
    }
    None
}

async fn has_node_runtime() -> bool {
    let mut cmd = Command::new("node");
    cmd.arg("-v");
    apply_no_window(&mut cmd);
    matches!(
        tokio::time::timeout(Duration::from_secs(2), cmd.output()).await,
        Ok(Ok(out)) if out.status.success()
    )
}

fn candidate_paths(app_data_dirs: &[PathBuf]) -> Vec<YtDlpRunner> {
    let mut candidates = Vec::new();

    for dir in app_data_dirs {
        #[cfg(target_os = "windows")]
        let local_bin = dir.join("bin").join("yt-dlp.exe");
        #[cfg(not(target_os = "windows"))]
        let local_bin = dir.join("bin").join("yt-dlp");
        if local_bin.exists() {
            candidates.push(YtDlpRunner::Executable(local_bin.to_string_lossy().to_string()));
        }
    }

    candidates.push(YtDlpRunner::Executable("yt-dlp".to_string()));

    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let py_root = PathBuf::from(local_app).join("Programs").join("Python");
            if let Ok(entries) = std::fs::read_dir(&py_root) {
                for entry in entries.flatten() {
                    let exe = entry.path().join("Scripts").join("yt-dlp.exe");
                    if exe.exists() {
                        candidates.push(YtDlpRunner::Executable(exe.to_string_lossy().to_string()));
                    }
                }
            }
        }
        if let Ok(user_profile) = std::env::var("USERPROFILE") {
            let roaming_py = PathBuf::from(user_profile)
                .join("AppData")
                .join("Roaming")
                .join("Python");
            if let Ok(entries) = std::fs::read_dir(&roaming_py) {
                for entry in entries.flatten() {
                    let exe = entry.path().join("Scripts").join("yt-dlp.exe");
                    if exe.exists() {
                        candidates.push(YtDlpRunner::Executable(exe.to_string_lossy().to_string()));
                    }
                }
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        for sys_path in ["/usr/bin/yt-dlp", "/usr/local/bin/yt-dlp"] {
            if PathBuf::from(sys_path).exists() {
                candidates.push(YtDlpRunner::Executable(sys_path.to_string()));
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            let user_bin = PathBuf::from(home).join(".local").join("bin").join("yt-dlp");
            if user_bin.exists() {
                candidates.push(YtDlpRunner::Executable(user_bin.to_string_lossy().to_string()));
            }
        }
    }

    candidates.push(YtDlpRunner::PythonModule("python".to_string()));
    candidates.push(YtDlpRunner::PythonModule("python3".to_string()));
    #[cfg(target_os = "windows")]
    candidates.push(YtDlpRunner::PythonModule("py".to_string()));

    candidates
}

#[cfg(not(target_os = "android"))]
pub async fn download_standalone_ytdlp(state: &AppState) -> Result<(YtDlpRunner, String), String> {
    let dir = crate::cache::resolve_base_data_dir(state).await;
    let bin_dir = dir.join("bin");
    tokio::fs::create_dir_all(&bin_dir)
        .await
        .map_err(|e| format!("Failed to create bin dir: {e}"))?;

    #[cfg(target_os = "windows")]
    let (url, filename) = (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
        "yt-dlp.exe",
    );
    #[cfg(target_os = "linux")]
    let (url, filename) = (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux",
        "yt-dlp",
    );
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    let (url, filename) = (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp",
        "yt-dlp",
    );

    let dest = bin_dir.join(filename);
    let tmp_dest = bin_dir.join(format!("{filename}.tmp"));
    let resp = state
        .http_client
        .get(url)
        .timeout(Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| format!("Failed to download yt-dlp: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Failed to download yt-dlp: HTTP {}", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading yt-dlp binary: {e}"))?;
    if bytes.len() < 100_000 {
        return Err("下載的 yt-dlp 二進位檔不完整".to_string());
    }
    tokio::fs::write(&tmp_dest, &bytes)
        .await
        .map_err(|e| format!("Failed saving yt-dlp: {e}"))?;
    let _ = tokio::fs::remove_file(&dest).await;
    tokio::fs::rename(&tmp_dest, &dest)
        .await
        .map_err(|e| format!("Failed finalizing yt-dlp binary: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = tokio::fs::metadata(&dest)
            .await
            .map_err(|e| e.to_string())?
            .permissions();
        perms.set_mode(0o755);
        tokio::fs::set_permissions(&dest, perms)
            .await
            .map_err(|e| e.to_string())?;
    }

    let runner = YtDlpRunner::Executable(dest.to_string_lossy().to_string());
    if let Some(ver) = test_runner(&runner).await {
        *state.ytdlp_cmd.write().await = Some(runner.clone());
        return Ok((runner, ver));
    }

    Err("下載後的 yt-dlp 無法通過執行驗證".to_string())
}

#[cfg(target_os = "android")]
pub async fn download_standalone_ytdlp(_state: &AppState) -> Result<(YtDlpRunner, String), String> {
    Err("Android 環境使用內建純 Rust InnerTube 音訊串流引擎".to_string())
}

pub async fn detect_or_setup_ytdlp(
    state: &AppState,
    allow_download: bool,
) -> Result<(YtDlpRunner, String), String> {
    #[cfg(target_os = "android")]
    {
        let _ = (state, allow_download);
        return Err("Android 環境使用內建純 Rust InnerTube 音訊串流引擎".to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        if let Some(existing) = state.ytdlp_cmd.read().await.clone() {
            if let Some(ver) = test_runner(&existing).await {
                return Ok((existing, ver));
            }
        }

        let base_dir = crate::cache::resolve_base_data_dir(state).await;
        let app_dir = state.app_data_dir.read().await.clone();
        let mut search_dirs = vec![base_dir];
        if let Some(d) = app_dir {
            if !search_dirs.contains(&d) {
                search_dirs.push(d);
            }
        }

        let candidates = candidate_paths(&search_dirs);
        for candidate in candidates {
            if let Some(ver) = test_runner(&candidate).await {
                *state.ytdlp_cmd.write().await = Some(candidate.clone());
                return Ok((candidate, ver));
            }
        }

        if allow_download {
            if let Ok(res) = download_standalone_ytdlp(state).await {
                return Ok(res);
            }
        }

        Err("找不到 yt-dlp，將改用內建純 Rust InnerTube 串流引擎。".to_string())
    }
}

pub async fn get_ytdlp_status(state: &AppState) -> (bool, String, String) {
    match detect_or_setup_ytdlp(state, false).await {
        Ok((runner, ver)) => {
            let path = match runner {
                YtDlpRunner::Executable(p) => p,
                YtDlpRunner::PythonModule(py) => format!("{py} -m yt_dlp"),
            };
            (true, ver, path)
        }
        Err(_) => (false, String::new(), String::new()),
    }
}

fn infer_mime_type(ext: &str, acodec: &str) -> String {
    let e = ext.to_lowercase();
    let c = acodec.to_lowercase();
    if e == "flac" || c.contains("flac") {
        "audio/flac".to_string()
    } else if e == "wav" {
        "audio/wav".to_string()
    } else if e == "m4a" || e == "mp4" || c.starts_with("mp4a") || c.contains("aac") || c.contains("alac") {
        "audio/mp4".to_string()
    } else if e == "webm" || c.contains("opus") || c.contains("vorbis") {
        "audio/webm".to_string()
    } else if e == "mp3" || c.contains("mp3") {
        "audio/mpeg".to_string()
    } else if e == "ogg" {
        "audio/ogg".to_string()
    } else {
        "audio/mp4".to_string()
    }
}

fn format_sample_rate(asr_raw: &str) -> String {
    let trimmed = asr_raw.trim();
    if let Ok(hz) = trimmed.parse::<f64>() {
        if hz >= 1000.0 {
            let khz = hz / 1000.0;
            if (khz - khz.round()).abs() < 0.05 {
                return format!("{} kHz", khz.round() as u64);
            }
            return format!("{khz:.1} kHz");
        }
    }
    "48 kHz".to_string()
}

pub fn build_quality_metadata(quality: &str, acodec: &str, sample_rate: &str) -> (String, String) {
    let lower_codec = acodec.to_lowercase();
    if lower_codec.contains("flac")
        || lower_codec.contains("alac")
        || lower_codec.contains("pcm")
        || lower_codec.contains("wav")
        || lower_codec.contains("aiff")
    {
        return (
            "無損音訊".to_string(),
            format!("無損格式 · {sample_rate}"),
        );
    }
    let codec_name = if lower_codec.contains("opus") {
        "Opus"
    } else if lower_codec.contains("mp4a") || lower_codec.contains("aac") {
        "AAC"
    } else if lower_codec.contains("vorbis") {
        "Vorbis"
    } else if lower_codec.contains("mp3") {
        "MP3"
    } else {
        "有損音訊"
    };
    let tier = match quality {
        "lossless" => "最高可用串流",
        "standard" => "標準省流",
        _ => "高音質串流",
    };
    (
        format!("{codec_name} 有損串流"),
        format!("{tier} · {sample_rate}"),
    )
}

pub async fn invalidate_stream_cache(state: &AppState, video_id: &str) {
    let prefix = format!("{video_id}:");
    let mut cache = state.stream_cache.write().await;
    cache.retain(|k, _| k != video_id && !k.starts_with(&prefix));
}

#[derive(Clone, Copy)]
struct InnerTubeClientProfile {
    id: &'static str,
    client_name: &'static str,
    client_version: &'static str,
    client_name_id: &'static str,
    device_make: &'static str,
    device_model: &'static str,
    os_name: &'static str,
    os_version: &'static str,
    android_sdk_version: Option<u32>,
    user_agent: &'static str,
    hl: &'static str,
    close_connection: bool,
}

const INNERTUBE_CLIENT_PROFILES: &[InnerTubeClientProfile] = &[
    InnerTubeClientProfile {
        id: "visionos_0_1",
        client_name: "VISIONOS",
        client_version: "0.1",
        client_name_id: "101",
        device_make: "Apple",
        device_model: "RealityDevice14,1",
        os_name: "visionOS",
        os_version: "1.3.21O771",
        android_sdk_version: None,
        user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        hl: "en",
        close_connection: true,
    },
    InnerTubeClientProfile {
        id: "android_vr",
        client_name: "ANDROID_VR",
        client_version: "1.65.10",
        client_name_id: "28",
        device_make: "Oculus",
        device_model: "Quest 3",
        os_name: "Android",
        os_version: "12L",
        android_sdk_version: Some(32),
        user_agent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
        hl: "en",
        close_connection: false,
    },
    InnerTubeClientProfile {
        id: "ios_producer",
        client_name: "IOS_PRODUCER",
        client_version: "0.147.945",
        client_name_id: "92",
        device_make: "Apple",
        device_model: "iPhone16,2",
        os_name: "iPhone",
        os_version: "18.3.2.22D82",
        android_sdk_version: None,
        user_agent: "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
        hl: "en",
        close_connection: false,
    },
    InnerTubeClientProfile {
        id: "ios",
        client_name: "IOS",
        client_version: "20.10.4",
        client_name_id: "5",
        device_make: "Apple",
        device_model: "iPhone16,2",
        os_name: "iPhone",
        os_version: "18.3.2.22D82",
        android_sdk_version: None,
        user_agent: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
        hl: "en",
        close_connection: false,
    },
    InnerTubeClientProfile {
        id: "visionos_1_02",
        client_name: "VISIONOS",
        client_version: "1.02",
        client_name_id: "101",
        device_make: "Apple",
        device_model: "RealityDevice17,1",
        os_name: "visionOS",
        os_version: "26.5.23O471",
        android_sdk_version: None,
        user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
        hl: "en",
        close_connection: true,
    },
];

pub fn build_http_client_for_stream(close_connection: bool, timeout_secs: u64) -> reqwest::Client {
    let mut builder = reqwest::Client::builder().timeout(Duration::from_secs(timeout_secs));
    if close_connection {
        builder = builder.pool_max_idle_per_host(0);
    }
    builder.build().unwrap_or_else(|_| reqwest::Client::new())
}

async fn fetch_innertube_visitor_data(state: &AppState, video_id: &str) -> String {
    if let Ok(next_resp) = state
        .http_client
        .post("https://music.youtube.com/youtubei/v1/next?prettyPrint=false")
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .json(&json!({
            "context": {
                "client": {
                    "clientName": "WEB_REMIX",
                    "clientVersion": "1.20260707.12.00",
                    "hl": "zh-TW",
                    "gl": "TW"
                }
            },
            "videoId": video_id
        }))
        .send()
        .await
    {
        if let Ok(next_json) = next_resp.json::<Value>().await {
            if let Some(vd) = next_json
                .pointer("/responseContext/visitorData")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                return vd.to_string();
            }
        }
    }

    if let Ok(vis_resp) = state
        .http_client
        .post("https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false")
        .json(&json!({
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": "2.20260708.00.00",
                    "hl": "zh-TW",
                    "gl": "TW"
                }
            }
        }))
        .send()
        .await
    {
        if let Ok(vis_json) = vis_resp.json::<Value>().await {
            if let Some(vd) = vis_json
                .pointer("/responseContext/visitorData")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                return vd.to_string();
            }
        }
    }

    String::new()
}

fn score_audio_candidate(f: &Value, quality: &str) -> u64 {
    let mime = f.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
    let bitrate = f.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0);
    let asr = f
        .get("audioSampleRate")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(44100);

    match quality {
        "standard" => {
            let cap_bonus = if bitrate <= 150_000 { 1_000_000 } else { 0 };
            cap_bonus + bitrate
        }
        "lossless" => {
            let tier_bonus = if bitrate >= 220_000 {
                2_000_000
            } else if bitrate >= 140_000 {
                1_000_000
            } else {
                0
            };
            let sr_bonus = if asr >= 48000 { 250_000 } else { 0 };
            let opus_bonus = if mime.contains("opus") { 100_000 } else { 0 };
            tier_bonus + sr_bonus + opus_bonus + bitrate
        }
        _ => {
            let m4a_bonus = if mime.contains("mp4a") { 200_000 } else { 0 };
            m4a_bonus + bitrate
        }
    }
}

fn select_ranked_candidates<'a>(player_json: &'a Value, quality: &str) -> Vec<&'a Value> {
    let mut selected: Vec<&'a Value> = Vec::new();
    let mut audio_only: Vec<&'a Value> = player_json
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|f| {
                    let mime = f.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
                    let url = f.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    mime.starts_with("audio/") && !url.is_empty()
                })
                .collect()
        })
        .unwrap_or_default();

    audio_only.sort_by_key(|f| score_audio_candidate(f, quality));
    if let Some(best) = audio_only.last().copied() {
        selected.push(best);
        let best_is_opus = best
            .get("mimeType")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .contains("opus");
        // Also keep the best alternate codec (e.g. M4A/AAC when Opus is first) in case one itag 403s
        if let Some(alt) = audio_only.iter().rev().find(|f| {
            let mime = f.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
            if best_is_opus {
                mime.contains("mp4a")
            } else {
                mime.contains("opus")
            }
        }) {
            selected.push(*alt);
        }
    }

    // Last-resort fallback: progressive muxed format with direct URL (e.g. itag 18)
    if let Some(muxed) = player_json
        .pointer("/streamingData/formats")
        .and_then(|v| v.as_array())
        .and_then(|arr| {
            arr.iter()
                .filter(|f| !f.get("url").and_then(|v| v.as_str()).unwrap_or("").is_empty())
                .max_by_key(|f| f.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0))
        })
    {
        selected.push(muxed);
    }

    selected
}

fn parse_stream_codec_fields(candidate: &Value, quality: &str) -> (String, String, String, String, String, String) {
    let full_mime = candidate
        .get("mimeType")
        .and_then(|v| v.as_str())
        .unwrap_or("audio/mp4");
    let base_mime = full_mime
        .split(';')
        .next()
        .unwrap_or("audio/mp4")
        .trim()
        .to_string();
    let acodec = if full_mime.contains("opus") {
        "opus".to_string()
    } else if full_mime.contains("mp4a.40.2") {
        "mp4a.40.2".to_string()
    } else if full_mime.contains("mp4a.40.5") {
        "mp4a.40.5".to_string()
    } else if full_mime.contains("mp4a") {
        "aac".to_string()
    } else {
        "aac".to_string()
    };
    let bitrate = candidate
        .get("bitrate")
        .and_then(|v| v.as_u64())
        .unwrap_or(128_000);
    let abr = format!("{} kbps", (bitrate as f64 / 1000.0).round() as u64);
    let asr_str = candidate
        .get("audioSampleRate")
        .and_then(|v| v.as_str())
        .unwrap_or("48000");
    let sample_rate = format_sample_rate(asr_str);
    let (bit_depth, quality_label) = build_quality_metadata(quality, &acodec, &sample_rate);
    (base_mime, acodec, abr, sample_rate, bit_depth, quality_label)
}

async fn probe_stream_url(
    client: &reqwest::Client,
    url: &str,
    user_agent: &str,
    close_connection: bool,
) -> Result<u16, String> {
    let mut req = client
        .get(url)
        .header(reqwest::header::USER_AGENT, user_agent)
        .header(reqwest::header::RANGE, "bytes=0-1023")
        .timeout(Duration::from_secs(5));
    if close_connection {
        req = req.header(reqwest::header::CONNECTION, "close");
    }
    let resp = req.send().await.map_err(|e| format!("probe err: {e}"))?;
    let code = resp.status().as_u16();
    if code == 200 || code == 206 {
        Ok(code)
    } else {
        Err(format!("HTTP {code}"))
    }
}

pub async fn extract_stream_innertube_excluding(
    state: &AppState,
    video_id: &str,
    quality: &str,
    excluded_clients: &[String],
) -> Result<CachedStream, String> {
    let visitor_data = fetch_innertube_visitor_data(state, video_id).await;
    let mut diagnostics: Vec<String> = Vec::new();

    for profile in INNERTUBE_CLIENT_PROFILES {
        if excluded_clients.iter().any(|c| c == profile.id) {
            continue;
        }

        let client = if profile.close_connection {
            build_http_client_for_stream(true, 15)
        } else {
            state.http_client.clone()
        };

        let mut client_ctx = json!({
            "clientName": profile.client_name,
            "clientVersion": profile.client_version,
            "deviceMake": profile.device_make,
            "deviceModel": profile.device_model,
            "userAgent": profile.user_agent,
            "osName": profile.os_name,
            "osVersion": profile.os_version,
            "hl": profile.hl,
        });
        if let Some(sdk) = profile.android_sdk_version {
            client_ctx["androidSdkVersion"] = json!(sdk);
        }
        if !visitor_data.is_empty() {
            client_ctx["visitorData"] = json!(visitor_data);
        }

        let mut req = client
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header(reqwest::header::USER_AGENT, profile.user_agent)
            .header("Origin", "https://www.youtube.com")
            .header("X-YouTube-Client-Name", profile.client_name_id)
            .header("X-YouTube-Client-Version", profile.client_version);
        if !visitor_data.is_empty() {
            req = req.header("X-Goog-Visitor-Id", &visitor_data);
        }
        if profile.close_connection {
            req = req.header(reqwest::header::CONNECTION, "close");
        }

        let resp = match req
            .json(&json!({
                "context": { "client": client_ctx },
                "videoId": video_id,
                "contentCheckOk": true,
                "racyCheckOk": true
            }))
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                diagnostics.push(format!("{}: req_err({e})", profile.id));
                continue;
            }
        };

        let status_code = resp.status().as_u16();
        if status_code >= 400 {
            diagnostics.push(format!("{}: api_http({status_code})", profile.id));
            continue;
        }

        let player_json: Value = match resp.json().await {
            Ok(j) => j,
            Err(e) => {
                diagnostics.push(format!("{}: json_err({e})", profile.id));
                continue;
            }
        };

        let playability = player_json
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("UNKNOWN");
        let loudness_db = player_json
            .pointer("/playerConfig/audioConfig/loudnessDb")
            .and_then(|v| v.as_f64());

        let candidates = select_ranked_candidates(&player_json, quality);
        if candidates.is_empty() {
            diagnostics.push(format!("{}: no_stream({playability})", profile.id));
            continue;
        }

        let mut last_probe_err = String::new();
        for candidate in candidates.into_iter().take(2) {
            let direct_url = candidate
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if direct_url.is_empty() {
                continue;
            }
            let itag = candidate.get("itag").and_then(|v| v.as_u64()).unwrap_or(0);
            match probe_stream_url(&client, &direct_url, profile.user_agent, profile.close_connection).await {
                Ok(code) => {
                    let (base_mime, acodec, abr, sample_rate, bit_depth, quality_label) =
                        parse_stream_codec_fields(candidate, quality);
                    eprintln!(
                        "[InnerTube] video={video_id} selected={} itag={itag} probe=HTTP{code} codec={acodec} abr={abr}",
                        profile.id
                    );
                    return Ok(CachedStream {
                        direct_url,
                        mime_type: base_mime,
                        acodec,
                        abr,
                        sample_rate,
                        bit_depth,
                        quality_label,
                        engine_used: format!("rust-innertube ({})", profile.id),
                        fetched_at: Instant::now(),
                        request_user_agent: Some(profile.user_agent.to_string()),
                        close_connection: profile.close_connection,
                        client_name: profile.id.to_string(),
                        loudness_db,
                    });
                }
                Err(e) => {
                    last_probe_err = format!("itag={itag} {e}");
                }
            }
        }
        diagnostics.push(format!("{}: probe_fail({last_probe_err})", profile.id));
    }

    let summary = if diagnostics.is_empty() {
        "所有 InnerTube 客戶端皆已被排除".to_string()
    } else {
        diagnostics.join("; ")
    };
    eprintln!("[InnerTube] video={video_id} ALL FAILED: {summary}");
    Err(format!("InnerTube 無法取得可播放串流（{summary}）"))
}

pub async fn extract_stream_innertube(
    state: &AppState,
    video_id: &str,
    quality: &str,
) -> Result<CachedStream, String> {
    extract_stream_innertube_excluding(state, video_id, quality, &[]).await
}

async fn extract_stream_ytdlp(
    state: &AppState,
    video_id: &str,
    quality: &str,
) -> Result<CachedStream, String> {
    let (runner, _) = detect_or_setup_ytdlp(state, true).await?;
    let watch_url = format!("https://www.youtube.com/watch?v={video_id}");

    let format_selector = match quality {
        "lossless" => {
            "bestaudio[acodec=flac]/bestaudio[ext=flac]/bestaudio[ext=wav]/bestaudio[ext=alac]/bestaudio[acodec=opus]/bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio"
        }
        "standard" => "bestaudio[abr<=135]/bestaudio[ext=m4a]/bestaudio",
        _ => "bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio",
    };

    let mut args = vec![
        "--no-playlist",
        "--no-warnings",
        "--no-check-certificates",
        "-f",
        format_selector,
    ];
    if quality == "lossless" {
        args.push("-S");
        args.push("hasaud,abr,asr,acodec:flac:opus:aac");
    }
    args.push("--print");
    args.push("%(acodec)s|%(abr,tbr)s|%(asr)s|%(ext)s|%(loudness_db)s|%(url)s");
    if has_node_runtime().await {
        args.push("--js-runtimes");
        args.push("node");
    }
    args.push(&watch_url);

    let mut cmd = build_ytdlp_command(&runner, &args);
    let output = tokio::time::timeout(Duration::from_secs(25), cmd.output())
        .await
        .map_err(|_| "yt-dlp 解析串流逾時".to_string())?
        .map_err(|e| format!("執行 yt-dlp 失敗: {e}"))?;

    if !output.status.success() {
        let err_msg = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!("yt-dlp 解析音訊失敗: {err_msg}"));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout
        .lines()
        .find(|l| !l.trim().is_empty())
        .ok_or_else(|| "yt-dlp 未回傳有效的串流網址".to_string())?
        .trim();

    let parts: Vec<&str> = line.splitn(6, '|').collect();
    let (acodec, abr, sample_rate, ext, loudness_db, direct_url) =
        if parts.len() == 6 && parts[5].starts_with("http") {
            let abr_raw = parts[1].trim();
            let abr_fmt = if abr_raw == "NA" || abr_raw.is_empty() {
                "148 kbps".to_string()
            } else if let Ok(num) = abr_raw.parse::<f64>() {
                format!("{} kbps", num.round() as u64)
            } else {
                abr_raw.to_string()
            };
            let loud_opt = parts[4].trim().parse::<f64>().ok().filter(|v| v.is_finite());
            (
                parts[0].trim().to_string(),
                abr_fmt,
                format_sample_rate(parts[2]),
                parts[3].trim().to_string(),
                loud_opt,
                parts[5].trim().to_string(),
            )
        } else if line.starts_with("http") {
            (
                "opus".to_string(),
                "148 kbps".to_string(),
                "48 kHz".to_string(),
                "webm".to_string(),
                None,
                line.to_string(),
            )
        } else {
            return Err(format!("無法解析 yt-dlp 輸出格式: {line}"));
        };

    let mime_type = infer_mime_type(&ext, &acodec);
    let (bit_depth, quality_label) = build_quality_metadata(quality, &acodec, &sample_rate);

    Ok(CachedStream {
        direct_url,
        mime_type,
        acodec,
        abr,
        sample_rate,
        bit_depth,
        quality_label,
        engine_used: "yt-dlp".to_string(),
        fetched_at: Instant::now(),
        request_user_agent: None,
        close_connection: false,
        client_name: "yt-dlp".to_string(),
        loudness_db,
    })
}

pub async fn extract_stream_network_excluding(
    state: &AppState,
    video_id: &str,
    quality: &str,
    excluded_clients: &[String],
    force_refresh: bool,
) -> Result<CachedStream, String> {
    let norm_quality = match quality {
        "standard" | "high" | "lossless" => quality,
        _ => "lossless",
    };
    let cache_key = format!("{video_id}:{norm_quality}");

    if force_refresh {
        invalidate_stream_cache(state, video_id).await;
    } else {
        let cache = state.stream_cache.read().await;
        if let Some(entry) = cache.get(&cache_key) {
            if entry.fetched_at.elapsed() < Duration::from_secs(STREAM_TTL_SECS)
                && !entry.direct_url.starts_with("file://")
                && !excluded_clients.iter().any(|c| c == &entry.client_name)
            {
                return Ok(entry.clone());
            }
        }
    }

    let lock = state.lock_for_video(&cache_key).await;
    let _guard = lock.lock().await;

    if !force_refresh {
        let cache = state.stream_cache.read().await;
        if let Some(entry) = cache.get(&cache_key) {
            if entry.fetched_at.elapsed() < Duration::from_secs(STREAM_TTL_SECS)
                && !entry.direct_url.starts_with("file://")
                && !excluded_clients.iter().any(|c| c == &entry.client_name)
            {
                return Ok(entry.clone());
            }
        }
    }

    let skip_ytdlp = excluded_clients.iter().any(|c| c == "yt-dlp");
    let extracted = if skip_ytdlp {
        extract_stream_innertube_excluding(state, video_id, norm_quality, excluded_clients).await?
    } else {
        match extract_stream_ytdlp(state, video_id, norm_quality).await {
            Ok(res) => res,
            Err(_ytdlp_err) => {
                extract_stream_innertube_excluding(state, video_id, norm_quality, excluded_clients)
                    .await?
            }
        }
    };

    state
        .stream_cache
        .write()
        .await
        .insert(cache_key, extracted.clone());

    Ok(extracted)
}

pub async fn extract_stream_network(
    state: &AppState,
    video_id: &str,
    quality: &str,
) -> Result<CachedStream, String> {
    extract_stream_network_excluding(state, video_id, quality, &[], false).await
}

pub async fn get_or_extract_stream(
    state: &AppState,
    video_id: &str,
    quality: &str,
) -> Result<CachedStream, String> {
    if let Some((path, entry)) = crate::cache::get_cached_audio(state, video_id).await {
        return Ok(crate::cache::cached_entry_to_stream(&entry, &path));
    }

    extract_stream_network(state, video_id, quality).await
}

pub async fn build_stream_info(
    state: &AppState,
    video_id: &str,
    quality: Option<&str>,
    force_refresh: bool,
) -> Result<StreamInfo, String> {
    let q = match quality.unwrap_or("lossless") {
        "standard" => "standard",
        "high" => "high",
        _ => "lossless",
    };

    // Wait up to 3s for local Range proxy startup so Android never falls back to CORS-blocked direct URLs
    let mut port = *state.proxy_port.read().await;
    if port == 0 {
        for _ in 0..30 {
            tokio::time::sleep(Duration::from_millis(100)).await;
            port = *state.proxy_port.read().await;
            if port > 0 {
                break;
            }
        }
    }

    let cached = if force_refresh {
        extract_stream_network_excluding(state, video_id, q, &[], true).await?
    } else {
        get_or_extract_stream(state, video_id, q).await?
    };

    let proxy_url = if port > 0 {
        if force_refresh {
            format!("http://127.0.0.1:{port}/stream/{video_id}?quality={q}&r={}", Instant::now().elapsed().as_nanos())
        } else {
            format!("http://127.0.0.1:{port}/stream/{video_id}?quality={q}")
        }
    } else {
        eprintln!("[InnerTube] Warning: proxy_port still 0 for video={video_id}, falling back to direct_url");
        cached.direct_url.clone()
    };

    Ok(StreamInfo {
        video_id: video_id.to_string(),
        proxy_url,
        direct_url: cached.direct_url,
        mime_type: cached.mime_type,
        acodec: cached.acodec,
        abr: cached.abr,
        sample_rate: cached.sample_rate,
        bit_depth: cached.bit_depth,
        quality_label: cached.quality_label,
        engine_used: cached.engine_used,
        loudness_db: cached.loudness_db,
    })
}

pub async fn extract_cc_lyrics(
    state: &AppState,
    video_id: &str,
) -> Result<(Vec<LyricLine>, String), String> {
    let (runner, _) = detect_or_setup_ytdlp(state, false).await?;
    let watch_url = format!("https://www.youtube.com/watch?v={video_id}");

    let mut cmd = build_ytdlp_command(
        &runner,
        &[
            "--dump-json",
            "--no-playlist",
            "--skip-download",
            "--no-warnings",
            &watch_url,
        ],
    );

    let output = tokio::time::timeout(Duration::from_secs(20), cmd.output())
        .await
        .map_err(|_| "yt-dlp 讀取字幕逾時".to_string())?
        .map_err(|e| format!("yt-dlp 執行失敗: {e}"))?;

    if !output.status.success() {
        return Err("無法從 yt-dlp 取得影片字幕資訊".to_string());
    }

    let json: Value =
        serde_json::from_slice(&output.stdout).map_err(|e| format!("解析字幕 JSON 失敗: {e}"))?;

    let preferred_langs = [
        "zh-Hant", "zh-TW", "zh-HK", "zh-Hans", "zh-CN", "zh", "en", "ja", "ko",
    ];

    let pick_json3_url = |map_val: Option<&Value>| -> Option<String> {
        let obj = map_val?.as_object()?;
        for lang in preferred_langs {
            if let Some(arr) = obj.get(lang).and_then(|v| v.as_array()) {
                for fmt in arr {
                    if fmt.get("ext").and_then(|e| e.as_str()) == Some("json3") {
                        if let Some(u) = fmt.get("url").and_then(|u| u.as_str()) {
                            return Some(u.to_string());
                        }
                    }
                }
            }
        }
        for (_lang, val) in obj {
            if let Some(arr) = val.as_array() {
                for fmt in arr {
                    if fmt.get("ext").and_then(|e| e.as_str()) == Some("json3") {
                        if let Some(u) = fmt.get("url").and_then(|u| u.as_str()) {
                            return Some(u.to_string());
                        }
                    }
                }
            }
        }
        None
    };

    let sub_url = pick_json3_url(json.get("subtitles"))
        .or_else(|| pick_json3_url(json.get("automatic_captions")))
        .ok_or_else(|| "此曲目未提供雲端字幕".to_string())?;

    let sub_resp = state
        .http_client
        .get(&sub_url)
        .send()
        .await
        .map_err(|e| format!("下載字幕失敗: {e}"))?;
    let sub_json: Value = sub_resp
        .json()
        .await
        .map_err(|e| format!("解析 json3 字幕失敗: {e}"))?;

    let mut lines = Vec::new();
    if let Some(events) = sub_json.get("events").and_then(|v| v.as_array()) {
        for ev in events {
            let t_ms = ev.get("tStartMs").and_then(|v| v.as_u64()).unwrap_or(0);
            let mut text = String::new();
            if let Some(segs) = ev.get("segs").and_then(|v| v.as_array()) {
                for seg in segs {
                    if let Some(u) = seg.get("utf8").and_then(|v| v.as_str()) {
                        text.push_str(u);
                    }
                }
            }
            let cleaned = text.replace('\n', " ").trim().to_string();
            if !cleaned.is_empty() && cleaned != "\n" {
                lines.push(LyricLine {
                    time_ms: t_ms,
                    text: cleaned,
                });
            }
        }
    }

    if lines.is_empty() {
        return Err("字幕內容為空".to_string());
    }

    let plain_text = lines
        .iter()
        .map(|l| l.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    Ok((lines, plain_text))
}
