use crate::models::AppState;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

// ============================================================================
// Pure-Rust RFC 1321 MD5 (zero extra crates) for Last.fm API 2.0 signatures
// ============================================================================

const MD5_SHIFTS: [u32; 64] = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K: [u32; 64] = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee,
    0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be,
    0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa,
    0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
    0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c,
    0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05,
    0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039,
    0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
    0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

pub fn md5_hex(data: &[u8]) -> String {
    let mut a0: u32 = 0x67452301;
    let mut b0: u32 = 0xefcdab89;
    let mut c0: u32 = 0x98badcfe;
    let mut d0: u32 = 0x10325476;

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = data.to_vec();
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0x00);
    }
    padded.extend_from_slice(&bit_len.to_le_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut m = [0u32; 16];
        for (i, word) in m.iter_mut().enumerate() {
            let off = i * 4;
            *word = u32::from_le_bytes([
                chunk[off],
                chunk[off + 1],
                chunk[off + 2],
                chunk[off + 3],
            ]);
        }

        let (mut a, mut b, mut c, mut d) = (a0, b0, c0, d0);
        for i in 0..64 {
            let (f, g) = match i {
                0..=15 => ((b & c) | ((!b) & d), i),
                16..=31 => ((d & b) | ((!d) & c), (5 * i + 1) % 16),
                32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | (!d)), (7 * i) % 16),
            };
            let temp = d;
            d = c;
            c = b;
            let sum = a
                .wrapping_add(f)
                .wrapping_add(MD5_K[i])
                .wrapping_add(m[g]);
            b = b.wrapping_add(sum.rotate_left(MD5_SHIFTS[i]));
            a = temp;
        }
        a0 = a0.wrapping_add(a);
        b0 = b0.wrapping_add(b);
        c0 = c0.wrapping_add(c);
        d0 = d0.wrapping_add(d);
    }

    let mut digest = [0u8; 16];
    digest[0..4].copy_from_slice(&a0.to_le_bytes());
    digest[4..8].copy_from_slice(&b0.to_le_bytes());
    digest[8..12].copy_from_slice(&c0.to_le_bytes());
    digest[12..16].copy_from_slice(&d0.to_le_bytes());

    let mut out = String::with_capacity(32);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

