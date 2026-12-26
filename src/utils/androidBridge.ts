export interface AndroidMediaBridge {
  updateMedia: (
    title: string,
    artist: string,
    album: string,
    coverUrl: string,
    durationMs: number,
    positionMs: number,
    isPlaying: boolean
  ) => void;
  stopMedia: () => void;
  openExternalUrl?: (url: string) => boolean;
  logDiagnostic?: (level: string, message: string) => void;
}

declare global {
  interface Window {
    AetherAndroidMedia?: AndroidMediaBridge;
    __aetherNativeMediaAction?: (action: string, value?: number) => void;
    __aetherNativeBack?: () => boolean;
  }
}

export function isAndroidNative(): boolean {
  return typeof window !== "undefined" && Boolean(window.AetherAndroidMedia);
}

export function logAndroidDiagnostic(
  level: "debug" | "info" | "warn" | "error",
  message: string
): void {
  try {
    window.AetherAndroidMedia?.logDiagnostic?.(level, message);
  } catch {
    // ignore bridge logging errors
  }
}

let lastSentKey = "";
let lastSentPosMs = -1;
let lastSentAt = 0;

export function syncAndroidMediaNotification(params: {
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  durationSecs: number;
  positionSecs: number;
  isPlaying: boolean;
}): void {
  const bridge = typeof window !== "undefined" ? window.AetherAndroidMedia : undefined;
  if (!bridge) return;

  const durationMs = Math.max(0, Math.round((Number.isFinite(params.durationSecs) ? params.durationSecs : 0) * 1000));
  const positionMs = Math.max(0, Math.round((Number.isFinite(params.positionSecs) ? params.positionSecs : 0) * 1000));
  const coverUrl = params.coverUrl ?? "";
  const stateKey = `${params.title}|${params.artist}|${params.album}|${coverUrl}|${durationMs}|${params.isPlaying ? 1 : 0}`;
  const now = Date.now();

  // Always send immediately on metadata or play-state change; otherwise throttle position updates to 1s / >1.5s jump
  if (
    stateKey === lastSentKey &&
    now - lastSentAt < 1000 &&
    Math.abs(positionMs - lastSentPosMs) < 1500
  ) {
    return;
  }

  lastSentKey = stateKey;
  lastSentPosMs = positionMs;
  lastSentAt = now;

  try {
    bridge.updateMedia(
      params.title,
      params.artist,
      params.album || "AetherMusic",
      coverUrl,
      durationMs,
      positionMs,
      params.isPlaying
    );
  } catch {
    // Ignore transient WebView bridge errors
  }
}

export function stopAndroidMediaNotification(): void {
  lastSentKey = "";
  lastSentPosMs = -1;
  try {
    window.AetherAndroidMedia?.stopMedia();
  } catch {
    // ignore
  }
}

export function openAndroidExternalUrl(url: string): boolean {
  try {
    if (window.AetherAndroidMedia?.openExternalUrl) {
      return Boolean(window.AetherAndroidMedia.openExternalUrl(url));
    }
  } catch {
    // ignore
  }
  return false;
}

export function registerAndroidMediaActionHandler(
  handler: (action: string, value?: number) => void
): () => void {
  window.__aetherNativeMediaAction = handler;
  return () => {
    if (window.__aetherNativeMediaAction === handler) {
      delete window.__aetherNativeMediaAction;
    }
  };
}

export function registerAndroidBackHandler(handler: () => boolean): () => void {
  window.__aetherNativeBack = handler;
  return () => {
    if (window.__aetherNativeBack === handler) {
      delete window.__aetherNativeBack;
    }
  };
}
