import React from "react";
import ReactDOM from "react-dom/client";
import "./styles.css";
import App from "./App";
import { DesktopLyricsOverlay } from "./components/DesktopLyricsOverlay";

const isLyricsOverlay = new URLSearchParams(window.location.search).get("overlay") === "lyrics";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isLyricsOverlay ? <DesktopLyricsOverlay /> : <App />}
  </React.StrictMode>
);