pub fn build_lastfm_signature(params: &[(&str, &str)], api_secret: &str) -> String {
    let mut pairs: Vec<(&str, &str)> = params
        .iter()
        .copied()
        .filter(|(k, _)| *k != "format" && *k != "callback")
        .collect();
    pairs.sort_by(|a, b| a.0.cmp(b.0));

    let mut buf = String::new();
    for (k, v) in pairs {
        buf.push_str(k);
        buf.push_str(v);
    }
    buf.push_str(api_secret);
    md5_hex(buf.as_bytes())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastFmAuthResult {
    pub session_key: String,
    pub username: String,
}

const LASTFM_ENDPOINT: &str = "https://ws.audioscrobbler.com/2.0/";

#[tauri::command]
pub async fn lastfm_authenticate(
    state: State<'_, AppState>,
    api_key: String,
    api_secret: String,
    username: String,
    password: String,
) -> Result<LastFmAuthResult, String> {
    let api_key = api_key.trim();
    let api_secret = api_secret.trim();
    let username = username.trim();
    if api_key.is_empty() || api_secret.is_empty() || username.is_empty() || password.is_empty() {
        return Err("請完整填寫 Last.fm API Key、API Secret、帳號與密碼".to_string());
    }

    let sig = build_lastfm_signature(
        &[
            ("api_key", api_key),
            ("method", "auth.getMobileSession"),
            ("password", password.as_str()),
            ("username", username),
        ],
        api_secret,
    );

    let form = [
        ("method", "auth.getMobileSession"),
        ("username", username),
        ("password", password.as_str()),
        ("api_key", api_key),
        ("api_sig", sig.as_str()),
        ("format", "json"),
    ];

    let resp = state
        .http_client
        .post(LASTFM_ENDPOINT)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("連線 Last.fm 失敗: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("解析 Last.fm 回應失敗: {e}"))?;

    if let Some(msg) = json.get("message").and_then(|v| v.as_str()) {
        return Err(format!("Last.fm 驗證失敗：{msg}"));
    }

    let session_key = json
        .pointer("/session/key")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let name = json
        .pointer("/session/name")
        .and_then(|v| v.as_str())
        .unwrap_or(username)
        .to_string();
    if session_key.is_empty() {
        return Err("Last.fm 未回傳有效的 session key".to_string());
    }

    Ok(LastFmAuthResult {
        session_key,
        username: name,
    })
}

#[tauri::command]
pub async fn lastfm_now_playing(
    state: State<'_, AppState>,
    api_key: String,
    api_secret: String,
    session_key: String,
    artist: String,
    track: String,
    album: Option<String>,
    duration: Option<u64>,
) -> Result<(), String> {
    let api_key = api_key.trim();
    let api_secret = api_secret.trim();
    let session_key = session_key.trim();
    if api_key.is_empty() || api_secret.is_empty() || session_key.is_empty() {
        return Ok(());
    }
    let artist = artist.trim();
    let track = track.trim();
    if artist.is_empty() || track.is_empty() {
        return Ok(());
    }

    let album_str = album.unwrap_or_default();
    let album_trimmed = album_str.trim();
    let dur_str = duration.filter(|d| *d > 0).map(|d| d.to_string());

    let mut params: Vec<(&str, &str)> = vec![
        ("api_key", api_key),
        ("artist", artist),
        ("method", "track.updateNowPlaying"),
        ("sk", session_key),
        ("track", track),
    ];
    if !album_trimmed.is_empty() {
        params.push(("album", album_trimmed));
    }
    if let Some(ref d) = dur_str {
        params.push(("duration", d.as_str()));
    }
    let sig = build_lastfm_signature(&params, api_secret);
    params.push(("api_sig", sig.as_str()));
    params.push(("format", "json"));

    let resp = state
        .http_client
        .post(LASTFM_ENDPOINT)
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Last.fm Now Playing 失敗: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Last.fm Now Playing HTTP {}", resp.status()));
    }
    Ok(())
}

#[tauri::command]
pub async fn lastfm_scrobble(
    state: State<'_, AppState>,
    api_key: String,
    api_secret: String,
    session_key: String,
    artist: String,
    track: String,
    album: Option<String>,
    timestamp: u64,
) -> Result<(), String> {
    let api_key = api_key.trim();
    let api_secret = api_secret.trim();
    let session_key = session_key.trim();
    if api_key.is_empty() || api_secret.is_empty() || session_key.is_empty() {
        return Ok(());
    }
    let artist = artist.trim();
    let track = track.trim();
    if artist.is_empty() || track.is_empty() {
        return Ok(());
    }

    let album_str = album.unwrap_or_default();
    let album_trimmed = album_str.trim();
    let ts_str = timestamp.to_string();

    let mut params: Vec<(&str, &str)> = vec![
        ("api_key", api_key),
        ("artist[0]", artist),
        ("method", "track.scrobble"),
        ("sk", session_key),
        ("timestamp[0]", ts_str.as_str()),
        ("track[0]", track),
    ];
    if !album_trimmed.is_empty() {
        params.push(("album[0]", album_trimmed));
    }
    let sig = build_lastfm_signature(&params, api_secret);
    params.push(("api_sig", sig.as_str()));
    params.push(("format", "json"));

    let resp = state
        .http_client
        .post(LASTFM_ENDPOINT)
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Last.fm Scrobble 失敗: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Last.fm Scrobble HTTP {}", resp.status()));
    }
    Ok(())
}

