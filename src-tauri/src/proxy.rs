use crate::cache;
use crate::models::AppState;
use crate::ytdlp;
use futures_util::StreamExt;
use std::path::Path;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncSeekExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};

/// Upstream segment size for chunked Range fetching. googlevideo throttles /
/// stalls a single open-ended long connection after the initial burst, which
/// surfaced on Android as "a little sound, then silence". Fetching bounded
/// ~1 MiB segments sequentially keeps each upstream request short-lived.
const UPSTREAM_CHUNK_BYTES: u64 = 1024 * 1024;
const SEGMENT_MAX_ATTEMPTS: u32 = 3;

/// Parse a client `Range: bytes=start-end` / `bytes=start-` header.
/// Returns (start, Option<end>). Suffix ranges (`bytes=-N`) and malformed
/// headers return None so the caller can fall back to pass-through.
fn parse_client_range(header: Option<&str>) -> Option<(u64, Option<u64>)> {
    let spec = header?.trim().strip_prefix("bytes=")?;
    let (start_s, end_s) = spec.split_once('-')?;
    let start: u64 = start_s.trim().parse().ok()?;
    let end_s = end_s.trim();
    if end_s.is_empty() {
        Some((start, None))
    } else {
        let end: u64 = end_s.parse().ok()?;
        if end < start {
            return None;
        }
        Some((start, Some(end)))
    }
}

/// Parse `Content-Range: bytes start-end/total` -> (start, end, total).
fn parse_content_range(header: Option<&str>) -> Option<(u64, u64, u64)> {
    let spec = header?.trim().strip_prefix("bytes ")?;
    let (range_s, total_s) = spec.split_once('/')?;
    let (start_s, end_s) = range_s.split_once('-')?;
    Some((
        start_s.trim().parse().ok()?,
        end_s.trim().parse().ok()?,
        total_s.trim().parse().ok()?,
    ))
}

enum PumpOutcome {
    /// Wrote this many bytes (may be less than expected if upstream ended early).
    Wrote(u64),
    /// Client disconnected (seek / skip / stop): stop serving quietly.
    ClientGone,
    /// Upstream stream errored after writing this many bytes.
    UpstreamError(u64),
}

/// Stream a response body to the client socket, counting bytes written.
/// Never writes more than `expected` bytes.
async fn pump_body(resp: reqwest::Response, socket: &mut TcpStream, expected: u64) -> PumpOutcome {
    let mut written: u64 = 0;
    let mut stream = resp.bytes_stream();
    while written < expected {
        match stream.next().await {
            Some(Ok(bytes)) => {
                let remaining = expected - written;
                let slice = if (bytes.len() as u64) > remaining {
                    &bytes[..remaining as usize]
                } else {
                    &bytes[..]
                };
                if socket.write_all(slice).await.is_err() {
                    return PumpOutcome::ClientGone;
                }
                written += slice.len() as u64;
            }
            Some(Err(_)) => return PumpOutcome::UpstreamError(written),
            None => break,
        }
    }
    PumpOutcome::Wrote(written)
}

pub async fn start_proxy_server(state: AppState) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind local audio proxy: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to get proxy local_addr: {e}"))?
        .port();

    *state.proxy_port.write().await = port;

    let stream_client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(45))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    tokio::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((socket, _addr)) => {
                    let st = state.clone();
                    let cl = stream_client.clone();
                    tokio::spawn(async move {
                        let _ = handle_connection(socket, st, cl).await;
                    });
                }
                Err(_) => {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
            }
        }
    });

    Ok(port)
}

async fn write_simple_response(
    socket: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
) -> std::io::Result<()> {
    let headers = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
         Access-Control-Allow-Headers: Range, Content-Type\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    socket.write_all(headers.as_bytes()).await?;
    if !body.is_empty() {
        socket.write_all(body).await?;
    }
    socket.flush().await
}

