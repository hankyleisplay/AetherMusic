import React, { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { GripHorizontal, Lock, Minus, Plus, Unlock, X } from "lucide-react";
import type { DesktopLyricsPayload } from "../types";

export const DesktopLyricsOverlay: React.FC = () => {
  const [payload, setPayload] = useState<DesktopLyricsPayload>({
    title: "AetherMusic 桌面歌詞",
    artist: "等待播放同步…",
    line: "♪ 播放歌曲後將自動同步顯示歌詞",
    nextLine: "",
    isPlaying: false,
  });
  const [fontSize, setFontSize] = useState<number>(20);
  const [pinned, setPinned] = useState<boolean>(true);

  useEffect(() => {
    document.body.classList.add("lyrics-overlay-body");
    let unlisten: (() => void) | null = null;
    listen<DesktopLyricsPayload>("desktop-lyrics-update", (event) => {
      if (event.payload) {
        setPayload(event.payload);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      document.body.classList.remove("lyrics-overlay-body");
      if (unlisten) unlisten();
    };
  }, []);

  const handleStartDrag = () => {
    getCurrentWindow().startDragging().catch(() => {});
  };

  const handleTogglePin = async () => {
    const next = !pinned;
    setPinned(next);
    try {
      await getCurrentWindow().setAlwaysOnTop(next);
    } catch {
      // ignore
    }
  };

  const handleClose = () => {
    getCurrentWindow().close().catch(() => {});
  };

  return (
    <div className="desktop-lyrics-shell" onMouseDown={handleStartDrag}>
      <div className="desktop-lyrics-bar">
        <span className="desktop-lyrics-drag-hint">
          <GripHorizontal size={14} /> {payload.title}
          {payload.artist ? ` · ${payload.artist}` : ""}
        </span>
        <div
          className="desktop-lyrics-controls"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title="縮小字體"
            onClick={() => setFontSize((s) => Math.max(14, s - 2))}
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            title="放大字體"
            onClick={() => setFontSize((s) => Math.min(34, s + 2))}
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            title={pinned ? "取消置頂" : "置頂顯示"}
            onClick={() => void handleTogglePin()}
          >
            {pinned ? <Lock size={13} /> : <Unlock size={13} />}
          </button>
          <button type="button" title="關閉桌面歌詞" onClick={handleClose}>
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="desktop-lyrics-lines">
        <div className="desktop-lyrics-main" style={{ fontSize: `${fontSize}px` }}>
          {payload.line || "♪"}
        </div>
        {payload.nextLine && (
          <div className="desktop-lyrics-next">{payload.nextLine}</div>
        )}
      </div>
    </div>
  );
};