// ============================================================================
// Discord Rich Presence (Local IPC socket/pipe, desktop only, zero extra crates)
// ============================================================================

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod discord_ipc {
    use serde_json::{json, Value};
    use std::io::{Read, Write};

    fn write_frame<W: Write>(w: &mut W, opcode: u32, payload: &Value) -> std::io::Result<()> {
        let bytes = serde_json::to_vec(payload)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        let mut header = [0u8; 8];
        header[0..4].copy_from_slice(&opcode.to_le_bytes());
        header[4..8].copy_from_slice(&(bytes.len() as u32).to_le_bytes());
        w.write_all(&header)?;
        w.write_all(&bytes)?;
        w.flush()
    }

    fn read_frame<R: Read>(r: &mut R) -> std::io::Result<(u32, Vec<u8>)> {
        let mut header = [0u8; 8];
        r.read_exact(&mut header)?;
        let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
        let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
        if len > 1024 * 1024 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "Discord IPC frame too large",
            ));
        }
        let mut body = vec![0u8; len];
        r.read_exact(&mut body)?;
        Ok((opcode, body))
    }

    #[cfg(unix)]
    fn connect_and_send(client_id: &str, activity: Option<Value>) -> bool {
        use std::os::unix::net::UnixStream;
        use std::path::PathBuf;
        use std::time::Duration;

        let mut dirs: Vec<PathBuf> = Vec::new();
        for key in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
            if let Some(v) = std::env::var_os(key) {
                let base = PathBuf::from(&v);
                dirs.push(base.clone());
                dirs.push(base.join("app").join("com.discordapp.Discord"));
                dirs.push(base.join("snap.discord"));
            }
        }
        dirs.push(PathBuf::from("/tmp"));

        for dir in dirs {
            for i in 0..10 {
                let sock = dir.join(format!("discord-ipc-{i}"));
                if let Ok(mut stream) = UnixStream::connect(&sock) {
                    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
                    let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
                    let handshake = json!({ "v": 1, "client_id": client_id });
                    if write_frame(&mut stream, 0, &handshake).is_err() {
                        continue;
                    }
                    if read_frame(&mut stream).is_err() {
                        continue;
                    }
                    let nonce = format!(
                        "aether-{}",
                        std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .map(|d| d.as_millis())
                            .unwrap_or(0)
                    );
                    let cmd = json!({
                        "cmd": "SET_ACTIVITY",
                        "args": {
                            "pid": std::process::id(),
                            "activity": activity
                        },
                        "nonce": nonce
                    });
                    if write_frame(&mut stream, 1, &cmd).is_ok() {
                        let _ = read_frame(&mut stream);
                        return true;
                    }
                }
            }
        }
        false
    }

    #[cfg(windows)]
    fn connect_and_send(client_id: &str, activity: Option<Value>) -> bool {
        use std::fs::OpenOptions;

        for i in 0..10 {
            let pipe_path = format!(r"\\?\pipe\discord-ipc-{i}");
            if let Ok(mut pipe) = OpenOptions::new().read(true).write(true).open(&pipe_path) {
                let handshake = json!({ "v": 1, "client_id": client_id });
                if write_frame(&mut pipe, 0, &handshake).is_err() {
                    continue;
                }
                if read_frame(&mut pipe).is_err() {
                    continue;
                }
                let nonce = format!(
                    "aether-{}",
                    std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.as_millis())
                        .unwrap_or(0)
                );
                let cmd = json!({
                    "cmd": "SET_ACTIVITY",
                    "args": {
                        "pid": std::process::id(),
                        "activity": activity
                    },
                    "nonce": nonce
                });
                if write_frame(&mut pipe, 1, &cmd).is_ok() {
                    let _ = read_frame(&mut pipe);
                    return true;
                }
            }
        }
        false
    }

    pub fn send_activity(
        client_id: &str,
        title: &str,
        artist: &str,
        album: &str,
        is_playing: bool,
        position_sec: f64,
        duration_sec: f64,
    ) -> bool {
        let now_sec = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);

        let mut act = serde_json::Map::new();
        act.insert("type".to_string(), json!(2)); // Listening
        act.insert("details".to_string(), json!(title.chars().take(128).collect::<String>()));
        let state_text = if is_playing {
            format!("by {}", artist.chars().take(120).collect::<String>())
        } else {
            format!("Paused · {}", artist.chars().take(110).collect::<String>())
        };
        act.insert("state".to_string(), json!(state_text));

        if is_playing && duration_sec > 1.0 {
            let start = (now_sec - position_sec.max(0.0) as i64).max(0);
            let end = start + duration_sec.max(1.0) as i64;
            act.insert(
                "timestamps".to_string(),
                json!({ "start": start, "end": end }),
            );
        }

        if !album.trim().is_empty() {
            act.insert(
                "assets".to_string(),
                json!({
                    "large_text": album.chars().take(128).collect::<String>()
                }),
            );
        }

        connect_and_send(client_id, Some(Value::Object(act)))
    }

    pub fn clear_activity(client_id: &str) -> bool {
        connect_and_send(client_id, None)
    }
}

#[tauri::command]
pub async fn discord_update_presence(
    client_id: String,
    title: String,
    artist: String,
    album: Option<String>,
    is_playing: bool,
    position_sec: f64,
    duration_sec: f64,
) -> Result<bool, String> {
    let cid = client_id.trim().to_string();
    if cid.is_empty() || title.trim().is_empty() {
        return Ok(false);
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let album_s = album.unwrap_or_default();
        let ok = tokio::task::spawn_blocking(move || {
            discord_ipc::send_activity(
                &cid,
                &title,
                &artist,
                &album_s,
                is_playing,
                position_sec,
                duration_sec,
            )
        })
        .await
        .unwrap_or(false);
        Ok(ok)
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (artist, album, is_playing, position_sec, duration_sec);
        Ok(false)
    }
}

#[tauri::command]
pub async fn discord_clear_presence(client_id: String) -> Result<bool, String> {
    let cid = client_id.trim().to_string();
    if cid.is_empty() {
        return Ok(false);
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let ok = tokio::task::spawn_blocking(move || discord_ipc::clear_activity(&cid))
            .await
            .unwrap_or(false);
        Ok(ok)
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    Ok(false)
}