async fn handle_connection(
    socket: TcpStream,
    state: AppState,
    client: reqwest::Client,
) -> Result<(), String> {
    let mut reader = BufReader::new(socket);
    let mut request_line = String::new();
    let n = reader
        .read_line(&mut request_line)
        .await
        .map_err(|e| e.to_string())?;
    if n == 0 {
        return Ok(());
    }

    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(());
    }
    let method = parts[0].to_uppercase();
    let target = parts[1].to_string();

    let mut range_header: Option<String> = None;
    loop {
        let mut line = String::new();
        let read_bytes = reader.read_line(&mut line).await.map_err(|e| e.to_string())?;
        if read_bytes == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("range") {
                let val = v.trim().to_string();
                if !val.is_empty() {
                    range_header = Some(val);
                }
            }
        }
    }

    let mut socket = reader.into_inner();

    if method == "OPTIONS" {
        let headers = "HTTP/1.1 204 No Content\r\n\
                       Access-Control-Allow-Origin: *\r\n\
                       Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
                       Access-Control-Allow-Headers: Range, Content-Type\r\n\
                       Access-Control-Max-Age: 86400\r\n\
                       Connection: close\r\n\r\n";
        let _ = socket.write_all(headers.as_bytes()).await;
        let _ = socket.flush().await;
        return Ok(());
    }

    let (path, query_str) = match target.split_once('?') {
        Some((p, q)) => (p, q),
        None => (target.as_str(), ""),
    };
    if path == "/health" {
        let _ = write_simple_response(&mut socket, "200 OK", "text/plain; charset=utf-8", b"ok").await;
        return Ok(());
    }

    if path == "/focus" {
        if let Some(tx) = state.focus_tx.read().await.as_ref() {
            let _ = tx.send(());
        }
        let _ = write_simple_response(&mut socket, "200 OK", "text/plain; charset=utf-8", b"focused").await;
        return Ok(());
    }

    if path == "/local" {
        if method != "GET" && method != "HEAD" {
            let _ = write_simple_response(
                &mut socket,
                "405 Method Not Allowed",
                "text/plain",
                b"Method Not Allowed",
            )
            .await;
            return Ok(());
        }
        let raw_path = query_str
            .split('&')
            .find_map(|pair| pair.strip_prefix("path="))
            .unwrap_or("");
        let decoded = urlencoding::decode(raw_path).unwrap_or_default().to_string();
        let local_path = Path::new(&decoded);
        let ext = local_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if decoded.is_empty()
            || !matches!(
                ext.as_str(),
                "flac" | "wav" | "mp3" | "ogg" | "m4a" | "alac" | "aiff" | "opus" | "aac" | "webm"
            )
            || !local_path.is_file()
        {
            let _ = write_simple_response(&mut socket, "404 Not Found", "text/plain", b"Local audio not found").await;
            return Ok(());
        }
        let mime_type = cache::mime_from_extension(&ext);
        let _ = serve_cached_file(
            &mut socket,
            &method,
            local_path,
            mime_type,
            range_header.as_deref(),
        )
        .await;
        return Ok(());
    }

    let Some(raw_id) = path.strip_prefix("/stream/") else {
        let _ = write_simple_response(&mut socket, "404 Not Found", "text/plain", b"Not Found").await;
        return Ok(());
    };

    let video_id = raw_id.trim().trim_matches('/');
    if video_id.is_empty() || video_id.contains('/') {
        let _ = write_simple_response(&mut socket, "400 Bad Request", "text/plain", b"Invalid video id").await;
        return Ok(());
    }

    let quality = query_str
        .split('&')
        .find_map(|pair| pair.strip_prefix("quality="))
        .unwrap_or("lossless");

    if method != "GET" && method != "HEAD" {
        let _ = write_simple_response(
            &mut socket,
            "405 Method Not Allowed",
            "text/plain",
            b"Method Not Allowed",
        )
        .await;
        return Ok(());
    }

    if let Some((cached_path, entry)) = cache::get_cached_audio(&state, video_id).await {
        let _ = serve_cached_file(
            &mut socket,
            &method,
            &cached_path,
            &entry.mime_type,
            range_header.as_deref(),
        )
        .await;
        return Ok(());
    }

    let mut cached = match ytdlp::extract_stream_network(&state, video_id, quality).await {
        Ok(c) => c,
        Err(err) => {
            eprintln!("[AudioProxy] extract failed video={video_id}: {err}");
            let _ = write_simple_response(
                &mut socket,
                "502 Bad Gateway",
                "text/plain; charset=utf-8",
                err.as_bytes(),
            )
            .await;
            return Ok(());
        }
    };

    // Chunked Range fetching: never forward the client's open-ended range
    // as one long upstream connection. Suffix/malformed ranges keep the old
    // pass-through behaviour.
    let parsed_range = parse_client_range(range_header.as_deref());
    let chunked = parsed_range.is_some() || range_header.is_none();
    let (req_start, req_end) = parsed_range.unwrap_or((0, None));
    let first_chunk_end = req_start
        .saturating_add(UPSTREAM_CHUNK_BYTES - 1)
        .min(req_end.unwrap_or(u64::MAX));
    let first_range = if chunked {
        if method == "HEAD" {
            format!("bytes={req_start}-{req_start}")
        } else {
            format!("bytes={req_start}-{first_chunk_end}")
        }
    } else {
        range_header.clone().unwrap_or_default()
    };

    let mut excluded_clients: Vec<String> = Vec::new();
    let mut upstream_resp = send_upstream(
        &client,
        &method,
        &cached.direct_url,
        Some(first_range.as_str()),
        cached.request_user_agent.as_deref(),
        cached.close_connection,
    )
    .await;

    for attempt in 0..2 {
        let should_retry = match &upstream_resp {
            Ok(resp) => matches!(resp.status().as_u16(), 403 | 410),
            Err(_) => true,
        };
        if !should_retry {
            break;
        }
        let reason = match &upstream_resp {
            Ok(resp) => format!("HTTP {}", resp.status().as_u16()),
            Err(e) => e.clone(),
        };
        eprintln!(
            "[AudioProxy] video={video_id} client={} failed ({reason}), fallback retry #{}",
            cached.client_name,
            attempt + 1
        );
        if !cached.client_name.is_empty() && !excluded_clients.contains(&cached.client_name) {
            excluded_clients.push(cached.client_name.clone());
        }
        match ytdlp::extract_stream_network_excluding(
            &state,
            video_id,
            quality,
            &excluded_clients,
            true,
        )
        .await
        {
            Ok(fresh) => {
                cached = fresh;
                upstream_resp = send_upstream(
                    &client,
                    &method,
                    &cached.direct_url,
                    Some(first_range.as_str()),
                    cached.request_user_agent.as_deref(),
                    cached.close_connection,
                )
                .await;
            }
            Err(err) => {
                eprintln!("[AudioProxy] video={video_id} fallback extract failed: {err}");
                break;
            }
        }
    }

    let resp = match upstream_resp {
        Ok(r) => r,
        Err(err) => {
            eprintln!("[AudioProxy] upstream error video={video_id}: {err}");
            let _ = write_simple_response(
                &mut socket,
                "502 Bad Gateway",
                "text/plain; charset=utf-8",
                err.as_bytes(),
            )
            .await;
            return Ok(());
        }
    };

    let status = resp.status();
    let status_line = match status.as_u16() {
        206 => "206 Partial Content",
        200 => "200 OK",
        416 => "416 Range Not Satisfiable",
        code => {
            let msg = format!("Upstream HTTP {code} (client={})", cached.client_name);
            eprintln!("[AudioProxy] video={video_id} {msg}");
            let _ = write_simple_response(&mut socket, "502 Bad Gateway", "text/plain", msg.as_bytes()).await;
            return Ok(());
        }
    };

    let resp_headers = resp.headers();
    let content_type = resp_headers
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or(&cached.mime_type)
        .to_string();
    let upstream_content_range = resp_headers
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let upstream_content_length: Option<u64> = resp_headers
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse().ok());

    // Pass-through fallback (suffix/malformed range, or upstream ignored our
    // Range and returned 200 for a from-zero request): stream as before.
    let total_len: Option<u64> =
        parse_content_range(upstream_content_range.as_deref()).map(|(_, _, total)| total);
    if !chunked || (status.as_u16() == 200 && req_start == 0) || status.as_u16() == 416 {
        let mut header_buf = format!(
            "HTTP/1.1 {status_line}\r\n\
             Content-Type: {content_type}\r\n\
             Accept-Ranges: bytes\r\n\
             Access-Control-Allow-Origin: *\r\n\
             Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
             Access-Control-Allow-Headers: Range, Content-Type\r\n\
             Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n\
             Cache-Control: no-cache\r\n"
        );
        if let Some(len) = upstream_content_length {
            header_buf.push_str(&format!("Content-Length: {len}\r\n"));
        }
        if let Some(cr) = &upstream_content_range {
            header_buf.push_str(&format!("Content-Range: {cr}\r\n"));
        }
        header_buf.push_str("Connection: close\r\n\r\n");
        if socket.write_all(header_buf.as_bytes()).await.is_err() {
            return Ok(());
        }
        if method == "HEAD" {
            let _ = socket.flush().await;
            return Ok(());
        }
        let expected = upstream_content_length.unwrap_or(u64::MAX);
        let _ = pump_body(resp, &mut socket, expected).await;
        let _ = socket.flush().await;
        return Ok(());
    }

    if status.as_u16() == 200 && req_start > 0 {
        // Upstream ignored Range for a seek request: cannot honour offsets.
        let msg = "Upstream ignored Range request".to_string();
        eprintln!("[AudioProxy] video={video_id} {msg}");
        let _ = write_simple_response(&mut socket, "502 Bad Gateway", "text/plain", msg.as_bytes()).await;
        return Ok(());
    }

    let Some(total_len) = total_len else {
        let msg = "Upstream 206 without Content-Range total".to_string();
        eprintln!("[AudioProxy] video={video_id} {msg}");
        let _ = write_simple_response(&mut socket, "502 Bad Gateway", "text/plain", msg.as_bytes()).await;
        return Ok(());
    };

    if req_start >= total_len {
        let headers = format!(
            "HTTP/1.1 416 Range Not Satisfiable\r\n\
             Content-Range: bytes */{total_len}\r\n\
             Access-Control-Allow-Origin: *\r\n\
             Connection: close\r\n\r\n"
        );
        let _ = socket.write_all(headers.as_bytes()).await;
        let _ = socket.flush().await;
        return Ok(());
    }

    let client_end = req_end
        .unwrap_or(total_len - 1)
        .min(total_len - 1);
    let client_len = client_end - req_start + 1;
    let is_range_request = range_header.is_some();
    let mut header_buf = format!(
        "HTTP/1.1 {}\r\n\
         Content-Type: {content_type}\r\n\
         Accept-Ranges: bytes\r\n\
         Content-Length: {client_len}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
         Access-Control-Allow-Headers: Range, Content-Type\r\n\
         Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n\
         Cache-Control: no-cache\r\n",
        if is_range_request {
            "206 Partial Content"
        } else {
            "200 OK"
        }
    );
    if is_range_request {
        header_buf.push_str(&format!(
            "Content-Range: bytes {req_start}-{client_end}/{total_len}\r\n"
        ));
    }
    header_buf.push_str("Connection: close\r\n\r\n");
    if socket.write_all(header_buf.as_bytes()).await.is_err() {
        return Ok(());
    }
    if method == "HEAD" {
        let _ = socket.flush().await;
        return Ok(());
    }

    // Stream segment by segment. `pos` is the next byte offset owed to the
    // client; a short/failed segment resumes from `pos`, never restarts.
    let mut pos = req_start;
    let mut pending_resp: Option<reqwest::Response> = Some(resp);
    while pos <= client_end {
        let seg_end = pos
            .saturating_add(UPSTREAM_CHUNK_BYTES - 1)
            .min(client_end);
        let mut attempts: u32 = 0;
        let mut segment_rounds: u32 = 0;
        loop {
            attempts += 1;
            segment_rounds += 1;
            if segment_rounds > 12 {
                let _ = socket.flush().await;
                return Ok(());
            }
            let seg_resp = match pending_resp.take() {
                Some(r) => Ok(r),
                None => {
                    let range = format!("bytes={pos}-{seg_end}");
                    send_upstream(
                        &client,
                        "GET",
                        &cached.direct_url,
                        Some(range.as_str()),
                        cached.request_user_agent.as_deref(),
                        cached.close_connection,
                    )
                    .await
                }
            };
            let seg_resp = match seg_resp {
                Ok(r) if matches!(r.status().as_u16(), 403 | 410) => {
                    eprintln!(
                        "[AudioProxy] video={video_id} segment {pos}-{seg_end} HTTP {}, re-extracting",
                        r.status().as_u16()
                    );
                    if !cached.client_name.is_empty()
                        && !excluded_clients.contains(&cached.client_name)
                    {
                        excluded_clients.push(cached.client_name.clone());
                    }
                    match ytdlp::extract_stream_network_excluding(
                        &state,
                        video_id,
                        quality,
                        &excluded_clients,
                        true,
                    )
                    .await
                    {
                        Ok(fresh) => cached = fresh,
                        Err(err) => {
                            eprintln!("[AudioProxy] video={video_id} segment re-extract failed: {err}")
                        }
                    }
                    if attempts >= SEGMENT_MAX_ATTEMPTS {
                        let _ = socket.flush().await;
                        return Ok(());
                    }
                    continue;
                }
                Ok(r) if r.status().as_u16() == 206 || (r.status().as_u16() == 200 && pos == 0) => r,
                Ok(r) => {
                    eprintln!(
                        "[AudioProxy] video={video_id} segment {pos}-{seg_end} unexpected HTTP {}",
                        r.status().as_u16()
                    );
                    if attempts >= SEGMENT_MAX_ATTEMPTS {
                        let _ = socket.flush().await;
                        return Ok(());
                    }
                    continue;
                }
                Err(err) => {
                    eprintln!("[AudioProxy] video={video_id} segment {pos}-{seg_end} error: {err}");
                    if attempts >= SEGMENT_MAX_ATTEMPTS {
                        let _ = socket.flush().await;
                        return Ok(());
                    }
                    continue;
                }
            };

            let expected = seg_end - pos + 1;
            match pump_body(seg_resp, &mut socket, expected).await {
                PumpOutcome::ClientGone => return Ok(()),
                PumpOutcome::Wrote(n) | PumpOutcome::UpstreamError(n) => {
                    pos += n;
                    if n >= expected {
                        break; // segment complete
                    }
                    // Short read / stall: resume the remainder of this
                    // segment with a fresh bounded Range request.
                    eprintln!(
                        "[AudioProxy] video={video_id} segment short read {n}/{expected} at {pos}, resuming"
                    );
                    if n > 0 {
                        attempts = 0; // progress made: fresh retry budget
                    }
                    if attempts >= SEGMENT_MAX_ATTEMPTS {
                        let _ = socket.flush().await;
                        return Ok(());
                    }
                    // Recompute the remaining sub-segment on next iteration:
                    // shrink seg_end is unnecessary since pos advanced and
                    // the next request is bytes={pos}-{seg_end}.
                    continue;
                }
            }
        }
    }
    let _ = socket.flush().await;
    Ok(())
}

async fn send_upstream(
    client: &reqwest::Client,
    method: &str,
    url: &str,
    range: Option<&str>,
    user_agent: Option<&str>,
    close_connection: bool,
) -> Result<reqwest::Response, String> {
    let active_client = if close_connection {
        ytdlp::build_http_client_for_stream(true, 45)
    } else {
        client.clone()
    };
    let mut req = if method == "HEAD" {
        active_client.head(url)
    } else {
        active_client.get(url)
    };
    if let Some(ua) = user_agent {
        req = req.header(reqwest::header::USER_AGENT, ua);
    }
    if close_connection {
        req = req.header(reqwest::header::CONNECTION, "close");
    }
    if let Some(r) = range {
        req = req.header(reqwest::header::RANGE, r);
    }
    req.send()
        .await
        .map_err(|e| format!("Upstream audio stream error: {e}"))
}

async fn serve_cached_file(
    socket: &mut TcpStream,
    method: &str,
    path: &Path,
    mime_type: &str,
    range: Option<&str>,
) -> std::io::Result<()> {
    let mut file = match tokio::fs::File::open(path).await {
        Ok(f) => f,
        Err(_) => {
            return write_simple_response(socket, "404 Not Found", "text/plain", b"Cache miss").await;
        }
    };
    let total_len = file.metadata().await?.len();
    if total_len == 0 {
        return write_simple_response(socket, "404 Not Found", "text/plain", b"Empty cache").await;
    }

    let (status_line, start, end) = if let Some(r_hdr) = range {
        if let Some(spec) = r_hdr.strip_prefix("bytes=") {
            let parts: Vec<&str> = spec.split('-').collect();
            let s = parts
                .first()
                .and_then(|v| v.trim().parse::<u64>().ok())
                .unwrap_or(0);
            let e = parts
                .get(1)
                .and_then(|v| v.trim().parse::<u64>().ok())
                .unwrap_or(total_len.saturating_sub(1))
                .min(total_len.saturating_sub(1));
            if s <= e && s < total_len {
                ("206 Partial Content", s, e)
            } else {
                ("416 Range Not Satisfiable", 0, 0)
            }
        } else {
            ("200 OK", 0, total_len.saturating_sub(1))
        }
    } else {
        ("200 OK", 0, total_len.saturating_sub(1))
    };

    if status_line.starts_with("416") {
        let headers = format!(
            "HTTP/1.1 416 Range Not Satisfiable\r\n\
             Content-Range: bytes */{total_len}\r\n\
             Access-Control-Allow-Origin: *\r\n\
             Connection: close\r\n\r\n"
        );
        socket.write_all(headers.as_bytes()).await?;
        return socket.flush().await;
    }

    let chunk_len = end - start + 1;
    let mut header_buf = format!(
        "HTTP/1.1 {status_line}\r\n\
         Content-Type: {mime_type}\r\n\
         Accept-Ranges: bytes\r\n\
         Content-Length: {chunk_len}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
         Access-Control-Allow-Headers: Range, Content-Type\r\n\
         Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n\
         X-Aether-Cache: HIT\r\n"
    );
    if status_line.starts_with("206") {
        header_buf.push_str(&format!("Content-Range: bytes {start}-{end}/{total_len}\r\n"));
    }
    header_buf.push_str("Connection: close\r\n\r\n");

    socket.write_all(header_buf.as_bytes()).await?;
    if method == "HEAD" {
        return socket.flush().await;
    }

    file.seek(std::io::SeekFrom::Start(start)).await?;
    let mut reader = file.take(chunk_len);
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = reader.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        if socket.write_all(&buf[..n]).await.is_err() {
            break;
        }
    }
    socket.flush().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_client_range_open_ended() {
        assert_eq!(parse_client_range(Some("bytes=0-")), Some((0, None)));
        assert_eq!(parse_client_range(Some("bytes=1048576-")), Some((1048576, None)));
    }

    #[test]
    fn parse_client_range_bounded() {
        assert_eq!(parse_client_range(Some("bytes=100-199")), Some((100, Some(199))));
    }

    #[test]
    fn parse_client_range_rejects_suffix_and_garbage() {
        assert_eq!(parse_client_range(Some("bytes=-500")), None);
        assert_eq!(parse_client_range(Some("bytes=200-100")), None);
        assert_eq!(parse_client_range(Some("items=0-1")), None);
        assert_eq!(parse_client_range(None), None);
    }

    #[test]
    fn parse_content_range_total() {
        assert_eq!(
            parse_content_range(Some("bytes 0-1048575/5242880")),
            Some((0, 1048575, 5242880))
        );
        assert_eq!(parse_content_range(Some("bytes */5242880")), None);
        assert_eq!(parse_content_range(None), None);
    }
}
