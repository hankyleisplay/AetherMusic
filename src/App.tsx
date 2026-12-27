import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowLeft,
  ArrowUpCircle,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  CopyCheck,
  Disc3,
  Download,
  Edit3,
  FileJson,
  FileMusic,
  FolderPlus,
  FolderSearch,
  HardDrive,
  Heart,
  Home,
  ImagePlus,
  Info,
  Library,
  Link2,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Minimize2,
  Moon,
  Music,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Settings,
  ShieldCheck,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  checkForUpdates,
  clearAudioCache,
  clearPlayHistoryDb,
  discordClearPresence,
  discordUpdatePresence,
  downloadTrack,
  exportPlaylistFile,
  getCacheStats,
  getEngineStatus,
  getEntityDetail,
  getHomeDiscovery,
  getLyrics,
  getRecommendations,
  getSearchSuggestions,
  getSongDetail,
  getStreamUrl,
  importYoutubePlaylist,
  lastfmAuthenticate,
  lastfmNowPlaying,
  lastfmScrobble,
  loadUserStore,
  openExternalUrl,
  prefetchStream,
  recordListeningStatDb,
  recordPlayHistoryDb,
  runAppUpdate,
  runCoreUpdate,
  saveLyricsOffsetDb,
  savePlaybackSnapshot,
  savePlaylistsDb,
  saveSearchHistoryDb,
  scanLocalMusic,
  searchMusic,
  setCloseToTray as setCloseToTrayCmd,
  setMiniPlayerMode,
  syncDesktopLyrics,
  toggleDesktopLyrics,
  toggleFavoriteDb,
  triggerAudioCache,
  updateMediaSession,
} from "./api";
import appIconUrl from "./assets/app-icon.png";
import { AlbumArt } from "./components/AlbumArt";
import {
  AudioStudioPanel,
  EQ_BAND_FREQS,
  EQ_PRESET_BANDS,
  resolveEqBands,
} from "./components/AudioStudioPanel";
import { SpectrumCanvas } from "./components/SpectrumCanvas";
import { StartupSplash } from "./components/StartupSplash";
import { TrackTable } from "./components/TrackTable";
import type {
  AudioQuality,
  CacheStats,
  CustomPlaylist,
  EngineStatus,
  EntityDetail,
  EqPreset,
  EqSettings,
  GlassMode,
  HomeSection,
  ListeningStats,
  LyricsResponse,
  NavTab,
  ParametricEqSettings,
  PersistedSettings,
  PlayerBarMode,
  RepeatMode,
  ReplayGainMode,
  SearchFilter,
  SidePanelTab,
  SongMetadata,
  StreamInfo,
  Track,
  UpdateStatus,
  VisualizerStyle,
} from "./types";
import {
  logAndroidDiagnostic,
  openAndroidExternalUrl,
  registerAndroidBackHandler,
  registerAndroidMediaActionHandler,
  stopAndroidMediaNotification,
  syncAndroidMediaNotification,
} from "./utils/androidBridge";
import { buildFallbackCoverSvgDataUrl } from "./utils/artworkFallback";
import { mapFilterTypeToBiquad } from "./utils/autoEq";
import { extractAlbumAccentRgb } from "./utils/colorExtract";
import { computeReplayGainDb, dbToLinearGain } from "./utils/replayGain";
import {
  armSleepAfterCurrentTrack,
  armSleepTimerMinutes,
  cancelSleepTimer,
  clearSleepStopLock,
  createInitialSleepTimerState,
  evaluateSleepOnTrackEnd,
  evaluateSleepTimerTick,
  getSleepFadeFactor,
  getSleepRemainingSeconds,
  shouldBlockAutoContinuation,
  type SleepTimerState,
} from "./utils/sleepTimer";
import {
  createStallWatchdogState,
  evaluateStallTick,
  type StallWatchdogState,
} from "./utils/stallWatchdog";

const STORAGE_FAVS = "aethermusic_favorites_v1";
const STORAGE_HISTORY = "aether_history_v1";
const STORAGE_SETTINGS = "aethermusic_settings_v2";
const STORAGE_PLAYLISTS = "aethermusic_playlists_v1";

const QUICK_GENRES = [
  "周杰倫",
  "YOASOBI",
  "陳奕迅",
  "鄧紫棋",
  "米津玄師",
  "Taylor Swift",
  "Lo-Fi Beats",
  "動漫神曲",
];

const MOOD_CARDS = [
  {
    title: "深夜 Lo-Fi 律動",
    sub: "專注・閱讀・夜色",
    query: "Lo-Fi Chill Beats Study",
    gradient: "linear-gradient(135deg, #0ea5e9 0%, #312e81 100%)",
  },
  {
    title: "華語金曲殿堂",
    sub: "情歌・經典・大合唱",
    query: "華語流行精選金曲",
    gradient: "linear-gradient(135deg, #f59e0b 0%, #be123c 100%)",
  },
  {
    title: "動漫熱血燃曲",
    sub: "OP / ED・J-Pop",
    query: "J-Pop Anime Opening Hits",
    gradient: "linear-gradient(135deg, #10b981 0%, #2563eb 100%)",
  },
  {
    title: "Neon Club 電音",
    sub: "派對・EDM・高能量",
    query: "Electronic Dance House Club Mix",
    gradient: "linear-gradient(135deg, #7c5cff 0%, #ec4899 100%)",
  },
  {
    title: "K-Pop 潮流節拍",
    sub: "舞曲・熱門打榜",
    query: "K-Pop Top Hits 2026",
    gradient: "linear-gradient(135deg, #ec4899 0%, #8b5cf6 100%)",
  },
  {
    title: "Pure Acoustic 不插電",
    sub: "民謠・原音直通",
    query: "Acoustic Unplugged Chill",
    gradient: "linear-gradient(135deg, #14b8a6 0%, #0f766e 100%)",
  },
];

function currentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatListenDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 分鐘";
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours > 0) {
    return `${hours} 小時 ${mins} 分`;
  }
  return `${Math.max(1, mins)} 分鐘`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(1)} MB`;
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [appVersion, setAppVersion] = useState<string>("2026.12.1");
  const [showSplash, setShowSplash] = useState(true);
  const [navTab, setNavTab] = useState<NavTab>("home");
  const [sidePanelOpen, setSidePanelOpen] = useState<boolean>(
    () => typeof window === "undefined" || window.innerWidth > 1024,
  );
  const [sideTab, setSideTab] = useState<SidePanelTab>("queue");

  // Discovery, Search & Entity Detail
  const [homeSections, setHomeSections] = useState<HomeSection[]>([]);
  const [homeLoading, setHomeLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState<SearchFilter>("songs");
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([]);
  const [entityDetail, setEntityDetail] = useState<EntityDetail | null>(null);
  const [entityLoading, setEntityLoading] = useState(false);
  const [entityReturnTab, setEntityReturnTab] = useState<NavTab>("home");

  // Persisted settings
  const initialSettings = useMemo(
    () =>
      loadJsonStorage<PersistedSettings>(STORAGE_SETTINGS, {
        volume: 0.85,
        autoRadio: true,
        repeatMode: "off",
        shuffle: false,
        audioQuality: "lossless",
        glassMode: "acrylic",
        crossfadeSec: 5,
        eq: {
          low: 0,
          mid: 0,
          high: 0,
          preset: "flat",
          bands: new Array(10).fill(0),
          customBands: new Array(10).fill(0),
          parametric: { enabled: false, profileName: "", preampDb: 0, bands: [] },
        },
        closeToTray: true,
        loudnessNorm: false,
        visualizerStyle: "bars",
        replayGainMode: "off",
        replayGainPreampDb: 0,
        playerBarMode: "lyrics",
        discordRpcEnabled: false,
        discordClientId: "",
        lastfmEnabled: false,
        lastfmApiKey: "",
        lastfmApiSecret: "",
        lastfmSessionKey: "",
        lastfmUsername: "",
      }),
    []
  );

  // Queue & playback state
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [streamInfo, setStreamInfo] = useState<StreamInfo | null>(null);

  const [volume, setVolume] = useState<number>(initialSettings.volume);
  const [muted, setMuted] = useState(false);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  volumeRef.current = volume;
  mutedRef.current = muted;
  const [autoRadio, setAutoRadio] = useState<boolean>(initialSettings.autoRadio);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(initialSettings.repeatMode);
  const [shuffle, setShuffle] = useState<boolean>(initialSettings.shuffle);
  const [audioQuality, setAudioQuality] = useState<AudioQuality>(initialSettings.audioQuality);
  const [glassMode, setGlassMode] = useState<GlassMode>(initialSettings.glassMode);
  const [pureDirect, setPureDirect] = useState<boolean>(() =>
    loadJsonStorage<boolean>("aethermusic_pure_direct_v1", true)
  );
  const [loudnessNorm, setLoudnessNorm] = useState<boolean>(
    Boolean(initialSettings.loudnessNorm)
  );
  const [visualizerStyle, setVisualizerStyle] = useState<VisualizerStyle>(
    initialSettings.visualizerStyle ?? "bars"
  );
  const [replayGainMode, setReplayGainMode] = useState<ReplayGainMode>(
    initialSettings.replayGainMode ?? "off"
  );
  const [replayGainPreampDb, setReplayGainPreampDb] = useState<number>(
    initialSettings.replayGainPreampDb ?? 0
  );
  const [playerBarMode, setPlayerBarMode] = useState<PlayerBarMode>(
    initialSettings.playerBarMode ?? "lyrics"
  );
  const [fetchingRecs, setFetchingRecs] = useState(false);

  // Crossfade & EQ state
  const [crossfadeSec, setCrossfadeSec] = useState<number>(initialSettings.crossfadeSec);
  const [crossfadeActive, setCrossfadeActive] = useState(false);
  const [eq, setEq] = useState<EqSettings>(initialSettings.eq);

  // Desktop Floating Lyrics, Discord RPC & Last.fm state
  const [desktopLyricsOpen, setDesktopLyricsOpen] = useState(false);
  const [discordRpcEnabled, setDiscordRpcEnabled] = useState<boolean>(
    Boolean(initialSettings.discordRpcEnabled)
  );
  const [discordClientId, setDiscordClientId] = useState<string>(
    initialSettings.discordClientId ?? ""
  );
  const [lastfmEnabled, setLastfmEnabled] = useState<boolean>(
    Boolean(initialSettings.lastfmEnabled)
  );
  const [lastfmApiKey, setLastfmApiKey] = useState<string>(initialSettings.lastfmApiKey ?? "");
  const [lastfmApiSecret, setLastfmApiSecret] = useState<string>(
    initialSettings.lastfmApiSecret ?? ""
  );
  const [lastfmSessionKey, setLastfmSessionKey] = useState<string>(
    initialSettings.lastfmSessionKey ?? ""
  );
  const [lastfmUsername, setLastfmUsername] = useState<string>(
    initialSettings.lastfmUsername ?? ""
  );
  const [lastfmPasswordInput, setLastfmPasswordInput] = useState<string>("");
  const [lastfmAuthLoading, setLastfmAuthLoading] = useState(false);

  // Collapsible Settings Groups (UI Subtraction: only Audio open by default)
  const [settingsOpenGroups, setSettingsOpenGroups] = useState<Record<string, boolean>>({
    audio: true,
    integrations: false,
    cache: false,
    updates: false,
    system: false,
  });

  // Song metadata & lyrics
  const [songDetail, setSongDetail] = useState<SongMetadata | null>(null);
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsOffset, setLyricsOffset] = useState<number>(0);
  const [lyricsOffsetsMap, setLyricsOffsetsMap] = useState<Record<string, number>>({});

  // Library, Playlists, Local Files, Sound Capsule, Sleep Timer & Mini Player
  const [favorites, setFavorites] = useState<Track[]>(() =>
    loadJsonStorage<Track[]>(STORAGE_FAVS, [])
  );
  const [history, setHistory] = useState<Track[]>(() =>
    loadJsonStorage<Track[]>(STORAGE_HISTORY, [])
  );
  const [playlists, setPlaylists] = useState<CustomPlaylist[]>(() =>
    loadJsonStorage<CustomPlaylist[]>(STORAGE_PLAYLISTS, [])
  );
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>("");
  const [playlistFilter, setPlaylistFilter] = useState("");
  const [playlistSort, setPlaylistSort] = useState<"order" | "title" | "artist">("order");
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [renamePlaylistName, setRenamePlaylistName] = useState("");
  const [renamingPlaylist, setRenamingPlaylist] = useState(false);
  const [importPlaylistUrl, setImportPlaylistUrl] = useState("");
  const [importingPlaylist, setImportingPlaylist] = useState(false);
  const [librarySubTab, setLibrarySubTab] = useState<"favorites" | "playlists" | "local" | "stats">(
    "favorites"
  );

  const [localFolderPath, setLocalFolderPath] = useState<string>("");
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [localViewMode, setLocalViewMode] = useState<"albums" | "tracks" | "artists">("albums");
  const [selectedLocalAlbum, setSelectedLocalAlbum] = useState<string | null>(null);
  const [localSearchQuery, setLocalSearchQuery] = useState<string>("");
  const [scanningLocal, setScanningLocal] = useState(false);
  const [listeningStats, setListeningStats] = useState<ListeningStats>({
    totalListenSeconds: 0,
    monthlyListenSeconds: {},
    trackPlayCounts: {},
    artistPlayCounts: {},
  });

  // Timestamp-based Sleep Timer & Mini Player
  const [sleepState, setSleepState] = useState<SleepTimerState>(() => createInitialSleepTimerState());
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [miniMode, setMiniMode] = useState(false);

  // Cache, Tray, Engine & Auto-Updater
  const [closeToTray, setCloseToTray] = useState<boolean>(initialSettings.closeToTray ?? true);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [detectingEngine, setDetectingEngine] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingCore, setUpdatingCore] = useState(false);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null);

  // Dual-deck Audio (internal crossfade/gapless engine) & Web Audio DSP refs
  const audioARef = useRef<HTMLAudioElement | null>(null);
  const audioBRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckRef = useRef<"A" | "B">("A");

  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioGraphConnectedRef = useRef<boolean>(false);
  const gainARef = useRef<GainNode | null>(null);
  const gainBRef = useRef<GainNode | null>(null);
  const bandFiltersRef = useRef<BiquadFilterNode[]>([]);
  const peqPreampGainRef = useRef<GainNode | null>(null);
  const peqFiltersRef = useRef<BiquadFilterNode[]>([]);
  const replayGainNodeRef = useRef<GainNode | null>(null);
  const pureDirectGainRef = useRef<GainNode | null>(null);
  const limiterGainRef = useRef<GainNode | null>(null);
  const normGainRef = useRef<GainNode | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);

  // Mutable refs for async/event accuracy
  const queueRef = useRef<Track[]>(queue);
  const currentIndexRef = useRef<number>(currentIndex);
  const autoRadioRef = useRef<boolean>(autoRadio);
  const repeatModeRef = useRef<RepeatMode>(repeatMode);
  const shuffleRef = useRef<boolean>(shuffle);
  const qualityRef = useRef<AudioQuality>(audioQuality);
  const crossfadeSecRef = useRef<number>(crossfadeSec);
  const lyricsOffsetsRef = useRef<Record<string, number>>(lyricsOffsetsMap);
  const sleepStateRef = useRef<SleepTimerState>(sleepState);
  const proxyPortRef = useRef<number>(0);

  const playRequestIdRef = useRef<number>(0);
  const streamErrorRetryRef = useRef<number>(-1);
  const stallWatchdogRef = useRef<StallWatchdogState>(createStallWatchdogState(-1, Date.now()));
  const stallReloadInFlightRef = useRef<boolean>(false);
  const crossfadeTriggeredReqRef = useRef<number>(-1);
  const cacheTriggeredReqRef = useRef<number>(-1);
  const gaplessPreloadedReqRef = useRef<number>(-1);
  const gaplessPreloadedUrlRef = useRef<{ videoId: string; url: string; deck: "A" | "B" } | null>(
    null
  );
  const restoredSeekSecRef = useRef<number>(0);
  const storeLoadedRef = useRef<boolean>(false);
  const lastSmtcSyncAtRef = useRef<number>(0);
  const lastDiscordSyncAtRef = useRef<number>(0);
  const lastfmScrobbledReqRef = useRef<number>(-1);
  const trackStartTimestampRef = useRef<number>(0);
  const crossfadeCleanupTimerRef = useRef<number | null>(null);
  const playedIdsRef = useRef<Set<string>>(new Set());
  const recInFlightRef = useRef<boolean>(false);
  const listenAccumSecRef = useRef<number>(0);
  const recordedTrackForStatRef = useRef<string>("");

  const lyricsMainActiveRef = useRef<HTMLButtonElement | null>(null);

  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  autoRadioRef.current = autoRadio;
  repeatModeRef.current = repeatMode;
  shuffleRef.current = shuffle;
  qualityRef.current = audioQuality;
  crossfadeSecRef.current = crossfadeSec;
  lyricsOffsetsRef.current = lyricsOffsetsMap;
  sleepStateRef.current = sleepState;
  if (engineStatus?.proxyPort) {
    proxyPortRef.current = engineStatus.proxyPort;
  }

  const currentTrack =
    currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const favoriteIds = useMemo(() => new Set(favorites.map((t) => t.videoId)), [favorites]);

  const replayGainResult = useMemo(
    () =>
      computeReplayGainDb({
        mode: replayGainMode,
        trackReplayGainDb: currentTrack?.replayGainDb,
        streamLoudnessDb: streamInfo?.loudnessDb,
        preampDb: replayGainPreampDb,
        preventClipping: true,
      }),
    [currentTrack?.replayGainDb, replayGainMode, replayGainPreampDb, streamInfo?.loudnessDb]
  );

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    try {
      localStorage.setItem("aethermusic_pure_direct_v1", JSON.stringify(pureDirect));
    } catch {
      // ignore
    }
  }, [pureDirect]);

  // Dynamic Acrylic Accent Extraction from Album Art
  useEffect(() => {
    if (!currentTrack?.thumbnailUrl) return;
    let cancelled = false;
    void extractAlbumAccentRgb(currentTrack.thumbnailUrl).then((colors) => {
      if (cancelled || !colors) return;
      document.documentElement.style.setProperty("--accent-rgb-1", colors[0]);
      document.documentElement.style.setProperty("--accent-rgb-2", colors[1]);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.thumbnailUrl]);

  // Persist user library & settings
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FAVS, JSON.stringify(favorites));
    } catch {
      // ignore
    }
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY, JSON.stringify(history));
    } catch {
      // ignore
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PLAYLISTS, JSON.stringify(playlists));
    } catch {
      // ignore
    }
  }, [playlists]);

  const buildCurrentSettings = useCallback(
    (): PersistedSettings => ({
      volume,
      autoRadio,
      repeatMode,
      shuffle,
      audioQuality,
      glassMode,
      crossfadeSec,
      eq,
      closeToTray,
      loudnessNorm,
      visualizerStyle,
      replayGainMode,
      replayGainPreampDb,
      playerBarMode,
      discordRpcEnabled,
      discordClientId,
      lastfmEnabled,
      lastfmApiKey,
      lastfmApiSecret,
      lastfmSessionKey,
      lastfmUsername,
    }),
    [
      audioQuality,
      autoRadio,
      closeToTray,
      crossfadeSec,
      discordClientId,
      discordRpcEnabled,
      eq,
      glassMode,
      lastfmApiKey,
      lastfmApiSecret,
      lastfmEnabled,
      lastfmSessionKey,
      lastfmUsername,
      loudnessNorm,
      playerBarMode,
      repeatMode,
      replayGainMode,
      replayGainPreampDb,
      shuffle,
      visualizerStyle,
      volume,
    ]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(buildCurrentSettings()));
    } catch {
      // ignore
    }
  }, [buildCurrentSettings]);

  const persistSnapshot = useCallback(
    (overridePosSec?: number) => {
      if (!storeLoadedRef.current) return;
      const activeAudio = activeDeckRef.current === "A" ? audioARef.current : audioBRef.current;
      const posSec =
        overridePosSec ??
        (activeAudio && Number.isFinite(activeAudio.currentTime)
          ? activeAudio.currentTime
          : restoredSeekSecRef.current || 0);
      savePlaybackSnapshot({
        queue: queueRef.current,
        currentIndex: currentIndexRef.current,
        positionSec: posSec,
        settings: buildCurrentSettings(),
      }).catch(() => {});
    },
    [buildCurrentSettings]
  );

  useEffect(() => {
    if (!storeLoadedRef.current) return;
    const t = window.setTimeout(() => {
      persistSnapshot();
    }, 450);
    return () => window.clearTimeout(t);
  }, [queue, currentIndex, buildCurrentSettings, persistSnapshot]);

  useEffect(() => {
    const onBeforeUnload = () => {
      persistSnapshot();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [persistSnapshot]);

  useEffect(() => {
    const fadeFactor = getSleepFadeFactor(sleepState, Date.now());
    const v = muted ? 0 : volume * fadeFactor;
    if (audioARef.current) audioARef.current.volume = v;
    if (audioBRef.current) audioBRef.current.volume = v;
  }, [volume, muted, sleepState, sleepRemainingSec]);

  // Sync live 10-band EQ & 16-slot AutoEq Parametric EQ to Web Audio filters
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const now = ctx.currentTime;
    const bands = resolveEqBands(eq);
    bandFiltersRef.current.forEach((filter, i) => {
      filter.gain.setTargetAtTime(bands[i] ?? 0, now, 0.04);
    });

    const peq = eq.parametric;
    if (peqPreampGainRef.current) {
      const preampGain = peq?.enabled ? dbToLinearGain(peq.preampDb || 0) : 1;
      peqPreampGainRef.current.gain.setTargetAtTime(preampGain, now, 0.04);
    }
    peqFiltersRef.current.forEach((node, idx) => {
      const slot = peq?.enabled ? peq.bands[idx] : undefined;
      if (slot && slot.enabled) {
        node.type = mapFilterTypeToBiquad(slot.filterType);
        node.frequency.setTargetAtTime(Math.max(20, Math.min(22000, slot.freq)), now, 0.03);
        node.Q.setTargetAtTime(Math.max(0.1, Math.min(20, slot.q)), now, 0.03);
        node.gain.setTargetAtTime(Math.max(-24, Math.min(24, slot.gain)), now, 0.03);
      } else {
        node.type = "peaking";
        node.gain.setTargetAtTime(0, now, 0.03);
      }
    });
  }, [eq]);

  // Sync ReplayGain linear attenuation/boost to Web Audio gain node
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx || !replayGainNodeRef.current) return;
    replayGainNodeRef.current.gain.setTargetAtTime(replayGainResult.linearGain, ctx.currentTime, 0.04);
  }, [replayGainResult.linearGain]);

  // Switch cleanly between DSP Bypass (Direct), Limiter protection, and Loudness Normalization
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx || !pureDirectGainRef.current || !limiterGainRef.current || !normGainRef.current) {
      return;
    }
    const now = ctx.currentTime;
    const normOn = loudnessNorm ? 1 : 0;
    const directOn = !loudnessNorm && pureDirect ? 1 : 0;
    const limiterOn = !loudnessNorm && !pureDirect ? 1 : 0;
    normGainRef.current.gain.setTargetAtTime(normOn, now, 0.02);
    pureDirectGainRef.current.gain.setTargetAtTime(directOn, now, 0.02);
    limiterGainRef.current.gain.setTargetAtTime(limiterOn, now, 0.02);
  }, [pureDirect, loudnessNorm]);

  const getActiveAudio = useCallback(() => {
    return activeDeckRef.current === "A" ? audioARef.current : audioBRef.current;
  }, []);

  const getStandbyDeck = useCallback((): "A" | "B" => {
    return activeDeckRef.current === "A" ? "B" : "A";
  }, []);

  const ensureAudioGraph = useCallback(async () => {
    const aA = audioARef.current;
    const aB = audioBRef.current;
    if (!aA || !aB) return;

    const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

    try {
      if (!audioCtxRef.current) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx({ latencyHint: "playback" });
        ctx.onstatechange = () => {
          logAndroidDiagnostic("debug", `AudioContext state -> ${ctx.state}`);
        };
        audioCtxRef.current = ctx;
      }

      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        try {
          await ctx.resume();
        } catch (err) {
          logAndroidDiagnostic("warn", `AudioContext resume deferred: ${String(err)}`);
        }
      }

      // On Android WebView, calling createMediaElementSource while AudioContext is suspended
      // silences HTMLAudioElement output completely. Keep native <audio> unrouted until running.
      if (isAndroid && ctx.state !== "running" && !audioGraphConnectedRef.current) {
        logAndroidDiagnostic(
          "warn",
          `Skipping Web Audio hijack while AudioContext is ${ctx.state}; playing via native <audio>`
        );
        return;
      }

      if (!audioGraphConnectedRef.current) {
        const initialBands = resolveEqBands(eq);
        const eqNodes = EQ_BAND_FREQS.map((freq, idx) => {
          const f = ctx.createBiquadFilter();
          f.type = idx === 0 ? "lowshelf" : idx === EQ_BAND_FREQS.length - 1 ? "highshelf" : "peaking";
          f.frequency.value = freq;
          f.Q.value = 1.4;
          f.gain.value = initialBands[idx] ?? 0;
          return f;
        });

        const peqPreamp = ctx.createGain();
        peqPreamp.gain.value = eq.parametric?.enabled
          ? dbToLinearGain(eq.parametric.preampDb || 0)
          : 1;

        const peqNodes = Array.from({ length: 16 }, (_, idx) => {
          const f = ctx.createBiquadFilter();
          const slot = eq.parametric?.enabled ? eq.parametric.bands[idx] : undefined;
          if (slot && slot.enabled) {
            f.type = mapFilterTypeToBiquad(slot.filterType);
            f.frequency.value = Math.max(20, Math.min(22000, slot.freq));
            f.Q.value = Math.max(0.1, Math.min(20, slot.q));
            f.gain.value = Math.max(-24, Math.min(24, slot.gain));
          } else {
            f.type = "peaking";
            f.frequency.value = 1000;
            f.Q.value = 1.0;
            f.gain.value = 0;
          }
          return f;
        });

        const rgGain = ctx.createGain();
        rgGain.gain.value = replayGainResult.linearGain;

        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -0.5;
        limiter.knee.value = 2;
        limiter.ratio.value = 8;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.12;

        const normComp = ctx.createDynamicsCompressor();
        normComp.threshold.value = -16;
        normComp.knee.value = 12;
        normComp.ratio.value = 3.5;
        normComp.attack.value = 0.015;
        normComp.release.value = 0.25;

        const normMakeup = ctx.createGain();
        normMakeup.gain.value = 1.32;

        const pureDirectGain = ctx.createGain();
        const limiterGain = ctx.createGain();
        const normGain = ctx.createGain();
        normGain.gain.value = loudnessNorm ? 1 : 0;
        pureDirectGain.gain.value = !loudnessNorm && pureDirect ? 1 : 0;
        limiterGain.gain.value = !loudnessNorm && !pureDirect ? 1 : 0;

        const analyserNode = ctx.createAnalyser();
        analyserNode.fftSize = 128;
        analyserNode.smoothingTimeConstant = 0.82;

        const gainA = ctx.createGain();
        const gainB = ctx.createGain();
        gainA.gain.value = activeDeckRef.current === "A" ? 1 : 0;
        gainB.gain.value = activeDeckRef.current === "B" ? 1 : 0;

        const srcA = ctx.createMediaElementSource(aA);
        const srcB = ctx.createMediaElementSource(aB);

        srcA.connect(gainA);
        srcB.connect(gainB);

        let chainHead: AudioNode = eqNodes[0];
        gainA.connect(chainHead);
        gainB.connect(chainHead);
        for (let i = 1; i < eqNodes.length; i++) {
          chainHead.connect(eqNodes[i]);
          chainHead = eqNodes[i];
        }

        chainHead.connect(peqPreamp);
        chainHead = peqPreamp;
        for (const node of peqNodes) {
          chainHead.connect(node);
          chainHead = node;
        }

        chainHead.connect(rgGain);
        chainHead = rgGain;

        // Branch 1: DSP Bypass (Direct)
        chainHead.connect(pureDirectGain);
        pureDirectGain.connect(analyserNode);

        // Branch 2: Anti-clipping Limiter
        chainHead.connect(limiter);
        limiter.connect(limiterGain);
        limiterGain.connect(analyserNode);

        // Branch 3: Dynamic Loudness Compressor
        chainHead.connect(normComp);
        normComp.connect(normMakeup);
        normMakeup.connect(normGain);
        normGain.connect(analyserNode);

        analyserNode.connect(ctx.destination);

        audioGraphConnectedRef.current = true;
        gainARef.current = gainA;
        gainBRef.current = gainB;
        bandFiltersRef.current = eqNodes;
        peqPreampGainRef.current = peqPreamp;
        peqFiltersRef.current = peqNodes;
        replayGainNodeRef.current = rgGain;
        pureDirectGainRef.current = pureDirectGain;
        limiterGainRef.current = limiterGain;
        normGainRef.current = normGain;
        setAnalyser(analyserNode);
      }
    } catch (err) {
      logAndroidDiagnostic("warn", `Web Audio graph fallback: ${String(err)}`);
    }
  }, [eq, loudnessNorm, pureDirect, replayGainResult.linearGain]);

  // Unlock suspended AudioContext on first user gesture (crucial on Android WebView)
  useEffect(() => {
    const unlock = () => {
      if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("touchstart", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const handleEqPresetChange = useCallback((preset: EqPreset) => {
    if (preset === "custom") {
      setEq((prev) => ({
        ...prev,
        preset: "custom",
        bands: prev.customBands && prev.customBands.length === 10 ? [...prev.customBands] : resolveEqBands(prev),
      }));
      return;
    }
    const nextBands = [...EQ_PRESET_BANDS[preset]];
    setEq((prev) => ({
      ...prev,
      preset,
      low: nextBands[1] ?? 0,
      mid: nextBands[5] ?? 0,
      high: nextBands[8] ?? 0,
      bands: nextBands,
    }));
  }, []);

  const handleEqBandChange = useCallback((bandIndex: number, value: number) => {
    setEq((prev) => {
      const nextBands = [...resolveEqBands(prev)];
      nextBands[bandIndex] = value;
      return {
        ...prev,
        preset: "custom",
        low: nextBands[1] ?? 0,
        mid: nextBands[5] ?? 0,
        high: nextBands[8] ?? 0,
        bands: nextBands,
        customBands: nextBands,
      };
    });
  }, []);

  const handleEqReset = useCallback(() => {
    const flat = new Array(10).fill(0);
    setEq((prev) => ({
      ...prev,
      low: 0,
      mid: 0,
      high: 0,
      preset: "flat",
      bands: flat,
    }));
    showToast("已將 10 段等化器重設為平坦");
  }, [showToast]);

  const handleParametricEqChange = useCallback((next: ParametricEqSettings) => {
    setEq((prev) => ({ ...prev, parametric: next }));
  }, []);

  const refreshEngineStatus = useCallback(
    async (forceRedetect = false, showFeedback = false) => {
      if (forceRedetect) {
        setDetectingEngine(true);
      }
      try {
        const status = await getEngineStatus(forceRedetect);
        setEngineStatus(status);
        if (status.proxyPort) {
          proxyPortRef.current = status.proxyPort;
        }
        if (showFeedback) {
          const ytdlpLabel = status.ytdlpAvailable
            ? `yt-dlp ${status.ytdlpVersion}`
            : "純 Rust InnerTube 備援";
          const proxyLabel = status.proxyPort ? `127.0.0.1:${status.proxyPort}` : "未啟動";
          showToast(`引擎偵測完成：${ytdlpLabel} · Proxy ${proxyLabel}`);
        }
      } catch (err) {
        if (showFeedback) {
          showToast(`引擎偵測失敗（目前可能非 Tauri 執行環境）: ${String(err)}`, true);
        }
      } finally {
        if (forceRedetect) {
          setDetectingEngine(false);
        }
      }
      try {
        const cs = await getCacheStats();
        setCacheStats(cs);
      } catch {
        // ignore
      }
    },
    [showToast]
  );

  const handleCheckUpdates = useCallback(
    async (silent = false) => {
      setCheckingUpdate(true);
      try {
        const res = await checkForUpdates();
        setUpdateStatus(res);
        if (!silent) {
          if (res.appUpdateAvailable || res.ytdlpUpdateAvailable) {
            showToast("偵測到可用的新版本或串流核心更新！");
          } else {
            showToast("目前已是最新版本");
          }
        }
      } catch (err) {
        if (!silent) {
          showToast(`檢查更新失敗: ${String(err)}`, true);
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [showToast]
  );

  const handleOpenExternalUrl = useCallback(
    async (url: string) => {
      if (openAndroidExternalUrl(url)) {
        return;
      }
      try {
        await openExternalUrl(url);
      } catch {
        const win = window.open(url, "_blank", "noopener,noreferrer");
        if (!win) {
          showToast(`無法自動開啟瀏覽器，請手動前往：${url}`, true);
        }
      }
    },
    [showToast]
  );

  const handleRunCoreUpdate = useCallback(async () => {
    setUpdatingCore(true);
    try {
      const res = await runCoreUpdate();
      showToast(res.message, !res.success);
      await refreshEngineStatus(true, false);
      await handleCheckUpdates(true);
    } catch (err) {
      showToast(`更新失敗: ${String(err)}`, true);
    } finally {
      setUpdatingCore(false);
    }
  }, [handleCheckUpdates, refreshEngineStatus, showToast]);

  const handleRunAppUpdate = useCallback(async () => {
    setUpdatingApp(true);
    try {
      const res = await runAppUpdate();
      showToast(res.message, !res.success);
      if (!res.appUpdateLaunched) {
        if (res.releaseUrl && res.releaseUrl.toLowerCase().endsWith(".apk")) {
          await handleOpenExternalUrl(res.releaseUrl);
        }
        await handleCheckUpdates(true);
      }
    } catch (err) {
      showToast(`應用程式更新失敗: ${String(err)}`, true);
    } finally {
      setUpdatingApp(false);
    }
  }, [handleCheckUpdates, handleOpenExternalUrl, showToast]);

  const loadHome = useCallback(
    async (seedArtist?: string) => {
      setHomeLoading(true);
      try {
        const sections = await getHomeDiscovery(seedArtist);
        setHomeSections(sections);
      } catch (err) {
        showToast(`載入探索首頁失敗: ${String(err)}`, true);
      } finally {
        setHomeLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void getVersion()
      .then((v) => {
        if (v) setAppVersion(v);
      })
      .catch(() => {});
    void refreshEngineStatus();
    void handleCheckUpdates(true);

    loadUserStore()
      .then((store) => {
        if (store.favorites.length > 0) {
          setFavorites(store.favorites);
        }
        if (store.history.length > 0) {
          setHistory(store.history);
        }
        if (store.playlists && store.playlists.length > 0) {
          setPlaylists(store.playlists);
          setSelectedPlaylistId(store.playlists[0].id);
        }
        if (store.searchHistory && store.searchHistory.length > 0) {
          setSearchHistory(store.searchHistory);
        }
        if (store.lyricsOffsets) {
          setLyricsOffsetsMap(store.lyricsOffsets);
        }
        if (store.listeningStats) {
          setListeningStats(store.listeningStats);
        }
        if (store.localFolderPath) {
          setLocalFolderPath(store.localFolderPath);
        }
        if (store.localTracks && store.localTracks.length > 0) {
          setLocalTracks(store.localTracks);
        }

        if (store.settings) {
          setVolume(store.settings.volume ?? 0.85);
          setAutoRadio(store.settings.autoRadio ?? true);
          setRepeatMode((store.settings.repeatMode as RepeatMode) || "off");
          setShuffle(Boolean(store.settings.shuffle));
          setAudioQuality((store.settings.audioQuality as AudioQuality) || "lossless");
          setGlassMode((store.settings.glassMode as GlassMode) || "acrylic");
          setCrossfadeSec(store.settings.crossfadeSec ?? 5);
          if (store.settings.eq) {
            setEq(store.settings.eq);
          }
          setCloseToTray(store.settings.closeToTray ?? true);
          setLoudnessNorm(Boolean(store.settings.loudnessNorm));
          if (store.settings.visualizerStyle) {
            setVisualizerStyle(store.settings.visualizerStyle);
          }
          if (store.settings.replayGainMode) {
            setReplayGainMode(store.settings.replayGainMode as ReplayGainMode);
          }
          if (typeof store.settings.replayGainPreampDb === "number") {
            setReplayGainPreampDb(store.settings.replayGainPreampDb);
          }
          if (store.settings.playerBarMode) {
            setPlayerBarMode(store.settings.playerBarMode as PlayerBarMode);
          }
          setDiscordRpcEnabled(Boolean(store.settings.discordRpcEnabled));
          if (store.settings.discordClientId !== undefined) {
            setDiscordClientId(store.settings.discordClientId);
          }
          setLastfmEnabled(Boolean(store.settings.lastfmEnabled));
          if (store.settings.lastfmApiKey !== undefined) {
            setLastfmApiKey(store.settings.lastfmApiKey);
          }
          if (store.settings.lastfmApiSecret !== undefined) {
            setLastfmApiSecret(store.settings.lastfmApiSecret);
          }
          if (store.settings.lastfmSessionKey !== undefined) {
            setLastfmSessionKey(store.settings.lastfmSessionKey);
          }
          if (store.settings.lastfmUsername !== undefined) {
            setLastfmUsername(store.settings.lastfmUsername);
          }
        }

        const topArtistEntry = Object.entries(store.listeningStats?.artistPlayCounts ?? {}).sort(
          (a, b) => b[1] - a[1]
        )[0]?.[0];
        const seedArtist =
          topArtistEntry || store.history[0]?.artist || store.favorites[0]?.artist || undefined;
        void loadHome(seedArtist);

        if (queueRef.current.length === 0 && store.lastQueue.length > 0) {
          const validIdx = Math.max(
            0,
            Math.min(store.lastIndex >= 0 ? store.lastIndex : 0, store.lastQueue.length - 1)
          );
          const restored = store.lastQueue[validIdx];
          queueRef.current = store.lastQueue;
          currentIndexRef.current = validIdx;
          setQueue(store.lastQueue);
          setCurrentIndex(validIdx);
          setDuration(restored.durationSeconds || 0);
          setCurrentTime(store.lastPositionSec || 0);
          restoredSeekSecRef.current = store.lastPositionSec || 0;
          setLyricsOffset(store.lyricsOffsets?.[restored.videoId] ?? 0);

          if (!restored.localFilePath && !restored.videoId.startsWith("local-")) {
            const reqId = ++playRequestIdRef.current;
            void getSongDetail(restored.videoId)
              .then((meta) => {
                if (playRequestIdRef.current === reqId) setSongDetail(meta);
              })
              .catch(() => {});
            void getLyrics(
              restored.videoId,
              restored.title,
              restored.artist,
              restored.durationSeconds,
              "auto"
            )
              .then((lyr) => {
                if (playRequestIdRef.current === reqId) setLyrics(lyr);
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {
        void loadHome();
      })
      .finally(() => {
        storeLoadedRef.current = true;
      });
  }, [refreshEngineStatus, loadHome, handleCheckUpdates]);

  // Listen to single-instance focus event
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen("instance-focus", () => {
      if (!cancelled) {
        showToast("已喚醒現有 AetherMusic 視窗");
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [showToast]);

  // Live search suggestions debounced
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || q.length < 2 || navTab !== "search") {
      setSearchSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getSearchSuggestions(q)
        .then((list) => {
          if (!cancelled) setSearchSuggestions(list);
        })
        .catch(() => {});
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, navTab]);

  // Listening stats tracker (Sound Capsule)
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    const timer = window.setInterval(() => {
      listenAccumSecRef.current += 5;
      if (listenAccumSecRef.current >= 15) {
        const secs = listenAccumSecRef.current;
        listenAccumSecRef.current = 0;
        void recordListeningStatDb(currentTrack, secs, currentMonthKey())
          .then((stats) => setListeningStats(stats))
          .catch(() => {});
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isPlaying, currentTrack]);

  // Hard stop for Sleep Timer: halts both decks, cancels pending crossfade & in-flight requests,
  // and locks stoppedBySleep = true until manual user play action.
  const stopForSleepTimer = useCallback(
    (message: string) => {
      const stoppedState: SleepTimerState = {
        mode: "off",
        targetEndMs: null,
        stoppedBySleep: true,
      };
      sleepStateRef.current = stoppedState;
      setSleepState(stoppedState);
      setSleepRemainingSec(0);

      // Invalidate any in-flight play/crossfade/recommendation async continuations
      playRequestIdRef.current += 1;
      gaplessPreloadedUrlRef.current = null;
      if (crossfadeCleanupTimerRef.current !== null) {
        window.clearTimeout(crossfadeCleanupTimerRef.current);
        crossfadeCleanupTimerRef.current = null;
      }
      setCrossfadeActive(false);

      const a = audioARef.current;
      const b = audioBRef.current;
      if (a) a.pause();
      if (b) b.pause();
      setIsPlaying(false);
      setIsBuffering(false);

      const track = queueRef.current[currentIndexRef.current];
      const activeAudio = activeDeckRef.current === "A" ? a : b;
      const pos = activeAudio && Number.isFinite(activeAudio.currentTime) ? activeAudio.currentTime : 0;
      if (track) {
        const dur =
          activeAudio && Number.isFinite(activeAudio.duration) && activeAudio.duration > 0
            ? activeAudio.duration
            : track.durationSeconds;
        updateMediaSession({
          title: track.title,
          artist: track.artist,
          album: track.album || "AetherMusic",
          coverUrl: track.thumbnailUrl || null,
          durationSecs: dur,
          positionSecs: pos,
          isPlaying: false,
        }).catch(() => {});
        syncAndroidMediaNotification({
          title: track.title,
          artist: track.artist,
          album: track.album || "AetherMusic",
          coverUrl: track.thumbnailUrl || null,
          durationSecs: dur,
          positionSecs: pos,
          isPlaying: false,
        });
      }
      showToast(message);
    },
    [showToast]
  );

  // Timestamp-based Sleep Timer evaluation (immune to background WebView setInterval throttling)
  useEffect(() => {
    const checkNow = () => {
      const cur = sleepStateRef.current;
      if (cur.mode !== "timer") return;
      const res = evaluateSleepTimerTick(cur, Date.now());
      if (res.shouldStop) {
        stopForSleepTimer("⏰ 睡眠定時器時間到，已停止播放並阻擋自動續播");
      } else {
        setSleepRemainingSec(res.remainingSec);
      }
    };

    if (sleepState.mode === "timer") {
      checkNow();
    }

    const timer = window.setInterval(checkNow, 500);
    const onWake = () => {
      if (document.visibilityState === "visible" && audioCtxRef.current?.state === "suspended") {
        void audioCtxRef.current.resume().catch(() => {});
      }
      checkNow();
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [sleepState.mode, sleepState.targetEndMs, stopForSleepTimer]);

  const startSleepTimer = useCallback(
    (minutes: number | "track" | "off") => {
      setSleepMenuOpen(false);
      if (minutes === "off") {
        const next = cancelSleepTimer();
        sleepStateRef.current = next;
        setSleepState(next);
        setSleepRemainingSec(0);
        showToast("已取消睡眠定時器");
      } else if (minutes === "track") {
        const next = armSleepAfterCurrentTrack();
        sleepStateRef.current = next;
        setSleepState(next);
        setSleepRemainingSec(0);
        showToast("🌙 已設定：播完當前歌曲後自動停止（已停用本首跨曲淡入淡出）");
      } else {
        const now = Date.now();
        const next = armSleepTimerMinutes(minutes, now);
        sleepStateRef.current = next;
        setSleepState(next);
        setSleepRemainingSec(getSleepRemainingSeconds(next, now));
        showToast(`⏰ 睡眠定時器已啟動：${minutes} 分鐘後漸弱停止`);
      }
    },
    [showToast]
  );

  const handleToggleDesktopLyrics = useCallback(async () => {
    try {
      const isOpen = await toggleDesktopLyrics();
      setDesktopLyricsOpen(isOpen);
      showToast(isOpen ? "已開啟桌面懸浮歌詞視窗" : "已關閉桌面懸浮歌詞視窗");
    } catch (err) {
      showToast(`切換桌面歌詞失敗: ${String(err)}`, true);
    }
  }, [showToast]);

  const handleLastfmLogin = useCallback(async () => {
    setLastfmAuthLoading(true);
    try {
      const res = await lastfmAuthenticate({
        apiKey: lastfmApiKey,
        apiSecret: lastfmApiSecret,
        username: lastfmUsername,
        password: lastfmPasswordInput,
      });
      setLastfmSessionKey(res.sessionKey);
      setLastfmUsername(res.username);
      setLastfmEnabled(true);
      setLastfmPasswordInput("");
      showToast(`已登入 Last.fm（${res.username}），密碼不會儲存在本機`);
    } catch (err) {
      showToast(String(err), true);
    } finally {
      setLastfmAuthLoading(false);
    }
  }, [lastfmApiKey, lastfmApiSecret, lastfmPasswordInput, lastfmUsername, showToast]);

  const toggleMiniMode = useCallback(async () => {
    const next = !miniMode;
    setMiniMode(next);
    try {
      await setMiniPlayerMode(next);
    } catch {
      // non-desktop fallback
    }
  }, [miniMode]);

  const openEntityPage = useCallback(
    async (kind: "artist" | "album", name: string) => {
      const clean = name.trim();
      if (!clean || clean === "未知藝人" || clean === "單曲") return;
      if (navTab !== "entity") {
        setEntityReturnTab(navTab);
      }
      setNavTab("entity");
      setEntityLoading(true);
      setEntityDetail(null);
      try {
        const detail = await getEntityDetail(kind, clean);
        setEntityDetail(detail);
      } catch (err) {
        showToast(`無法載入「${clean}」詳細資訊: ${String(err)}`, true);
      } finally {
        setEntityLoading(false);
      }
    },
    [navTab, showToast]
  );

  const appendRecommendations = useCallback(
    async (seedVideoId: string, autoPlayFirstNew = false): Promise<boolean> => {
      if (recInFlightRef.current || seedVideoId.startsWith("local-")) return false;
      recInFlightRef.current = true;
      setFetchingRecs(true);
      try {
        const recs = await getRecommendations(seedVideoId);
        const existingIds = new Set(queueRef.current.map((t) => t.videoId));
        let fresh = recs.filter(
          (r) => !existingIds.has(r.videoId) && !playedIdsRef.current.has(r.videoId)
        );
        if (fresh.length === 0) {
          fresh = recs.filter((r) => !existingIds.has(r.videoId));
        }
        const toAdd = fresh.slice(0, 12).map((t) => ({ ...t, isAutoRecommended: true }));
        if (toAdd.length === 0) {
          return false;
        }

        const startNewIndex = queueRef.current.length;
        const nextQueue = [...queueRef.current, ...toAdd];
        queueRef.current = nextQueue;
        setQueue(nextQueue);

        if (!toAdd[0].localFileUrl && !toAdd[0].localFilePath) {
          prefetchStream(toAdd[0].videoId, qualityRef.current).catch(() => {});
        }

        if (autoPlayFirstNew) {
          if (!shouldBlockAutoContinuation(sleepStateRef.current, Date.now())) {
            setTimeout(() => {
              void playIndexRef.current(startNewIndex, false, false, 0, false);
            }, 0);
          }
        } else {
          showToast(`✨ 已透過 YTMAPI 自動推薦加入 ${toAdd.length} 首相關歌曲`);
        }
        return true;
      } catch (err) {
        if (autoPlayFirstNew) {
          showToast(`無法載入相關推薦歌曲: ${String(err)}`, true);
        }
        return false;
      } finally {
        recInFlightRef.current = false;
        setFetchingRecs(false);
      }
    },
    [showToast]
  );

  const syncOsMediaSession = useCallback(
    (track: Track | null, playing: boolean, posSec: number, durSec: number) => {
      if (!track) return;
      const resolvedDur = durSec > 0 ? durSec : track.durationSeconds || 0;
      const safePos = Math.max(0, Number.isFinite(posSec) ? posSec : 0);

      updateMediaSession({
        title: track.title,
        artist: track.artist,
        album: track.album || "AetherMusic",
        coverUrl: track.thumbnailUrl || null,
        durationSecs: resolvedDur,
        positionSecs: safePos,
        isPlaying: playing,
      }).catch(() => {});

      syncAndroidMediaNotification({
        title: track.title,
        artist: track.artist,
        album: track.album || "AetherMusic",
        coverUrl: track.thumbnailUrl || null,
        durationSecs: resolvedDur,
        positionSecs: safePos,
        isPlaying: playing,
      });

      try {
        if ("mediaSession" in navigator) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: track.title,
            artist: track.artist,
            album: track.album || "AetherMusic",
            artwork: track.thumbnailUrl
              ? [{ src: track.thumbnailUrl, sizes: "512x512", type: "image/jpeg" }]
              : [],
          });
          navigator.mediaSession.playbackState = playing ? "playing" : "paused";
          if (resolvedDur > 0 && "setPositionState" in navigator.mediaSession) {
            navigator.mediaSession.setPositionState({
              duration: resolvedDur,
              playbackRate: 1.0,
              position: Math.min(safePos, resolvedDur),
            });
          }
        }
      } catch {
        // ignore unsupported browser mediaSession fields
      }
    },
    []
  );

  const loadMetadataAndLyrics = useCallback(async (track: Track, reqId: number) => {
    setLyricsOffset(lyricsOffsetsRef.current[track.videoId] ?? 0);

    if (track.localFileUrl || track.localFilePath || track.videoId.startsWith("local-")) {
      setSongDetail(null);
      setLyrics({
        videoId: track.videoId,
        syncedLines: [],
        plainText: `本機音檔播放中\n曲目：${track.title}\n藝人：${track.artist}`,
        source: "Local File",
        hasSynced: false,
      });
      setLyricsLoading(false);
      return;
    }

    setLyricsLoading(true);

    getSongDetail(track.videoId)
      .then((meta) => {
        if (playRequestIdRef.current !== reqId) return;
        setSongDetail(meta);
      })
      .catch(() => {});

    try {
      const lyr = await getLyrics(
        track.videoId,
        track.title,
        track.artist,
        track.durationSeconds,
        "auto"
      );
      if (playRequestIdRef.current !== reqId) return;
      setLyrics(lyr);
    } catch {
      if (playRequestIdRef.current !== reqId) return;
      setLyrics({
        videoId: track.videoId,
        syncedLines: [],
        plainText: "",
        source: "None",
        hasSynced: false,
      });
    } finally {
      if (playRequestIdRef.current === reqId) {
        setLyricsLoading(false);
      }
    }
  }, []);

  const cancelPendingCrossfade = useCallback(() => {
    if (crossfadeCleanupTimerRef.current !== null) {
      window.clearTimeout(crossfadeCleanupTimerRef.current);
      crossfadeCleanupTimerRef.current = null;
    }
    setCrossfadeActive(false);
  }, []);

  const resolveLocalTrackProxyUrl = useCallback(async (track: Track): Promise<string> => {
    if (track.localFileUrl) return track.localFileUrl;
    if (track.localFilePath) {
      let port = proxyPortRef.current;
      if (!port) {
        const st = await getEngineStatus();
        port = st.proxyPort;
        proxyPortRef.current = port;
      }
      if (port > 0) {
        return `http://127.0.0.1:${port}/local?path=${encodeURIComponent(track.localFilePath)}`;
      }
    }
    return "";
  }, []);

  const playQueueIndex = useCallback(
    async (
      idx: number,
      useCrossfade = false,
      skipAutoRec = false,
      resumeSeekSec = 0,
      initiatedByUser = true
    ) => {
      if (!initiatedByUser && shouldBlockAutoContinuation(sleepStateRef.current, Date.now())) {
        return;
      }
      if (initiatedByUser && sleepStateRef.current.stoppedBySleep) {
        const unlocked = clearSleepStopLock(sleepStateRef.current);
        sleepStateRef.current = unlocked;
        setSleepState(unlocked);
      }

      const targetQueue = queueRef.current;
      if (idx < 0 || idx >= targetQueue.length) return;
      const track = targetQueue[idx];

      cancelPendingCrossfade();

      // Flush accumulated listening seconds for previous track
      if (listenAccumSecRef.current >= 5 && currentIndexRef.current >= 0) {
        const prevTrack = queueRef.current[currentIndexRef.current];
        const secs = listenAccumSecRef.current;
        listenAccumSecRef.current = 0;
        if (prevTrack) {
          void recordListeningStatDb(prevTrack, secs, currentMonthKey())
            .then((stats) => setListeningStats(stats))
            .catch(() => {});
        }
      }

      const reqId = ++playRequestIdRef.current;
      streamErrorRetryRef.current = -1;
      crossfadeTriggeredReqRef.current = -1;
      cacheTriggeredReqRef.current = -1;
      gaplessPreloadedReqRef.current = -1;
      lastfmScrobbledReqRef.current = -1;
      trackStartTimestampRef.current = Math.floor(Date.now() / 1000);
      restoredSeekSecRef.current = 0;
      currentIndexRef.current = idx;
      setCurrentIndex(idx);
      setIsBuffering(true);
      setCurrentTime(resumeSeekSec > 0 ? resumeSeekSec : 0);
      setDuration(track.durationSeconds || 0);
      setLyrics(null);
      setSongDetail(null);

      playedIdsRef.current.add(track.videoId);
      setHistory((prev) => [track, ...prev.filter((t) => t.videoId !== track.videoId)].slice(0, 80));
      if (!track.videoId.startsWith("local-") || track.localFilePath) {
        recordPlayHistoryDb(track)
          .then((persisted) => {
            if (persisted.length > 0) setHistory(persisted);
          })
          .catch(() => {});
      }

      if (recordedTrackForStatRef.current !== `${track.videoId}-${idx}`) {
        recordedTrackForStatRef.current = `${track.videoId}-${idx}`;
        void recordListeningStatDb(track, 0, currentMonthKey())
          .then((stats) => setListeningStats(stats))
          .catch(() => {});
      }

      void loadMetadataAndLyrics(track, reqId);
      syncOsMediaSession(track, true, resumeSeekSec, track.durationSeconds || 0);

      const remaining = targetQueue.length - 1 - idx;
      if (
        !skipAutoRec &&
        autoRadioRef.current &&
        remaining <= 1 &&
        !track.localFileUrl &&
        !track.localFilePath &&
        !shouldBlockAutoContinuation(sleepStateRef.current, Date.now())
      ) {
        void appendRecommendations(track.videoId, false);
      } else if (
        idx + 1 < targetQueue.length &&
        !targetQueue[idx + 1].localFileUrl &&
        !targetQueue[idx + 1].localFilePath
      ) {
        prefetchStream(targetQueue[idx + 1].videoId, qualityRef.current).catch(() => {});
      }

      try {
        let playUrl = "";
        if (track.localFileUrl || track.localFilePath) {
          playUrl = await resolveLocalTrackProxyUrl(track);
          if (playRequestIdRef.current !== reqId) return;
          const ext = (track.localFilePath || track.album || "LOCAL").split(".").pop()?.toUpperCase() || "LOCAL";
          const isLosslessExt = ["FLAC", "WAV", "ALAC", "AIFF"].includes(ext);
          setStreamInfo({
            videoId: track.videoId,
            proxyUrl: playUrl,
            directUrl: playUrl,
            mimeType: isLosslessExt ? "audio/flac" : "audio/mpeg",
            acodec: ext,
            abr: isLosslessExt ? "無損原始位元率" : "本機檔案",
            sampleRate: "本機原檔",
            bitDepth: isLosslessExt ? "本機無損音訊" : "本機音訊",
            qualityLabel: isLosslessExt ? "本機無損音檔" : "本機音訊庫",
            engineUsed: track.localFilePath ? "local-proxy" : "local-file",
          });
        } else {
          const info = await getStreamUrl(track.videoId, qualityRef.current, false);
          if (playRequestIdRef.current !== reqId) return;
          setStreamInfo(info);
          playUrl = info.proxyUrl;
          logAndroidDiagnostic(
            "info",
            `Stream resolved video=${track.videoId} codec=${info.acodec} abr=${info.abr} engine=${info.engineUsed}`
          );
        }

        if (!initiatedByUser && shouldBlockAutoContinuation(sleepStateRef.current, Date.now())) {
          setIsBuffering(false);
          return;
        }

        await ensureAudioGraph();

        const preloaded = gaplessPreloadedUrlRef.current;
        const canUseGaplessDeck =
          !useCrossfade &&
          preloaded &&
          preloaded.videoId === track.videoId &&
          preloaded.url === playUrl;
        gaplessPreloadedUrlRef.current = null;

        const outgoingDeck = activeDeckRef.current;
        const incomingDeck =
          useCrossfade || canUseGaplessDeck ? getStandbyDeck() : outgoingDeck;
        const outAudio = outgoingDeck === "A" ? audioARef.current : audioBRef.current;
        const inAudio = incomingDeck === "A" ? audioARef.current : audioBRef.current;
        const outGain = outgoingDeck === "A" ? gainARef.current : gainBRef.current;
        const inGain = incomingDeck === "A" ? gainARef.current : gainBRef.current;

        if (!inAudio) return;

        // Hard cut / gapless switch: stop the other deck cleanly
        if (!useCrossfade) {
          const otherAudio = incomingDeck === "A" ? audioBRef.current : audioARef.current;
          const otherGain = incomingDeck === "A" ? gainBRef.current : gainARef.current;
          if (otherAudio) {
            otherAudio.pause();
            otherAudio.currentTime = 0;
          }
          if (audioCtxRef.current && inGain && otherGain) {
            const t = audioCtxRef.current.currentTime;
            inGain.gain.cancelScheduledValues(t);
            inGain.gain.setValueAtTime(1, t);
            otherGain.gain.cancelScheduledValues(t);
            otherGain.gain.setValueAtTime(0, t);
          }
        }

        activeDeckRef.current = incomingDeck;

        if (!canUseGaplessDeck || inAudio.src !== playUrl) {
          inAudio.src = playUrl;
        }
        inAudio.currentTime = 0;

        if (resumeSeekSec > 0) {
          const applySeek = () => {
            if (playRequestIdRef.current !== reqId) return;
            if (Number.isFinite(inAudio.duration) && resumeSeekSec < inAudio.duration) {
              inAudio.currentTime = resumeSeekSec;
            }
          };
          inAudio.addEventListener("loadedmetadata", applySeek, { once: true });
        }

        if (
          useCrossfade &&
          audioCtxRef.current &&
          audioGraphConnectedRef.current &&
          outGain &&
          inGain &&
          incomingDeck !== outgoingDeck
        ) {
          const fadeDur = Math.max(1.5, Math.min(12, crossfadeSecRef.current));
          const now = audioCtxRef.current.currentTime;

          inGain.gain.cancelScheduledValues(now);
          inGain.gain.setValueAtTime(0.001, now);
          inGain.gain.linearRampToValueAtTime(1, now + fadeDur);

          outGain.gain.cancelScheduledValues(now);
          outGain.gain.setValueAtTime(outGain.gain.value || 1, now);
          outGain.gain.linearRampToValueAtTime(0.001, now + fadeDur);

          setCrossfadeActive(true);

          await inAudio.play();
          if (playRequestIdRef.current !== reqId) return;
          setIsPlaying(true);
          setIsBuffering(false);
          syncOsMediaSession(track, true, inAudio.currentTime, inAudio.duration || track.durationSeconds);

          crossfadeCleanupTimerRef.current = window.setTimeout(() => {
            if (outAudio) {
              outAudio.pause();
              outAudio.currentTime = 0;
            }
            setCrossfadeActive(false);
          }, fadeDur * 1000 + 80);
        } else {
          if (audioCtxRef.current && inGain) {
            const now = audioCtxRef.current.currentTime;
            inGain.gain.cancelScheduledValues(now);
            inGain.gain.setValueAtTime(1, now);
          }
          await inAudio.play();
          if (playRequestIdRef.current !== reqId) return;
          setIsPlaying(true);
          setIsBuffering(false);
          syncOsMediaSession(track, true, inAudio.currentTime, inAudio.duration || track.durationSeconds);
        }

        // Last.fm Now Playing
        if (lastfmEnabled && lastfmApiKey && lastfmApiSecret && lastfmSessionKey) {
          lastfmNowPlaying({
            apiKey: lastfmApiKey,
            apiSecret: lastfmApiSecret,
            sessionKey: lastfmSessionKey,
            artist: track.artist,
            track: track.title,
            album: track.album || null,
            duration: track.durationSeconds > 0 ? track.durationSeconds : null,
          }).catch(() => {});
        }

        window.setTimeout(() => void refreshEngineStatus(), 4000);
      } catch (err) {
        if (playRequestIdRef.current !== reqId) return;
        logAndroidDiagnostic("error", `playQueueIndex failed (${track.videoId}): ${String(err)}`);
        setIsBuffering(false);
        setIsPlaying(false);
        syncOsMediaSession(track, false, 0, track.durationSeconds);
        showToast(`串流播放失敗 (${track.title}): ${String(err)}`, true);
      }
    },
    [
      appendRecommendations,
      cancelPendingCrossfade,
      ensureAudioGraph,
      getStandbyDeck,
      lastfmApiKey,
      lastfmApiSecret,
      lastfmEnabled,
      lastfmSessionKey,
      loadMetadataAndLyrics,
      refreshEngineStatus,
      resolveLocalTrackProxyUrl,
      showToast,
      syncOsMediaSession,
    ]
  );

  const playIndexRef = useRef(playQueueIndex);
  playIndexRef.current = playQueueIndex;

  const playSingleTrack = useCallback(
    (track: Track) => {
      const lead = { ...track, isAutoRecommended: false };
      const initialQueue = [lead];
      queueRef.current = initialQueue;
      setQueue(initialQueue);
      void playQueueIndex(0, false, true);

      if (!track.localFileUrl && !track.localFilePath && !track.videoId.startsWith("local-")) {
        const capturedReqId = playRequestIdRef.current;
        setFetchingRecs(true);
        getRecommendations(track.videoId)
          .then((recs) => {
            if (playRequestIdRef.current !== capturedReqId) return;
            const filtered = recs
              .filter((r) => r.videoId !== track.videoId)
              .slice(0, 15)
              .map((r) => ({ ...r, isAutoRecommended: true }));
            if (filtered.length > 0) {
              const nextQueue = [lead, ...filtered];
              queueRef.current = nextQueue;
              setQueue(nextQueue);
              prefetchStream(filtered[0].videoId, qualityRef.current).catch(() => {});
            }
          })
          .catch(() => {})
          .finally(() => {
            if (playRequestIdRef.current === capturedReqId) {
              setFetchingRecs(false);
            }
          });
      }
    },
    [playQueueIndex]
  );

  const playTrackFromList = useCallback(
    (track: Track, list?: Track[]) => {
      if (list && list.length > 0) {
        const foundIdx = list.findIndex((t) => t.videoId === track.videoId);
        const nextQueue = list.map((t) => ({ ...t, isAutoRecommended: false }));
        const targetIdx = foundIdx >= 0 ? foundIdx : 0;
        queueRef.current = nextQueue;
        setQueue(nextQueue);
        void playQueueIndex(targetIdx, false);
      } else {
        const existingIdx = queueRef.current.findIndex((t) => t.videoId === track.videoId);
        if (existingIdx >= 0) {
          void playQueueIndex(existingIdx, false);
          return;
        }
        const nextQueue = [...queueRef.current, { ...track, isAutoRecommended: false }];
        const targetIdx = nextQueue.length - 1;
        queueRef.current = nextQueue;
        setQueue(nextQueue);
        void playQueueIndex(targetIdx, false);
      }
    },
    [playQueueIndex]
  );

  const addTrackNext = useCallback(
    (track: Track) => {
      const cleanTrack = { ...track, isAutoRecommended: false };
      setQueue((prev) => {
        const filtered = prev.filter((t) => t.videoId !== cleanTrack.videoId);
        const curIdx = currentIndexRef.current;
        if (curIdx < 0 || curIdx >= filtered.length) {
          const next = [...filtered, cleanTrack];
          queueRef.current = next;
          return next;
        }
        const insertAt = Math.min(curIdx + 1, filtered.length);
        const next = [...filtered.slice(0, insertAt), cleanTrack, ...filtered.slice(insertAt)];
        queueRef.current = next;
        return next;
      });
      if (!cleanTrack.localFileUrl && !cleanTrack.localFilePath) {
        prefetchStream(cleanTrack.videoId, qualityRef.current).catch(() => {});
      }
      showToast(`已排入下一首播放: ${cleanTrack.title}`);
    },
    [showToast]
  );

  const addTrackToQueue = useCallback(
    (track: Track) => {
      const cleanTrack = { ...track, isAutoRecommended: false };
      let added = false;
      setQueue((prev) => {
        if (prev.some((t) => t.videoId === cleanTrack.videoId)) {
          return prev;
        }
        added = true;
        const next = [...prev, cleanTrack];
        queueRef.current = next;
        return next;
      });
      if (added) {
        showToast(`已加入佇列: ${cleanTrack.title}`);
      } else {
        showToast(`歌曲已在佇列中: ${cleanTrack.title}`);
      }
    },
    [showToast]
  );

  const removeFromQueue = useCallback((idx: number) => {
    setQueue((prev) => {
      if (idx < 0 || idx >= prev.length) return prev;
      const next = [...prev.slice(0, idx), ...prev.slice(idx + 1)];
      queueRef.current = next;

      const cur = currentIndexRef.current;
      if (idx < cur) {
        currentIndexRef.current = cur - 1;
        setCurrentIndex(cur - 1);
      } else if (idx === cur) {
        if (next.length === 0) {
          currentIndexRef.current = -1;
          setCurrentIndex(-1);
          setIsPlaying(false);
          if (audioARef.current) {
            audioARef.current.pause();
            audioARef.current.src = "";
          }
          if (audioBRef.current) {
            audioBRef.current.pause();
            audioBRef.current.src = "";
          }
        } else {
          const nextIdx = Math.min(idx, next.length - 1);
          setTimeout(() => void playIndexRef.current(nextIdx, false), 0);
        }
      }
      return next;
    });
  }, []);

  const clearUpcomingQueue = useCallback(() => {
    const cur = currentIndexRef.current;
    const q = queueRef.current;
    if (cur >= 0 && cur < q.length) {
      const kept = [q[cur]];
      queueRef.current = kept;
      setQueue(kept);
      currentIndexRef.current = 0;
      setCurrentIndex(0);
    } else {
      queueRef.current = [];
      setQueue([]);
      currentIndexRef.current = -1;
      setCurrentIndex(-1);
    }
    showToast("已清空待播佇列");
  }, [showToast]);

  const toggleFavorite = useCallback((track: Track) => {
    setFavorites((prev) => {
      const exists = prev.some((t) => t.videoId === track.videoId);
      if (exists) {
        return prev.filter((t) => t.videoId !== track.videoId);
      }
      return [{ ...track, isAutoRecommended: false }, ...prev];
    });
    toggleFavoriteDb(track)
      .then((persisted) => {
        setFavorites(persisted);
      })
      .catch(() => {});
  }, []);

  // Custom Playlist CRUD & Dedup Helpers
  const commitPlaylists = useCallback((next: CustomPlaylist[]) => {
    setPlaylists(next);
    void savePlaylistsDb(next).catch(() => {});
  }, []);

  const handleCreatePlaylist = useCallback(
    (nameInput?: string, initialTracks: Track[] = []) => {
      const cleanName = (nameInput ?? newPlaylistName).trim();
      if (!cleanName) {
        showToast("請輸入歌單名稱", true);
        return;
      }
      const created: CustomPlaylist = {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        coverUrl: initialTracks[0]?.thumbnailUrl || null,
        createdAtMs: Date.now(),
        tracks: initialTracks,
      };
      const next = [created, ...playlists];
      commitPlaylists(next);
      setSelectedPlaylistId(created.id);
      if (!nameInput) setNewPlaylistName("");
      showToast(`✅ 已建立歌單「${cleanName}」`);
    },
    [commitPlaylists, newPlaylistName, playlists, showToast]
  );

  const handleAddTrackToPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      if (target.tracks.some((t) => t.videoId === track.videoId)) {
        showToast(`「${track.title}」已在歌單「${target.name}」中（偵測重複，已略過）`);
        return;
      }
      const clean = { ...track, isAutoRecommended: false };
      const next = playlists.map((p) =>
        p.id === playlistId
          ? {
              ...p,
              coverUrl: p.coverUrl || clean.thumbnailUrl || null,
              tracks: [...p.tracks, clean],
            }
          : p
      );
      commitPlaylists(next);
      showToast(`已加入歌單「${target.name}」: ${track.title}`);
    },
    [commitPlaylists, playlists, showToast]
  );

  const handleDeduplicatePlaylist = useCallback(
    (playlistId: string) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      const seen = new Set<string>();
      const unique: Track[] = [];
      for (const t of target.tracks) {
        const key = `${t.videoId}::${t.title.toLowerCase()}`;
        if (!seen.has(t.videoId) && !seen.has(key)) {
          seen.add(t.videoId);
          seen.add(key);
          unique.push(t);
        }
      }
      const removed = target.tracks.length - unique.length;
      if (removed === 0) {
        showToast("此歌單沒有重複歌曲");
        return;
      }
      const next = playlists.map((p) => (p.id === playlistId ? { ...p, tracks: unique } : p));
      commitPlaylists(next);
      showToast(`🧹 已一鍵移除 ${removed} 首重複歌曲`);
    },
    [commitPlaylists, playlists, showToast]
  );

  const handleImportPlaylistUrl = useCallback(async () => {
    const raw = importPlaylistUrl.trim();
    if (!raw) return;
    setImportingPlaylist(true);
    try {
      const [title, tracks] = await importYoutubePlaylist(raw);
      handleCreatePlaylist(title, tracks);
      setImportPlaylistUrl("");
      showToast(`✨ 已匯入播放清單「${title}」（共 ${tracks.length} 首）`);
    } catch (err) {
      showToast(`匯入播放清單失敗: ${String(err)}`, true);
    } finally {
      setImportingPlaylist(false);
    }
  }, [handleCreatePlaylist, importPlaylistUrl, showToast]);

  const handleImportLocalPlaylistFile = useCallback(
    async (files: FileList | null) => {
      const file = files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const baseName = file.name.replace(/\.(json|m3u8?)$/i, "") || "匯入歌單";
        const isJson = file.name.toLowerCase().endsWith(".json") || text.trim().startsWith("{") || text.trim().startsWith("[");
        if (isJson) {
          const parsed = JSON.parse(text) as
            | CustomPlaylist
            | { name?: string; tracks?: Track[] }
            | Track[];
          const rawTracks = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed.tracks)
              ? parsed.tracks
              : [];
          const validTracks: Track[] = rawTracks
            .filter((t) => t && typeof t.videoId === "string" && typeof t.title === "string")
            .map((t) => ({
              videoId: t.videoId,
              title: t.title,
              artist: t.artist || "未知藝人",
              album: t.album || "",
              durationText: t.durationText || "0:00",
              durationSeconds: Number(t.durationSeconds) || 0,
              thumbnailUrl: t.thumbnailUrl || "",
              isAutoRecommended: false,
              localFilePath: t.localFilePath ?? null,
              replayGainDb: t.replayGainDb ?? null,
              trackNumber: t.trackNumber ?? null,
              year: t.year ?? null,
            }));
          if (validTracks.length === 0) {
            showToast("JSON 檔案中沒有可匯入的曲目", true);
            return;
          }
          const name = !Array.isArray(parsed) && parsed.name ? parsed.name : baseName;
          handleCreatePlaylist(name, validTracks);
          showToast(`✅ 已匯入 JSON 歌單「${name}」（${validTracks.length} 首）`);
          return;
        }

        // Parse M3U / M3U8 playlist
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const imported: Track[] = [];
        let pendingMeta: { duration: number; artist: string; title: string } | null = null;
        for (const line of lines) {
          if (line.startsWith("#EXTINF:")) {
            const rest = line.slice(8);
            const commaIdx = rest.indexOf(",");
            const durSec = commaIdx > 0 ? Math.max(0, Number.parseInt(rest.slice(0, commaIdx), 10) || 0) : 0;
            const label = commaIdx >= 0 ? rest.slice(commaIdx + 1).trim() : "";
            const sepIdx = label.indexOf(" - ");
            pendingMeta = {
              duration: durSec,
              artist: sepIdx > 0 ? label.slice(0, sepIdx).trim() : "匯入曲目",
              title: sepIdx > 0 ? label.slice(sepIdx + 3).trim() : label || "未命名曲目",
            };
          } else if (!line.startsWith("#")) {
            const ytMatch = /(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(line);
            const meta = pendingMeta;
            pendingMeta = null;
            if (ytMatch) {
              const vid = ytMatch[1];
              imported.push({
                videoId: vid,
                title: meta?.title || vid,
                artist: meta?.artist || "YouTube Music",
                album: "",
                durationText: meta?.duration ? formatTime(meta.duration) : "0:00",
                durationSeconds: meta?.duration || 0,
                thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
                isAutoRecommended: false,
              });
            } else {
              const fileName = line.split(/[\\/]/).pop() || line;
              imported.push({
                videoId: `local-m3u-${Date.now()}-${imported.length}`,
                title: meta?.title || fileName.replace(/\.[^.]+$/, ""),
                artist: meta?.artist || "本機檔案",
                album: "M3U 匯入",
                durationText: meta?.duration ? formatTime(meta.duration) : "Local",
                durationSeconds: meta?.duration || 0,
                thumbnailUrl: "",
                isAutoRecommended: false,
                localFilePath: line,
              });
            }
          }
        }
        if (imported.length === 0) {
          showToast("M3U 檔案中沒有可匯入的曲目", true);
          return;
        }
        handleCreatePlaylist(baseName, imported);
        showToast(`✅ 已匯入 M3U 歌單「${baseName}」（${imported.length} 首）`);
      } catch (err) {
        showToast(`匯入歌單檔案失敗: ${String(err)}`, true);
      }
    },
    [handleCreatePlaylist, showToast]
  );

  const handleScanLocalLibrary = useCallback(
    async (customPath?: string) => {
      setScanningLocal(true);
      try {
        const [resolvedPath, tracks] = await scanLocalMusic(
          customPath !== undefined ? customPath : localFolderPath || undefined
        );
        setLocalFolderPath(resolvedPath);
        setLocalTracks(tracks);
        setSelectedLocalAlbum(null);
        showToast(`🎵 掃描完成：在「${resolvedPath}」找到 ${tracks.length} 首本機音檔`);
      } catch (err) {
        showToast(`掃描本機音樂資料夾失敗: ${String(err)}`, true);
      } finally {
        setScanningLocal(false);
      }
    },
    [localFolderPath, showToast]
  );

  const handleDownloadTrack = useCallback(
    async (track: Track) => {
      if (track.localFileUrl || track.localFilePath || track.videoId.startsWith("local-")) {
        showToast("此為本機音檔，無需下載");
        return;
      }
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.add(track.videoId);
        return next;
      });
      showToast(`正在下載離線音檔並封裝封面與標籤: ${track.title}...`);
      try {
        const res = await downloadTrack(track, qualityRef.current);
        showToast(`✅ 已離線儲存 (${res.format}): ${res.filePath}`);
        void refreshEngineStatus();
      } catch (err) {
        showToast(`離線下載失敗 (${track.title}): ${String(err)}`, true);
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.videoId);
          return next;
        });
      }
    },
    [refreshEngineStatus, showToast]
  );

  const handleNext = useCallback(
    async (allowCrossfade = false, initiatedByUser = true) => {
      if (!initiatedByUser && shouldBlockAutoContinuation(sleepStateRef.current, Date.now())) {
        setIsPlaying(false);
        return;
      }

      const q = queueRef.current;
      const cur = currentIndexRef.current;
      if (q.length === 0) return;

      if (shuffleRef.current && q.length > 1) {
        let rand = Math.floor(Math.random() * q.length);
        if (rand === cur) {
          rand = (cur + 1) % q.length;
        }
        await playQueueIndex(rand, allowCrossfade, false, 0, initiatedByUser);
        return;
      }

      if (cur + 1 < q.length) {
        await playQueueIndex(cur + 1, allowCrossfade, false, 0, initiatedByUser);
        return;
      }

      if (
        autoRadioRef.current &&
        cur >= 0 &&
        q[cur] &&
        !q[cur].localFileUrl &&
        !q[cur].localFilePath &&
        (initiatedByUser || !shouldBlockAutoContinuation(sleepStateRef.current, Date.now()))
      ) {
        showToast("佇列已播完，正在為您自動推薦相關音樂...");
        const added = await appendRecommendations(q[cur].videoId, true);
        if (added) return;
      }

      if (repeatModeRef.current === "all") {
        await playQueueIndex(0, allowCrossfade, false, 0, initiatedByUser);
      } else {
        setIsPlaying(false);
        if (cur >= 0 && q[cur]) {
          syncOsMediaSession(q[cur], false, 0, q[cur].durationSeconds);
        }
      }
    },
    [appendRecommendations, playQueueIndex, showToast, syncOsMediaSession]
  );

  const handlePrev = useCallback(() => {
    const audio = getActiveAudio();
    if (audio && audio.currentTime > 4) {
      audio.currentTime = 0;
      setCurrentTime(0);
      if (currentTrack) {
        syncOsMediaSession(
          currentTrack,
          !audio.paused,
          0,
          audio.duration || currentTrack.durationSeconds
        );
      }
      return;
    }
    const q = queueRef.current;
    const cur = currentIndexRef.current;
    if (q.length === 0) return;
    if (cur > 0) {
      void playQueueIndex(cur - 1, false, false, 0, true);
    } else if (repeatModeRef.current === "all") {
      void playQueueIndex(q.length - 1, false, false, 0, true);
    }
  }, [currentTrack, getActiveAudio, playQueueIndex, syncOsMediaSession]);

  const togglePlayPause = useCallback(async () => {
    const audio = getActiveAudio();
    if (!audio) return;
    if (!currentTrack) {
      if (queueRef.current.length > 0) {
        await playQueueIndex(0, false, false, 0, true);
      }
      return;
    }
    if (!audio.src || audio.src === window.location.href) {
      if (currentIndexRef.current >= 0) {
        const resumePos = restoredSeekSecRef.current > 0 ? restoredSeekSecRef.current : 0;
        await playQueueIndex(currentIndexRef.current, false, true, resumePos, true);
      }
      return;
    }
    if (audio.paused) {
      if (sleepStateRef.current.stoppedBySleep) {
        const unlocked = clearSleepStopLock(sleepStateRef.current);
        sleepStateRef.current = unlocked;
        setSleepState(unlocked);
      }
      await ensureAudioGraph();
      try {
        await audio.play();
        setIsPlaying(true);
        syncOsMediaSession(
          currentTrack,
          true,
          audio.currentTime,
          audio.duration || currentTrack.durationSeconds
        );
      } catch (err) {
        logAndroidDiagnostic("warn", `togglePlayPause audio.play failed: ${String(err)}`);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
      syncOsMediaSession(
        currentTrack,
        false,
        audio.currentTime,
        audio.duration || currentTrack.durationSeconds
      );
    }
  }, [currentTrack, ensureAudioGraph, getActiveAudio, playQueueIndex, syncOsMediaSession]);

  const maybeTriggerCacheForAudio = useCallback(
    (deck: "A" | "B", audioEl: HTMLAudioElement) => {
      if (deck !== activeDeckRef.current) return;
      if (cacheTriggeredReqRef.current === playRequestIdRef.current) return;
      const track = queueRef.current[currentIndexRef.current];
      if (!track || track.localFileUrl || track.localFilePath || track.videoId.startsWith("local-")) {
        return;
      }
      const dur = audioEl.duration;
      if (!Number.isFinite(dur) || dur <= 0) return;

      const playedRatio = audioEl.currentTime / dur;
      let maxBuffered = 0;
      for (let i = 0; i < audioEl.buffered.length; i++) {
        const end = audioEl.buffered.end(i);
        if (end > maxBuffered) maxBuffered = end;
      }
      const bufferedRatio = maxBuffered / dur;

      if (playedRatio >= 0.8 || bufferedRatio >= 0.8) {
        cacheTriggeredReqRef.current = playRequestIdRef.current;
        triggerAudioCache(track.videoId, qualityRef.current)
          .then((cachedNow) => {
            if (cachedNow) void refreshEngineStatus();
          })
          .catch(() => {});
      }
    },
    [refreshEngineStatus]
  );

  const handleTrackEnded = useCallback(
    async (deck: "A" | "B") => {
      if (deck !== activeDeckRef.current) return;
      const finishedTrack = queueRef.current[currentIndexRef.current];
      if (
        finishedTrack &&
        !finishedTrack.localFileUrl &&
        !finishedTrack.localFilePath &&
        !finishedTrack.videoId.startsWith("local-") &&
        cacheTriggeredReqRef.current !== playRequestIdRef.current
      ) {
        cacheTriggeredReqRef.current = playRequestIdRef.current;
        triggerAudioCache(finishedTrack.videoId, qualityRef.current)
          .then((cachedNow) => {
            if (cachedNow) void refreshEngineStatus();
          })
          .catch(() => {});
      }

      // Check Sleep Timer FIRST (overrides repeat-one, auto-next, and auto-radio)
      const sleepEndEval = evaluateSleepOnTrackEnd(sleepStateRef.current, Date.now());
      if (sleepEndEval.shouldStop) {
        stopForSleepTimer("🌙 已播完當前歌曲並為您停止播放");
        return;
      }

      if (repeatModeRef.current === "one") {
        const audio = getActiveAudio();
        if (audio) {
          audio.currentTime = 0;
          await audio.play().catch(() => {});
          setIsPlaying(true);
          if (finishedTrack) {
            syncOsMediaSession(
              finishedTrack,
              true,
              0,
              audio.duration || finishedTrack.durationSeconds
            );
          }
        }
        return;
      }
      await handleNext(false, false);
    },
    [getActiveAudio, handleNext, refreshEngineStatus, stopForSleepTimer, syncOsMediaSession]
  );

  const maybePreloadGaplessNext = useCallback(async () => {
    if (shouldBlockAutoContinuation(sleepStateRef.current, Date.now())) return;
    if (gaplessPreloadedReqRef.current === playRequestIdRef.current) return;
    const q = queueRef.current;
    const idx = currentIndexRef.current;
    const nextIdx =
      idx + 1 < q.length ? idx + 1 : repeatModeRef.current === "all" && q.length > 0 ? 0 : -1;
    if (nextIdx < 0 || nextIdx === idx) return;

    const upcoming = q[nextIdx];
    if (!upcoming) return;

    gaplessPreloadedReqRef.current = playRequestIdRef.current;
    const capturedReq = playRequestIdRef.current;
    try {
      const url =
        upcoming.localFileUrl || upcoming.localFilePath
          ? await resolveLocalTrackProxyUrl(upcoming)
          : (await getStreamUrl(upcoming.videoId, qualityRef.current, false)).proxyUrl;

      if (!url || playRequestIdRef.current !== capturedReq) return;
      const standbyDeck = getStandbyDeck();
      const standbyEl = standbyDeck === "A" ? audioARef.current : audioBRef.current;
      if (!standbyEl) return;
      standbyEl.src = url;
      standbyEl.load();
      gaplessPreloadedUrlRef.current = {
        videoId: upcoming.videoId,
        url,
        deck: standbyDeck,
      };
    } catch {
      // fallback gracefully on ended
    }
  }, [getStandbyDeck, resolveLocalTrackProxyUrl]);

  const handleTimeUpdateForDeck = useCallback(
    (deck: "A" | "B", audioEl: HTMLAudioElement) => {
      if (deck !== activeDeckRef.current) return;
      const nowMs = Date.now();

      // Re-check timestamp-based sleep timer on every timeupdate tick too
      if (sleepStateRef.current.mode === "timer") {
        const tick = evaluateSleepTimerTick(sleepStateRef.current, nowMs);
        if (tick.shouldStop) {
          stopForSleepTimer("⏰ 睡眠定時器時間到，已停止播放並阻擋自動續播");
          return;
        }
      }

      const curTime = audioEl.currentTime;
      const dur = audioEl.duration;
      setCurrentTime(curTime);
      maybeTriggerCacheForAudio(deck, audioEl);

      // Last.fm Scrobble trigger (tracks >= 30s, played >= min(240s, 50% duration))
      if (
        lastfmEnabled &&
        lastfmApiKey &&
        lastfmApiSecret &&
        lastfmSessionKey &&
        lastfmScrobbledReqRef.current !== playRequestIdRef.current &&
        Number.isFinite(dur) &&
        dur >= 30 &&
        curTime >= Math.min(240, dur * 0.5)
      ) {
        const track = queueRef.current[currentIndexRef.current];
        if (track) {
          lastfmScrobbledReqRef.current = playRequestIdRef.current;
          lastfmScrobble({
            apiKey: lastfmApiKey,
            apiSecret: lastfmApiSecret,
            sessionKey: lastfmSessionKey,
            artist: track.artist,
            track: track.title,
            album: track.album || null,
            timestamp: trackStartTimestampRef.current || Math.floor(nowMs / 1000),
          }).catch(() => {});
        }
      }

      if (nowMs - lastSmtcSyncAtRef.current >= 4000) {
        lastSmtcSyncAtRef.current = nowMs;
        const track = queueRef.current[currentIndexRef.current];
        if (track) {
          syncOsMediaSession(
            track,
            !audioEl.paused,
            curTime,
            Number.isFinite(dur) ? dur : track.durationSeconds
          );
        }
      }

      // Block gapless preload & crossfade whenever sleep timer is armed for end-of-track or expired
      if (shouldBlockAutoContinuation(sleepStateRef.current, nowMs)) {
        return;
      }

      const effectiveFade = crossfadeSecRef.current;

      if (effectiveFade === 0 && Number.isFinite(dur) && dur > 8 && dur - curTime <= 10) {
        void maybePreloadGaplessNext();
      }

      if (
        effectiveFade > 0 &&
        Number.isFinite(dur) &&
        dur > effectiveFade + 5 &&
        repeatModeRef.current !== "one"
      ) {
        const remaining = dur - curTime;
        if (
          remaining <= effectiveFade &&
          remaining > 0.4 &&
          crossfadeTriggeredReqRef.current !== playRequestIdRef.current
        ) {
          const q = queueRef.current;
          const idx = currentIndexRef.current;
          if (idx + 1 < q.length) {
            crossfadeTriggeredReqRef.current = playRequestIdRef.current;
            void playQueueIndex(idx + 1, true, false, 0, false);
          }
        }
      }
    },
    [
      lastfmApiKey,
      lastfmApiSecret,
      lastfmEnabled,
      lastfmSessionKey,
      maybePreloadGaplessNext,
      maybeTriggerCacheForAudio,
      playQueueIndex,
      stopForSleepTimer,
      syncOsMediaSession,
    ]
  );

  // Stall watchdog: Android WebView can sit in waiting/stalled forever when
  // the upstream stream stalls (no error event), leaving silent playback.
  // Poll the active deck; on a sustained stall, reload the stream through
  // the local proxy and seek back to the stall position. Bounded attempts
  // with backoff (see utils/stallWatchdog); never fires under the sleep
  // stop lock, while paused, or for local files.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const audio = getActiveAudio();
      const track = queueRef.current[currentIndexRef.current];
      if (!audio || !track) return;
      const isStreamTrack =
        !track.localFileUrl && !track.localFilePath && !track.videoId.startsWith("local-");
      const { state, shouldReload } = evaluateStallTick(stallWatchdogRef.current, {
        reqId: playRequestIdRef.current,
        nowMs: Date.now(),
        currentTimeSec: audio.currentTime || 0,
        isPlaying: !audio.paused && !audio.ended,
        stoppedBySleep: sleepStateRef.current.stoppedBySleep,
        isStreamTrack,
      });
      stallWatchdogRef.current = state;
      if (!shouldReload || stallReloadInFlightRef.current) return;

      const reqId = playRequestIdRef.current;
      const resumeAtSec = audio.currentTime || 0;
      stallReloadInFlightRef.current = true;
      setIsBuffering(true);
      logAndroidDiagnostic(
        "warn",
        `Stall watchdog reload #${state.attempts} for ${track.videoId} at ${resumeAtSec.toFixed(1)}s`,
      );
      void getStreamUrl(track.videoId, qualityRef.current, true)
        .then(async (freshInfo) => {
          if (playRequestIdRef.current !== reqId) return;
          if (sleepStateRef.current.stoppedBySleep) return;
          setStreamInfo(freshInfo);
          await ensureAudioGraph();
          const el = getActiveAudio();
          if (!el || playRequestIdRef.current !== reqId) return;
          el.src = freshInfo.proxyUrl;
          const seekBack = () => {
            try {
              if (resumeAtSec > 0) el.currentTime = resumeAtSec;
            } catch {
              // seek may fail before metadata; playback from start beats silence
            }
          };
          el.addEventListener("loadedmetadata", seekBack, { once: true });
          await el.play();
          seekBack();
          setIsPlaying(true);
          setIsBuffering(false);
        })
        .catch((err) => {
          logAndroidDiagnostic("error", `Stall watchdog reload failed (${track.videoId}): ${String(err)}`);
          if (playRequestIdRef.current === reqId) setIsBuffering(false);
        })
        .finally(() => {
          stallReloadInFlightRef.current = false;
        });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [ensureAudioGraph, getActiveAudio]);

  const handleImportLocalLossless = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const imported: Track[] = Array.from(files).map((file, idx) => {
        const cleanName = file.name.replace(/\.[^.]+$/, "");
        return {
          videoId: `local-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          title: cleanName,
          artist: "本機無損音檔",
          album: file.name.split(".").pop()?.toUpperCase() || "LOSSLESS",
          durationText: "Local",
          durationSeconds: 0,
          thumbnailUrl: currentTrack?.thumbnailUrl || "",
          isAutoRecommended: false,
          localFileUrl: URL.createObjectURL(file),
          isLosslessLocal: true,
        };
      });

      const startIdx = queueRef.current.length;
      const nextQueue = [...queueRef.current, ...imported];
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      showToast(`已匯入 ${imported.length} 首本機無損音檔`);
      void playQueueIndex(startIdx, false);
    },
    [currentTrack?.thumbnailUrl, playQueueIndex, showToast]
  );

  const handleSearchSubmit = useCallback(
    async (e?: React.FormEvent, overrideQuery?: string, overrideFilter?: SearchFilter) => {
      if (e) e.preventDefault();
      const q = (overrideQuery ?? searchQuery).trim();
      const f = overrideFilter ?? searchFilter;
      if (!q) return;

      setNavTab("search");
      setSearchLoading(true);
      setSearchSuggestions([]);
      setSearchHistory((prev) => {
        const next = [q, ...prev.filter((item) => item !== q)].slice(0, 14);
        void saveSearchHistoryDb(next).catch(() => {});
        return next;
      });

      try {
        const res = await searchMusic(q, f);
        setSearchResults(res);
      } catch (err) {
        showToast(`搜尋失敗: ${String(err)}`, true);
      } finally {
        setSearchLoading(false);
      }
    },
    [searchFilter, searchQuery, showToast]
  );

  const seekTo = useCallback(
    (sec: number) => {
      const audio = getActiveAudio();
      if (!audio) return;
      const clamped = Math.max(0, Math.min(sec, audio.duration || sec));
      audio.currentTime = clamped;
      setCurrentTime(clamped);
      if (currentTrack) {
        syncOsMediaSession(
          currentTrack,
          isPlaying,
          clamped,
          audio.duration || currentTrack.durationSeconds
        );
      }
    },
    [currentTrack, getActiveAudio, isPlaying, syncOsMediaSession]
  );

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => (prev === "off" ? "all" : prev === "all" ? "one" : "off"));
  }, []);

  const updateLyricOffsetForCurrent = useCallback(
    (nextOffset: number) => {
      setLyricsOffset(nextOffset);
      if (currentTrack) {
        setLyricsOffsetsMap((prev) => {
          const updated = { ...prev };
          if (Math.abs(nextOffset) < 0.01) delete updated[currentTrack.videoId];
          else updated[currentTrack.videoId] = nextOffset;
          return updated;
        });
        void saveLyricsOffsetDb(currentTrack.videoId, nextOffset).catch(() => {});
      }
    },
    [currentTrack]
  );

  const togglePlayPauseRef = useRef(togglePlayPause);
  togglePlayPauseRef.current = togglePlayPause;
  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;
  const handlePrevRef = useRef(handlePrev);
  handlePrevRef.current = handlePrev;
  const seekToRef = useRef(seekTo);
  seekToRef.current = seekTo;
  const persistSnapshotRef = useRef(persistSnapshot);
  persistSnapshotRef.current = persistSnapshot;
  const toggleMiniModeRef = useRef(toggleMiniMode);
  toggleMiniModeRef.current = toggleMiniMode;

  // Keyboard & global shortcut combinations (Ctrl/Cmd+Alt+Space / Left / Right / M + Media Keys)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "MediaTrackNext") {
        e.preventDefault();
        void handleNextRef.current(false);
        return;
      }
      if (e.key === "MediaTrackPrevious") {
        e.preventDefault();
        handlePrevRef.current();
        return;
      }
      if (e.key === "MediaPlayPause") {
        e.preventDefault();
        void togglePlayPauseRef.current();
        return;
      }
      if (e.key === "MediaStop") {
        e.preventDefault();
        const audio = getActiveAudio();
        if (audio) audio.pause();
        setIsPlaying(false);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.altKey) {
        if (e.code === "Space") {
          e.preventDefault();
          void togglePlayPauseRef.current();
          return;
        }
        if (e.code === "ArrowRight") {
          e.preventDefault();
          void handleNextRef.current(crossfadeSecRef.current > 0);
          return;
        }
        if (e.code === "ArrowLeft") {
          e.preventDefault();
          handlePrevRef.current();
          return;
        }
        if (e.code === "KeyM") {
          e.preventDefault();
          void toggleMiniModeRef.current();
          return;
        }
      }

      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      if (e.code === "Space") {
        e.preventDefault();
        void togglePlayPause();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        seekTo(currentTime + 5);
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        seekTo(currentTime - 5);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentTime, getActiveAudio, seekTo, togglePlayPause]);

  // OS Media Controls (Windows SMTC / macOS Now Playing / Linux MPRIS / Chromium MediaSession)
  useEffect(() => {
    try {
      if ("mediaSession" in navigator) {
        const ms = navigator.mediaSession;
        ms.setActionHandler("play", () => {
          const audio = getActiveAudio();
          if (!audio || audio.paused) {
            void togglePlayPauseRef.current();
          }
        });
        ms.setActionHandler("pause", () => {
          const audio = getActiveAudio();
          if (audio && !audio.paused) {
            void togglePlayPauseRef.current();
          }
        });
        ms.setActionHandler("previoustrack", () => handlePrevRef.current());
        ms.setActionHandler("nexttrack", () => void handleNextRef.current(false));
        ms.setActionHandler("seekto", (details) => {
          if (typeof details.seekTime === "number") {
            seekToRef.current(details.seekTime);
          }
        });
        ms.setActionHandler("seekbackward", (details) => {
          const cur = getActiveAudio()?.currentTime ?? 0;
          seekToRef.current(cur - (details.seekOffset || 10));
        });
        ms.setActionHandler("seekforward", (details) => {
          const cur = getActiveAudio()?.currentTime ?? 0;
          seekToRef.current(cur + (details.seekOffset || 10));
        });
      }
    } catch {
      // ignore unsupported MediaSession action handlers
    }

    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    void (async () => {
      try {
        if (cancelled) return;
        const u1 = await listen<string>("smtc-action", (event) => {
          const action = event.payload;
          const audio = getActiveAudio();
          if (action === "play") {
            if (!audio || audio.paused) void togglePlayPauseRef.current();
          } else if (action === "pause" || action === "stop") {
            if (audio && !audio.paused) void togglePlayPauseRef.current();
          } else if (action === "toggle") {
            void togglePlayPauseRef.current();
          } else if (action === "next") {
            void handleNextRef.current(crossfadeSecRef.current > 0);
          } else if (action === "prev") {
            handlePrevRef.current();
          }
        });
        const u2 = await listen<number>("smtc-seek", (event) => {
          if (typeof event.payload === "number") {
            seekToRef.current(event.payload);
          }
        });
        const u3 = await listen<number>("smtc-seek-relative", (event) => {
          if (typeof event.payload === "number") {
            const cur = getActiveAudio()?.currentTime ?? 0;
            seekToRef.current(cur + event.payload);
          }
        });
        const u4 = await listen("app-will-close", () => {
          persistSnapshotRef.current();
        });
        if (cancelled) {
          u1();
          u2();
          u3();
          u4();
        } else {
          unlisteners.push(u1, u2, u3, u4);
        }
      } catch {
        // non-Tauri browser preview environment
      }
    })();

    const unregisterAndroidMedia = registerAndroidMediaActionHandler((action, value) => {
      const audio = getActiveAudio();
      if (action === "play") {
        if (!audio || audio.paused) void togglePlayPauseRef.current();
      } else if (action === "pause") {
        if (audio && !audio.paused) void togglePlayPauseRef.current();
      } else if (action === "stop") {
        if (audio && !audio.paused) void togglePlayPauseRef.current();
        stopAndroidMediaNotification();
      } else if (action === "toggle") {
        void togglePlayPauseRef.current();
      } else if (action === "next") {
        void handleNextRef.current(crossfadeSecRef.current > 0);
      } else if (action === "prev") {
        handlePrevRef.current();
      } else if (action === "seek" && typeof value === "number" && Number.isFinite(value)) {
        seekToRef.current(value);
      } else if (action === "duck") {
        if (audio) audio.volume = Math.max(0.15, volumeRef.current * 0.28);
      } else if (action === "unduck") {
        if (audio) audio.volume = mutedRef.current ? 0 : volumeRef.current;
      }
    });

    return () => {
      cancelled = true;
      unregisterAndroidMedia();
      for (const unlisten of unlisteners) unlisten();
    };
  }, [getActiveAudio]);

  // Android hardware/gesture back button navigation
  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (sleepMenuOpen) {
        setSleepMenuOpen(false);
        return true;
      }
      if (navTab !== "home") {
        setNavTab("home");
        return true;
      }
      return false;
    });
  }, [navTab, sleepMenuOpen]);

  // Compute active lyric line index
  const activeLyricIndex = useMemo(() => {
    if (!lyrics?.hasSynced || lyrics.syncedLines.length === 0) return -1;
    const adjustedMs = (currentTime + lyricsOffset) * 1000;
    let active = -1;
    for (let i = 0; i < lyrics.syncedLines.length; i++) {
      if (lyrics.syncedLines[i].timeMs <= adjustedMs) {
        active = i;
      } else {
        break;
      }
    }
    return active;
  }, [currentTime, lyrics, lyricsOffset]);

  const currentLyricText = useMemo(() => {
    if (lyrics?.hasSynced && activeLyricIndex >= 0 && lyrics.syncedLines[activeLyricIndex]) {
      return lyrics.syncedLines[activeLyricIndex].text;
    }
    return "";
  }, [activeLyricIndex, lyrics]);

  const nextLyricText = useMemo(() => {
    if (lyrics?.hasSynced && activeLyricIndex >= 0 && lyrics.syncedLines[activeLyricIndex + 1]) {
      return lyrics.syncedLines[activeLyricIndex + 1].text;
    }
    return "";
  }, [activeLyricIndex, lyrics]);

  useEffect(() => {
    if (activeLyricIndex < 0) return;
    if (navTab === "lyrics") {
      lyricsMainActiveRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeLyricIndex, navTab]);

  // Sync Desktop Floating Lyrics overlay window
  useEffect(() => {
    if (!desktopLyricsOpen) return;
    syncDesktopLyrics({
      title: currentTrack?.title || "AetherMusic",
      artist: currentTrack?.artist || "",
      line: currentLyricText || (currentTrack ? `♪ ${currentTrack.title}` : "尚未播放曲目"),
      nextLine: nextLyricText,
      isPlaying,
    }).catch(() => {});
  }, [currentLyricText, currentTrack, desktopLyricsOpen, isPlaying, nextLyricText]);

  // Sync Discord Rich Presence (Desktop IPC, throttled graceful no-op)
  useEffect(() => {
    if (!discordRpcEnabled || !discordClientId.trim()) {
      return;
    }
    if (!currentTrack) {
      discordClearPresence(discordClientId).catch(() => {});
      return;
    }
    const now = Date.now();
    if (now - lastDiscordSyncAtRef.current < 1500) return;
    lastDiscordSyncAtRef.current = now;
    discordUpdatePresence({
      clientId: discordClientId,
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album || null,
      isPlaying,
      positionSec: currentTime,
      durationSec: duration || currentTrack.durationSeconds || 0,
    }).catch(() => {});
  }, [currentTrack, discordClientId, discordRpcEnabled, isPlaying, duration]);

  // Derived collections for Home Jump Back In, Search highlights, Playlists, Local Album Wall, and Sound Capsule
  const jumpBackInTracks = useMemo(() => {
    const merged: Track[] = [];
    const seen = new Set<string>();
    for (const t of [...history, ...favorites]) {
      if (seen.add(t.videoId)) merged.push(t);
      if (merged.length >= 10) break;
    }
    return merged;
  }, [favorites, history]);

  const searchEntityHighlights = useMemo(() => {
    if (searchFilter !== "artists" && searchFilter !== "albums") return [];
    const items: Array<{ name: string; sub: string; thumb: string; kind: "artist" | "album" }> = [];
    const seen = new Set<string>();
    for (const t of searchResults) {
      if (searchFilter === "artists") {
        if (t.artist && t.artist !== "未知藝人" && seen.add(t.artist.toLowerCase())) {
          items.push({
            name: t.artist,
            sub: `代表曲：${t.title}`,
            thumb: t.thumbnailUrl,
            kind: "artist",
          });
        }
      } else if (t.album && t.album !== "單曲" && seen.add(t.album.toLowerCase())) {
        items.push({
          name: t.album,
          sub: t.artist,
          thumb: t.thumbnailUrl,
          kind: "album",
        });
      }
      if (items.length >= 6) break;
    }
    return items;
  }, [searchFilter, searchResults]);

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) ?? playlists[0] ?? null,
    [playlists, selectedPlaylistId]
  );

  const displayedPlaylistTracks = useMemo(() => {
    if (!activePlaylist) return [];
    let list = [...activePlaylist.tracks];
    const kw = playlistFilter.trim().toLowerCase();
    if (kw) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(kw) ||
          t.artist.toLowerCase().includes(kw) ||
          t.album.toLowerCase().includes(kw)
      );
    }
    if (playlistSort === "title") {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else if (playlistSort === "artist") {
      list.sort((a, b) => a.artist.localeCompare(b.artist));
    }
    return list;
  }, [activePlaylist, playlistFilter, playlistSort]);

  const localFilteredTracks = useMemo(() => {
    const kw = localSearchQuery.trim().toLowerCase();
    if (!kw) return localTracks;
    return localTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(kw) ||
        t.artist.toLowerCase().includes(kw) ||
        t.album.toLowerCase().includes(kw)
    );
  }, [localSearchQuery, localTracks]);

  const localAlbums = useMemo(() => {
    const map = new Map<
      string,
      { name: string; artist: string; year: string | null; cover: string; tracks: Track[] }
    >();
    for (const t of localFilteredTracks) {
      const albumKey = (t.album || "未分類專輯").trim();
      const existing = map.get(albumKey);
      if (existing) {
        existing.tracks.push(t);
        if (!existing.cover && t.thumbnailUrl) existing.cover = t.thumbnailUrl;
        if (!existing.year && t.year) existing.year = t.year;
      } else {
        map.set(albumKey, {
          name: albumKey,
          artist: t.artist || "未知藝人",
          year: t.year ?? null,
          cover: t.thumbnailUrl || "",
          tracks: [t],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [localFilteredTracks]);

  const localArtists = useMemo(() => {
    const map = new Map<string, { name: string; cover: string; tracks: Track[] }>();
    for (const t of localFilteredTracks) {
      const key = (t.artist || "未知藝人").trim();
      const existing = map.get(key);
      if (existing) {
        existing.tracks.push(t);
        if (!existing.cover && t.thumbnailUrl) existing.cover = t.thumbnailUrl;
      } else {
        map.set(key, { name: key, cover: t.thumbnailUrl || "", tracks: [t] });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [localFilteredTracks]);

  const soundCapsuleData = useMemo(() => {
    const trackLookup = new Map<string, Track>();
    for (const t of [...history, ...favorites, ...localTracks, ...queue]) {
      if (!trackLookup.has(t.videoId)) trackLookup.set(t.videoId, t);
    }
    const topTracks = Object.entries(listeningStats.trackPlayCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([vid, count]) => ({ track: trackLookup.get(vid), vid, count }))
      .filter((x): x is { track: Track; vid: string; count: number } => Boolean(x.track));

    const topArtists = Object.entries(listeningStats.artistPlayCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);

    const monthSec = listeningStats.monthlyListenSeconds[currentMonthKey()] ?? 0;
    const totalPlays = Object.values(listeningStats.trackPlayCounts).reduce((a, b) => a + b, 0);
    return { topTracks, topArtists, monthSec, totalPlays };
  }, [favorites, history, listeningStats, localTracks, queue]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volumePct = (muted ? 0 : volume) * 100;

  const createDeckHandlers = (deck: "A" | "B") => ({
    onTimeUpdate: (e: React.SyntheticEvent<HTMLAudioElement>) =>
      handleTimeUpdateForDeck(deck, e.currentTarget),
    onProgress: (e: React.SyntheticEvent<HTMLAudioElement>) =>
      maybeTriggerCacheForAudio(deck, e.currentTarget),
    onDurationChange: (e: React.SyntheticEvent<HTMLAudioElement>) => {
      if (activeDeckRef.current === deck) {
        const d = e.currentTarget.duration;
        if (Number.isFinite(d) && d > 0) setDuration(d);
      }
    },
    onPlaying: (e: React.SyntheticEvent<HTMLAudioElement>) => {
      if (activeDeckRef.current !== deck) return;
      setIsPlaying(true);
      setIsBuffering(false);
      const track = queueRef.current[currentIndexRef.current];
      if (track) {
        syncOsMediaSession(
          track,
          true,
          e.currentTarget.currentTime,
          e.currentTarget.duration || track.durationSeconds
        );
      }
    },
    onPause: (e: React.SyntheticEvent<HTMLAudioElement>) => {
      if (activeDeckRef.current !== deck || crossfadeActive) return;
      setIsPlaying(false);
      const track = queueRef.current[currentIndexRef.current];
      if (track) {
        syncOsMediaSession(
          track,
          false,
          e.currentTarget.currentTime,
          e.currentTarget.duration || track.durationSeconds
        );
      }
      persistSnapshot();
    },
    onWaiting: () => {
      if (activeDeckRef.current === deck) setIsBuffering(true);
    },
    onStalled: () => {
      if (activeDeckRef.current !== deck) return;
      setIsBuffering(true);
      logAndroidDiagnostic("warn", `Audio deck ${deck} stalled (watchdog armed)`);
    },
    onCanPlay: () => {
      if (activeDeckRef.current === deck) setIsBuffering(false);
    },
    onEnded: () => void handleTrackEnded(deck),
    onError: (e: React.SyntheticEvent<HTMLAudioElement>) => {
      if (activeDeckRef.current !== deck) return;
      const el = e.currentTarget;
      const mediaErr = el.error;
      const track = queueRef.current[currentIndexRef.current];
      const reqId = playRequestIdRef.current;

      logAndroidDiagnostic(
        "error",
        `Audio deck ${deck} MediaError code=${mediaErr?.code ?? "unknown"} msg=${mediaErr?.message ?? ""} src=${el.src.slice(0, 80)}`
      );

      // Retry ONCE by forcing fresh InnerTube/yt-dlp extraction through the local CORS/Range proxy
      // (Never fall back to CORS-blocked directUrl which fails with crossOrigin="anonymous")
      if (
        track &&
        !track.localFileUrl &&
        !track.localFilePath &&
        !track.videoId.startsWith("local-") &&
        streamErrorRetryRef.current !== reqId
      ) {
        streamErrorRetryRef.current = reqId;
        setIsBuffering(true);
        logAndroidDiagnostic("info", `Retrying stream extraction with forceRefresh for ${track.videoId}`);
        void getStreamUrl(track.videoId, qualityRef.current, true)
          .then(async (freshInfo) => {
            if (playRequestIdRef.current !== reqId) return;
            setStreamInfo(freshInfo);
            await ensureAudioGraph();
            el.src = freshInfo.proxyUrl;
            await el.play();
            setIsPlaying(true);
            setIsBuffering(false);
          })
          .catch((retryErr) => {
            if (playRequestIdRef.current !== reqId) return;
            logAndroidDiagnostic("error", `Stream retry failed (${track.videoId}): ${String(retryErr)}`);
            setIsBuffering(false);
            setIsPlaying(false);
            showToast(`串流播放失敗，請稍後重試 (${track.title})`, true);
          });
        return;
      }

      setIsBuffering(false);
      setIsPlaying(false);
      if (track) {
        showToast(`音訊載入失敗 (${track.title})`, true);
      }
    },
  });

  return (
    <div className="app-shell" data-glass={glassMode}>
      {showSplash && !miniMode && <StartupSplash onFinish={() => setShowSplash(false)} />}

      {/* Dual-Deck Audio Elements (internal crossfade/gapless engine; always mounted) */}
      <audio
        ref={audioARef}
        crossOrigin="anonymous"
        preload="auto"
        {...createDeckHandlers("A")}
      />
      <audio
        ref={audioBRef}
        crossOrigin="anonymous"
        preload="auto"
        {...createDeckHandlers("B")}
      />

      {miniMode ? (
        <div className="mini-player-shell">
          <div className="mini-player-top">
            {currentTrack ? (
              <AlbumArt
                thumbnailUrl={currentTrack.thumbnailUrl}
                videoId={currentTrack.videoId}
                title={currentTrack.title}
                artist={currentTrack.artist}
                className="mini-player-art"
              />
            ) : (
              <div className="mini-player-art" style={{ background: "rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Disc3 size={24} />
              </div>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="truncate" style={{ fontWeight: 700, fontSize: 14 }}>
                {currentTrack?.title || "AetherMusic 迷你播放器"}
              </div>
              <div className="truncate" style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                {currentTrack?.artist || "尚未播放曲目"}
              </div>
            </div>
            <button
              type="button"
              className="ctrl-btn"
              title="還原完整視窗"
              onClick={() => void toggleMiniMode()}
            >
              <Maximize2 size={16} />
            </button>
          </div>

          <div className="progress-row">
            <span className="time-label tabular-nums">{formatTime(currentTime)}</span>
            <input
              type="range"
              className="range-slider"
              min={0}
              max={duration > 0 ? duration : 100}
              step={0.1}
              value={Math.min(currentTime, duration > 0 ? duration : 100)}
              style={{ "--progress": `${progressPct}%` } as React.CSSProperties}
              onChange={(e) => seekTo(Number(e.target.value))}
              disabled={!currentTrack}
            />
            <span className="time-label tabular-nums">{formatTime(duration)}</span>
          </div>

          <div className="mini-player-controls">
            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
              v{appVersion}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button type="button" className="ctrl-btn" onClick={handlePrev} disabled={!currentTrack}>
                <SkipBack size={16} fill="currentColor" />
              </button>
              <button
                type="button"
                className="play-main-btn"
                style={{ width: 34, height: 34 }}
                onClick={() => void togglePlayPause()}
              >
                {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={() => void handleNext(crossfadeSec > 0)}
                disabled={!currentTrack}
              >
                <SkipForward size={16} fill="currentColor" />
              </button>
            </div>
            <SpectrumCanvas analyser={analyser} isPlaying={isPlaying} variant="mini" mode={visualizerStyle} />
          </div>
        </div>
      ) : (
        <>
          <div className="aurora-mesh" />
          <div
            className="ambient-backdrop"
            style={{
              backgroundImage: currentTrack
                ? `url("${currentTrack.thumbnailUrl || buildFallbackCoverSvgDataUrl(currentTrack.title, currentTrack.artist, currentTrack.videoId)}")`
                : undefined,
            }}
          />

          <div className={`main-workspace ${sidePanelOpen ? "" : "panel-collapsed"}`}>
            {/* Left Navigation Sidebar */}
            <aside className="sidebar">
              <div className="sidebar-scroll">
                <div className="brand-header">
                  <div className="brand-logo">
                    <img src={appIconUrl} alt="AetherMusic" className="brand-logo-img" />
                  </div>
                  <div className="brand-title-group">
                    <div className="brand-name truncate">AetherMusic</div>
                    <div className="brand-sub truncate">跨平臺音樂播放器</div>
                  </div>
                </div>

                <nav className="nav-section">
                  <div className="nav-section-label">探索與播放</div>
                  <button
                    type="button"
                    className={`nav-item ${navTab === "home" ? "active" : ""}`}
                    onClick={() => setNavTab("home")}
                  >
                    <Home size={17} />
                    <span className="truncate">探索首頁</span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${navTab === "search" ? "active" : ""}`}
                    onClick={() => setNavTab("search")}
                  >
                    <Search size={17} />
                    <span className="truncate">搜尋音樂</span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${navTab === "eq" ? "active" : ""}`}
                    onClick={() => setNavTab("eq")}
                  >
                    <Sliders size={17} />
                    <span className="truncate">音效控制</span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${navTab === "lyrics" ? "active" : ""}`}
                    onClick={() => setNavTab("lyrics")}
                  >
                    <Mic2 size={17} />
                    <span className="truncate">動態歌詞</span>
                  </button>
                </nav>

                <nav className="nav-section">
                  <div className="nav-section-label">媒體與系統</div>
                  <button
                    type="button"
                    className={`nav-item ${navTab === "queue" ? "active" : ""}`}
                    onClick={() => setNavTab("queue")}
                  >
                    <ListMusic size={17} />
                    <span className="truncate">播放佇列</span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${navTab === "library" ? "active" : ""}`}
                    onClick={() => setNavTab("library")}
                  >
                    <Library size={17} />
                    <span className="truncate">媒體庫</span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${navTab === "settings" ? "active" : ""}`}
                    onClick={() => setNavTab("settings")}
                  >
                    <Settings size={17} />
                    <span className="truncate">設定與更新</span>
                    {(updateStatus?.appUpdateAvailable || updateStatus?.ytdlpUpdateAvailable) && (
                      <span className="nav-badge dj">NEW</span>
                    )}
                  </button>
                </nav>

                <div className="sidebar-footer">
                  <div className="status-row">
                    <div className="status-dot-wrap">
                      <span
                        className={`status-dot ${engineStatus?.ytmapiReady !== false ? "ok" : "warn"}`}
                      />
                      <span className="truncate">YTMAPI / InnerTube</span>
                    </div>
                    <span style={{ color: "#10b981", fontWeight: 600 }}>就緒</span>
                  </div>
                  <div className="status-row">
                    <div className="status-dot-wrap">
                      <span className="status-dot ok" />
                      <span className="truncate">
                        {engineStatus?.ytdlpAvailable ? "yt-dlp 串流" : "純 Rust 串流"}
                      </span>
                    </div>
                    <span className="truncate" style={{ maxWidth: 82, color: "var(--text-secondary)" }}>
                      {engineStatus?.ytdlpAvailable
                        ? engineStatus.ytdlpVersion
                        : engineStatus?.platform || "active"}
                    </span>
                  </div>
                  <div className="status-row" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                    <span className="tabular-nums">v{appVersion}</span>
                    <span className="tabular-nums">
                      {engineStatus?.proxyPort ? `:${engineStatus.proxyPort}` : ""}
                    </span>
                  </div>
                </div>
              </div>
            </aside>

            {/* Center Main Workspace */}
            <main className="center-pane">
              <header className="top-header">
                <form className="search-form" onSubmit={(e) => void handleSearchSubmit(e)}>
                  <Search size={16} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                  <input
                    type="text"
                    className="search-input"
                    placeholder="搜尋歌曲、藝人、專輯或歌單 (YTMAPI)..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      style={{ color: "var(--text-muted)", display: "flex" }}
                      title="清除搜尋"
                    >
                      <X size={14} />
                    </button>
                  )}
                  <button type="submit" className="search-submit-btn">
                    搜尋
                  </button>
                </form>

                <div className="header-actions">
                  <button
                    type="button"
                    className={`icon-pill-btn ${audioQuality === "lossless" ? "active" : ""}`}
                    onClick={() => {
                      const next: AudioQuality =
                        audioQuality === "lossless"
                          ? "high"
                          : audioQuality === "high"
                            ? "standard"
                            : "lossless";
                      setAudioQuality(next);
                      showToast(
                        next === "lossless"
                          ? "已切換為最高串流位元率（Opus / AAC）"
                          : next === "high"
                            ? "已切換為高音質串流（AAC / M4A）"
                            : "已切換為標準省流模式"
                      );
                    }}
                    title="切換串流音質檔位（最高位元率 / 高音質 / 標準省流）"
                  >
                    <Sparkles size={13} />
                    <span>
                      {audioQuality === "lossless"
                        ? "最高音質"
                        : audioQuality === "high"
                          ? "高音質"
                          : "標準省流"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`icon-pill-btn desktop-only ${glassMode === "acrylic" ? "active" : ""}`}
                    onClick={() => setGlassMode((m) => (m === "acrylic" ? "lite" : "acrylic"))}
                    title="切換質感深色霧面 / 純淨極簡深黑"
                  >
                    <span>{glassMode === "acrylic" ? "深色霧面" : "純淨深黑"}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-pill-btn desktop-only"
                    onClick={() => void toggleMiniMode()}
                    title="切換精簡迷你播放器模式 (Ctrl+Alt+M)"
                  >
                    <Minimize2 size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-pill-btn"
                    onClick={() => setSidePanelOpen((v) => !v)}
                    title={sidePanelOpen ? "收合右側面板" : "展開右側面板"}
                  >
                    {sidePanelOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
                  </button>
                  <button
                    type="button"
                    className={`icon-pill-btn mobile-only ${navTab === "settings" ? "active" : ""}`}
                    onClick={() => setNavTab(navTab === "settings" ? "home" : "settings")}
                    title="設定與更新"
                    aria-label="設定與更新"
                  >
                    <Settings size={15} />
                  </button>
                </div>
              </header>

              <div className="center-scroll">
                {toast && (
                  <div className={`toast-banner ${toast.isError ? "error" : ""}`}>
                    <span className="truncate">{toast.message}</span>
                    <button type="button" onClick={() => setToast(null)}>
                      <X size={14} />
                    </button>
                  </div>
                )}

                {/* HOME VIEW */}
                {navTab === "home" && (
                  <div>
                    <section className="hero-banner">
                      <div style={{ minWidth: 0 }}>
                        <div className="hero-eyebrow">
                          <Compass size={14} />
                          <span>跨平臺串流 · AutoEq 參數 EQ · 無縫切換 · v{appVersion}</span>
                        </div>
                        <h1 className="hero-title truncate">
                          {currentTrack ? `正在聆聽：${currentTrack.title}` : "探索無界音樂空間"}
                        </h1>
                        <p className="hero-desc">
                          {currentTrack
                            ? `${currentTrack.artist}${streamInfo ? ` · ${streamInfo.acodec.toUpperCase()} · ${streamInfo.abr} · ${streamInfo.sampleRate}` : ""}`
                            : "支援 yt-dlp + 純 Rust InnerTube 雲端串流、本機無損音樂庫專輯牆、AutoEq 參數 EQ、ReplayGain 與同步歌詞。"}
                        </p>
                        <div className="hero-actions">
                          <button
                            type="button"
                            className="primary-btn"
                            onClick={() => setNavTab("eq")}
                          >
                            <Sliders size={15} />
                            音效與參數 EQ
                          </button>
                          {currentTrack ? (
                            <button
                              type="button"
                              className="secondary-btn"
                              onClick={() => setNavTab("lyrics")}
                            >
                              <Mic2 size={15} />
                              沉浸動態歌詞
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="secondary-btn"
                              onClick={() => void loadHome(soundCapsuleData.topArtists[0]?.[0])}
                              disabled={homeLoading}
                            >
                              <RefreshCw size={15} className={homeLoading ? "spin" : ""} />
                              重新整理推薦
                            </button>
                          )}
                        </div>
                      </div>

                      {currentTrack && (
                        <AlbumArt
                          thumbnailUrl={currentTrack.thumbnailUrl}
                          videoId={currentTrack.videoId}
                          title={currentTrack.title}
                          artist={currentTrack.artist}
                          className="hero-art"
                        />
                      )}
                    </section>

                    <div className="filter-bar">
                      <div className="chip-row">
                        {QUICK_GENRES.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            className="chip-btn"
                            onClick={() => {
                              setSearchQuery(tag);
                              void handleSearchSubmit(undefined, tag, searchFilter);
                            }}
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Jump Back In (近期常聽) */}
                    {jumpBackInTracks.length > 0 && (
                      <section className="section-block">
                        <div className="section-header">
                          <div style={{ minWidth: 0 }}>
                            <h2 className="section-title truncate">近期常聽 · Jump Back In</h2>
                            <p className="section-sub truncate">快速回到您最近播放與收藏的心愛曲目</p>
                          </div>
                          <button
                            type="button"
                            className="secondary-btn"
                            style={{ padding: "6px 12px", fontSize: 12 }}
                            onClick={() => playTrackFromList(jumpBackInTracks[0], jumpBackInTracks)}
                          >
                            <Play size={13} fill="currentColor" />
                            全部播放
                          </button>
                        </div>
                        <div className="card-grid">
                          {jumpBackInTracks.map((track) => {
                            const isCurrent = currentTrack?.videoId === track.videoId;
                            return (
                              <div key={`jbi-${track.videoId}`} className={`music-card ${isCurrent ? "playing" : ""}`}>
                                <div className="card-cover-wrap">
                                  <AlbumArt
                                    thumbnailUrl={track.thumbnailUrl}
                                    videoId={track.videoId}
                                    title={track.title}
                                    artist={track.artist}
                                    className="card-cover"
                                  />
                                  <div className="card-overlay-actions">
                                    <button
                                      type="button"
                                      className="card-mini-btn"
                                      title="加入待播佇列"
                                      onClick={() => addTrackToQueue(track)}
                                    >
                                      <Plus size={15} />
                                    </button>
                                    <button
                                      type="button"
                                      className="card-play-fab"
                                      title="立即播放"
                                      onClick={() =>
                                        isCurrent ? void togglePlayPause() : playSingleTrack(track)
                                      }
                                    >
                                      {isCurrent && isPlaying ? (
                                        <Pause size={16} fill="currentColor" />
                                      ) : (
                                        <Play size={16} fill="currentColor" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                                <div className="card-meta">
                                  <div className="card-title truncate" title={track.title}>
                                    {track.title}
                                  </div>
                                  <button
                                    type="button"
                                    className="card-artist entity-link truncate"
                                    onClick={() => void openEntityPage("artist", track.artist)}
                                  >
                                    {track.artist}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {/* Moods & Genres Quick Discovery */}
                    <section className="section-block">
                      <div className="section-header">
                        <div>
                          <h2 className="section-title">依曲風與心情探索</h2>
                          <p className="section-sub">一鍵切換最適合此刻心境的雲端曲庫</p>
                        </div>
                      </div>
                      <div className="mood-grid">
                        {MOOD_CARDS.map((m) => (
                          <button
                            key={m.title}
                            type="button"
                            className="mood-card"
                            style={{ background: m.gradient }}
                            onClick={() => {
                              setSearchQuery(m.query);
                              void handleSearchSubmit(undefined, m.query, "songs");
                            }}
                          >
                            <span>{m.title}</span>
                            <span className="mood-card-sub">{m.sub}</span>
                          </button>
                        ))}
                      </div>
                    </section>

                    {homeLoading && homeSections.length === 0 ? (
                      <div className="empty-state">
                        <Loader2 size={28} className="spin" />
                        <div>正在從 YouTube Music API 動態編排個人化歌單...</div>
                      </div>
                    ) : (
                      homeSections.map((sec) => (
                        <section key={sec.title} className="section-block">
                          <div className="section-header">
                            <div style={{ minWidth: 0 }}>
                              <h2 className="section-title truncate">{sec.title}</h2>
                              <p className="section-sub truncate">{sec.subtitle}</p>
                            </div>
                            <button
                              type="button"
                              className="secondary-btn"
                              style={{ padding: "6px 12px", fontSize: 12 }}
                              onClick={() => {
                                if (sec.tracks.length > 0) {
                                  playTrackFromList(sec.tracks[0], sec.tracks);
                                }
                              }}
                            >
                              <Play size={13} fill="currentColor" />
                              全部播放
                            </button>
                          </div>

                          <div className="card-grid">
                            {sec.tracks.map((track) => {
                              const isCurrent = currentTrack?.videoId === track.videoId;
                              return (
                                <div
                                  key={track.videoId}
                                  className={`music-card ${isCurrent ? "playing" : ""}`}
                                >
                                  <div className="card-cover-wrap">
                                    <AlbumArt
                                      thumbnailUrl={track.thumbnailUrl}
                                      videoId={track.videoId}
                                      title={track.title}
                                      artist={track.artist}
                                      className="card-cover"
                                    />
                                    <div className="card-overlay-actions">
                                      <button
                                        type="button"
                                        className="card-mini-btn"
                                        title="加入待播佇列"
                                        onClick={() => addTrackToQueue(track)}
                                      >
                                        <Plus size={15} />
                                      </button>
                                      <button
                                        type="button"
                                        className="card-play-fab"
                                        title="立即串流播放"
                                        onClick={() => {
                                          if (isCurrent) {
                                            void togglePlayPause();
                                          } else {
                                            playSingleTrack(track);
                                          }
                                        }}
                                      >
                                        {isCurrent && isPlaying ? (
                                          <Pause size={16} fill="currentColor" />
                                        ) : (
                                          <Play size={16} fill="currentColor" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                  <div className="card-meta">
                                    <div className="card-title truncate" title={track.title}>
                                      {track.title}
                                    </div>
                                    <button
                                      type="button"
                                      className="card-artist entity-link truncate"
                                      title={`瀏覽藝人「${track.artist}」`}
                                      onClick={() => void openEntityPage("artist", track.artist)}
                                    >
                                      {track.artist}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ))
                    )}
                  </div>
                )}

                {/* SEARCH VIEW */}
                {navTab === "search" && (
                  <div>
                    <div className="filter-bar">
                      <div className="chip-row">
                        {(
                          [
                            ["songs", "歌曲"],
                            ["artists", "藝人"],
                            ["albums", "專輯"],
                            ["playlists", "播放清單"],
                            ["videos", "音樂影片 / MV"],
                            ["all", "綜合結果"],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            className={`chip-btn ${searchFilter === key ? "active" : ""}`}
                            onClick={() => {
                              setSearchFilter(key);
                              if (searchQuery.trim()) {
                                void handleSearchSubmit(undefined, searchQuery, key);
                              }
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="chip-row">
                        {QUICK_GENRES.slice(0, 5).map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            className="chip-btn"
                            onClick={() => {
                              setSearchQuery(tag);
                              void handleSearchSubmit(undefined, tag, searchFilter);
                            }}
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Live Search Suggestions */}
                    {searchSuggestions.length > 0 && (
                      <div className="suggestion-bar">
                        <span style={{ fontSize: 11.5, color: "var(--text-muted)", marginRight: 4 }}>
                          即時建議：
                        </span>
                        {searchSuggestions.map((sug) => (
                          <button
                            key={sug}
                            type="button"
                            className="chip-btn"
                            style={{ padding: "4px 10px", fontSize: 12 }}
                            onClick={() => {
                              setSearchQuery(sug);
                              void handleSearchSubmit(undefined, sug, searchFilter);
                            }}
                          >
                            {sug}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Search History */}
                    {searchHistory.length > 0 && (
                      <div className="suggestion-bar">
                        <span style={{ fontSize: 11.5, color: "var(--text-muted)", marginRight: 4 }}>
                          搜尋紀錄：
                        </span>
                        {searchHistory.slice(0, 8).map((item) => (
                          <button
                            key={item}
                            type="button"
                            className="chip-btn"
                            style={{ padding: "4px 10px", fontSize: 11.5 }}
                            onClick={() => {
                              setSearchQuery(item);
                              void handleSearchSubmit(undefined, item, searchFilter);
                            }}
                          >
                            {item}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="chip-btn"
                          style={{ padding: "4px 8px", fontSize: 11, marginLeft: "auto" }}
                          onClick={() => {
                            setSearchHistory([]);
                            void saveSearchHistoryDb([]).catch(() => {});
                          }}
                        >
                          清除紀錄
                        </button>
                      </div>
                    )}

                    {/* Artist / Album quick highlight cards when filtering */}
                    {searchEntityHighlights.length > 0 && (
                      <section className="section-block" style={{ marginBottom: 18 }}>
                        <div className="section-header">
                          <h2 className="section-title">
                            {searchFilter === "artists" ? "符合的藝人專頁" : "符合的專輯專頁"}
                          </h2>
                        </div>
                        <div className="card-grid">
                          {searchEntityHighlights.map((ent) => (
                            <button
                              key={`${ent.kind}-${ent.name}`}
                              type="button"
                              className="music-card"
                              style={{ textAlign: "left" }}
                              onClick={() => void openEntityPage(ent.kind, ent.name)}
                            >
                              <div className="card-cover-wrap">
                                <AlbumArt
                                  thumbnailUrl={ent.thumb}
                                  videoId={ent.name}
                                  title={ent.name}
                                  artist={ent.sub}
                                  className="card-cover"
                                />
                              </div>
                              <div className="card-meta">
                                <div className="card-title truncate">{ent.name}</div>
                                <div className="card-artist truncate">{ent.sub}</div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}

                    {searchLoading ? (
                      <div className="empty-state">
                        <Loader2 size={28} className="spin" />
                        <div>正在透過 YTMAPI 搜尋「{searchQuery}」...</div>
                      </div>
                    ) : searchResults.length > 0 ? (
                      <TrackTable
                        tracks={searchResults}
                        currentVideoId={currentTrack?.videoId}
                        favoriteIds={favoriteIds}
                        downloadingIds={downloadingIds}
                        playlists={playlists}
                        onPlayTrack={(t) => playSingleTrack(t)}
                        onPlayNext={addTrackNext}
                        onAddToQueue={addTrackToQueue}
                        onToggleFavorite={toggleFavorite}
                        onDownloadTrack={handleDownloadTrack}
                        onClickArtist={(a) => void openEntityPage("artist", a)}
                        onClickAlbum={(alb) => void openEntityPage("album", alb)}
                        onAddToPlaylist={handleAddTrackToPlaylist}
                      />
                    ) : (
                      <div className="empty-state">
                        <Search size={34} />
                        <div>在上方輸入歌手、專輯、歌曲或關鍵字，立即透過 YTMAPI 搜尋串流音樂。</div>
                      </div>
                    )}
                  </div>
                )}

                {/* ARTIST / ALBUM DETAIL VIEW */}
                {navTab === "entity" && (
                  <div>
                    <div style={{ marginBottom: 14 }}>
                      <button
                        type="button"
                        className="secondary-btn"
                        style={{ padding: "6px 12px", fontSize: 12.5 }}
                        onClick={() => setNavTab(entityReturnTab)}
                      >
                        <ArrowLeft size={14} />
                        返回上一頁
                      </button>
                    </div>

                    {entityLoading ? (
                      <div className="empty-state">
                        <Loader2 size={28} className="spin" />
                        <div>正在載入歌手 / 專輯詳細資料...</div>
                      </div>
                    ) : entityDetail ? (
                      <div>
                        <section className="entity-hero">
                          <AlbumArt
                            thumbnailUrl={entityDetail.thumbnailUrl}
                            videoId={entityDetail.name}
                            title={entityDetail.name}
                            artist={entityDetail.subtitle}
                            className="entity-hero-cover"
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="hero-eyebrow">
                              {entityDetail.kind === "album" ? <Disc3 size={14} /> : <User size={14} />}
                              <span>{entityDetail.kind === "album" ? "ALBUM DETAIL" : "ARTIST PAGE"}</span>
                            </div>
                            <h1 className="hero-title truncate">{entityDetail.name}</h1>
                            <p className="hero-desc" style={{ marginBottom: 12 }}>
                              {entityDetail.subtitle} · {entityDetail.description}
                            </p>
                            <div className="hero-actions">
                              {entityDetail.tracks.length > 0 && (
                                <button
                                  type="button"
                                  className="primary-btn"
                                  onClick={() =>
                                    playTrackFromList(entityDetail.tracks[0], entityDetail.tracks)
                                  }
                                >
                                  <Play size={14} fill="currentColor" />
                                  全部播放 ({entityDetail.tracks.length})
                                </button>
                              )}
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() =>
                                  handleCreatePlaylist(entityDetail.name, entityDetail.tracks)
                                }
                                disabled={entityDetail.tracks.length === 0}
                              >
                                <FolderPlus size={14} />
                                收藏為個人歌單
                              </button>
                            </div>
                          </div>
                        </section>

                        <section className="section-block">
                          <div className="section-header">
                            <h2 className="section-title">熱門曲目</h2>
                          </div>
                          <TrackTable
                            tracks={entityDetail.tracks}
                            currentVideoId={currentTrack?.videoId}
                            favoriteIds={favoriteIds}
                            downloadingIds={downloadingIds}
                            playlists={playlists}
                            onPlayTrack={(t) => playTrackFromList(t, entityDetail.tracks)}
                            onPlayNext={addTrackNext}
                            onAddToQueue={addTrackToQueue}
                            onToggleFavorite={toggleFavorite}
                            onDownloadTrack={handleDownloadTrack}
                            onClickArtist={(a) => void openEntityPage("artist", a)}
                            onClickAlbum={(alb) => void openEntityPage("album", alb)}
                            onAddToPlaylist={handleAddTrackToPlaylist}
                          />
                        </section>

                        {entityDetail.albums.length > 0 && (
                          <section className="section-block">
                            <div className="section-header">
                              <h2 className="section-title">相關專輯</h2>
                            </div>
                            <div className="card-grid">
                              {entityDetail.albums.map((alb) => (
                                <button
                                  key={alb.name}
                                  type="button"
                                  className="music-card"
                                  style={{ textAlign: "left" }}
                                  onClick={() => void openEntityPage("album", alb.name)}
                                >
                                  <div className="card-cover-wrap">
                                    <AlbumArt
                                      thumbnailUrl={alb.thumbnailUrl}
                                      videoId={alb.name}
                                      title={alb.name}
                                      artist={alb.subtitle}
                                      className="card-cover"
                                    />
                                  </div>
                                  <div className="card-meta">
                                    <div className="card-title truncate">{alb.name}</div>
                                    <div className="card-artist truncate">{alb.subtitle}</div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </section>
                        )}

                        {entityDetail.relatedArtists.length > 0 && (
                          <section className="section-block">
                            <div className="section-header">
                              <h2 className="section-title">相似藝人推薦</h2>
                            </div>
                            <div className="card-grid">
                              {entityDetail.relatedArtists.map((art) => (
                                <button
                                  key={art.name}
                                  type="button"
                                  className="music-card"
                                  style={{ textAlign: "left" }}
                                  onClick={() => void openEntityPage("artist", art.name)}
                                >
                                  <div className="card-cover-wrap">
                                    <AlbumArt
                                      thumbnailUrl={art.thumbnailUrl}
                                      videoId={art.name}
                                      title={art.name}
                                      artist={art.subtitle}
                                      className="card-cover"
                                    />
                                  </div>
                                  <div className="card-meta">
                                    <div className="card-title truncate">{art.name}</div>
                                    <div className="card-artist truncate">{art.subtitle}</div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </section>
                        )}
                      </div>
                    ) : (
                      <div className="empty-state">
                        <User size={34} />
                        <div>尚無可顯示的藝人或專輯資訊</div>
                      </div>
                    )}
                  </div>
                )}

                {/* AUDIO STUDIO (10-Band EQ + AutoEq Parametric EQ + ReplayGain + Crossfade) */}
                {navTab === "eq" && (
                  <AudioStudioPanel
                    currentTrack={currentTrack}
                    streamInfo={streamInfo}
                    isPlaying={isPlaying}
                    crossfadeSec={crossfadeSec}
                    onCrossfadeChange={setCrossfadeSec}
                    eq={eq}
                    onEqPresetChange={handleEqPresetChange}
                    onEqBandChange={handleEqBandChange}
                    onEqReset={handleEqReset}
                    onParametricEqChange={handleParametricEqChange}
                    replayGainMode={replayGainMode}
                    replayGainPreampDb={replayGainPreampDb}
                    appliedReplayGainDb={replayGainResult.appliedDb}
                    appliedReplayGainSource={replayGainResult.source}
                    onReplayGainModeChange={setReplayGainMode}
                    onReplayGainPreampChange={setReplayGainPreampDb}
                    analyser={analyser}
                    visualizerStyle={visualizerStyle}
                    onVisualizerStyleChange={setVisualizerStyle}
                    onImportLocalFiles={handleImportLocalLossless}
                    onNotify={(msg) => showToast(msg)}
                  />
                )}

                {/* IMMERSIVE LYRICS VIEW (Single Deduplicated Lyrics Stage) */}
                {navTab === "lyrics" && (
                  <div className="lyrics-stage">
                    <div className="lyrics-left-col">
                      <div className={`lyrics-cover-frame ${isPlaying ? "playing" : ""}`}>
                        {currentTrack ? (
                          <AlbumArt
                            thumbnailUrl={currentTrack.thumbnailUrl}
                            videoId={currentTrack.videoId}
                            title={currentTrack.title}
                            artist={currentTrack.artist}
                          />
                        ) : (
                          <div
                            style={{
                              width: "100%",
                              height: "100%",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              color: "var(--text-muted)",
                            }}
                          >
                            <Disc3 size={64} />
                          </div>
                        )}
                      </div>

                      <div className="lyrics-song-meta">
                        <h2 className="lyrics-song-title truncate">
                          {currentTrack ? currentTrack.title : "尚未播放歌曲"}
                        </h2>
                        <p className="lyrics-song-artist truncate">
                          {currentTrack ? (
                            <>
                              <button
                                type="button"
                                className="entity-link"
                                onClick={() => void openEntityPage("artist", currentTrack.artist)}
                              >
                                {currentTrack.artist}
                              </button>
                              {currentTrack.album ? ` · ${currentTrack.album}` : ""}
                            </>
                          ) : (
                            "請先從探索首頁或搜尋選擇歌曲"
                          )}
                        </p>
                      </div>

                      <SpectrumCanvas
                        analyser={analyser}
                        isPlaying={isPlaying}
                        variant="stage"
                        mode={visualizerStyle}
                      />

                      {lyrics?.hasSynced && (
                        <div className="lyrics-tools" style={{ alignItems: "center" }}>
                          <button
                            type="button"
                            className="chip-btn"
                            onClick={() =>
                              updateLyricOffsetForCurrent(Number((lyricsOffset - 0.5).toFixed(1)))
                            }
                          >
                            -0.5s
                          </button>
                          <span
                            className="tabular-nums"
                            style={{ fontSize: 12, color: "var(--text-secondary)" }}
                            title="會為這首歌自動記憶專屬偏移秒數"
                          >
                            偏移 {lyricsOffset >= 0 ? `+${lyricsOffset.toFixed(1)}` : lyricsOffset.toFixed(1)}s
                          </span>
                          <button
                            type="button"
                            className="chip-btn"
                            onClick={() =>
                              updateLyricOffsetForCurrent(Number((lyricsOffset + 0.5).toFixed(1)))
                            }
                          >
                            +0.5s
                          </button>
                          {lyricsOffset !== 0 && (
                            <button
                              type="button"
                              className="chip-btn"
                              onClick={() => updateLyricOffsetForCurrent(0)}
                            >
                              重設
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="lyrics-right-col">
                      <div className="lyrics-right-header">
                        <span>
                          {lyrics?.hasSynced
                            ? "時間軸同步歌詞（點擊任一句即可跳轉）"
                            : "動態歌詞"}
                        </span>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <button
                            type="button"
                            className={`chip-btn desktop-only ${desktopLyricsOpen ? "active" : ""}`}
                            onClick={() => void handleToggleDesktopLyrics()}
                            title="開啟或關閉置頂桌面懸浮歌詞視窗"
                          >
                            <PictureInPicture2 size={13} />
                            桌面歌詞
                          </button>
                          <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                            {lyrics?.source && lyrics.source !== "None" ? lyrics.source : ""}
                            {lyricsLoading && <Loader2 size={14} className="spin" style={{ marginLeft: 6 }} />}
                          </span>
                        </div>
                      </div>

                      <div className="lyrics-scroll-container">
                        {!currentTrack ? (
                          <div className="empty-state">
                            <Mic2 size={32} />
                            <div>播放任一首音樂後，這裡會顯示即時同步動態歌詞</div>
                          </div>
                        ) : lyricsLoading ? (
                          <div className="empty-state">
                            <Loader2 size={28} className="spin" />
                            <div>正在智慧比對並載入最佳同步歌詞...</div>
                          </div>
                        ) : lyrics?.hasSynced && lyrics.syncedLines.length > 0 ? (
                          lyrics.syncedLines.map((line, i) => {
                            const isActive = i === activeLyricIndex;
                            return (
                              <button
                                key={`${line.timeMs}-${i}`}
                                ref={isActive ? lyricsMainActiveRef : null}
                                type="button"
                                className={`lyric-line-btn ${isActive ? "active" : ""}`}
                                onClick={() => seekTo(Math.max(0, line.timeMs / 1000 - lyricsOffset))}
                              >
                                {line.text}
                              </button>
                            );
                          })
                        ) : lyrics?.plainText ? (
                          <pre className="plain-lyrics-text">{lyrics.plainText}</pre>
                        ) : (
                          <div className="empty-state">
                            <Mic2 size={32} />
                            <div>此曲目暫無可用歌詞</div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* QUEUE VIEW */}
                {navTab === "queue" && (
                  <div>
                    <div className="section-header">
                      <div>
                        <h2 className="section-title">播放佇列 ({queue.length})</h2>
                        <p className="section-sub">支援雙擊播放、插播下一首、拖曳排序與離線下載</p>
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        {currentTrack && !currentTrack.localFileUrl && !currentTrack.localFilePath && (
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={() => void appendRecommendations(currentTrack.videoId, false)}
                            disabled={fetchingRecs}
                          >
                            {fetchingRecs ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                            擴充推薦曲目
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={clearUpcomingQueue}
                          disabled={queue.length <= 1}
                        >
                          <Trash2 size={14} />
                          清空待播
                        </button>
                      </div>
                    </div>

                    {queue.length === 0 ? (
                      <div className="empty-state">
                        <ListMusic size={34} />
                        <div>播放佇列目前是空的，前往首頁或搜尋加入音樂吧！</div>
                      </div>
                    ) : (
                      <TrackTable
                        tracks={queue}
                        currentVideoId={currentTrack?.videoId}
                        favoriteIds={favoriteIds}
                        downloadingIds={downloadingIds}
                        playlists={playlists}
                        onPlayTrack={(_, idx) => void playQueueIndex(idx, false)}
                        onPlayNext={addTrackNext}
                        onAddToQueue={addTrackToQueue}
                        onToggleFavorite={toggleFavorite}
                        onDownloadTrack={handleDownloadTrack}
                        onRemoveAt={removeFromQueue}
                        onClickArtist={(a) => void openEntityPage("artist", a)}
                        onClickAlbum={(alb) => void openEntityPage("album", alb)}
                        onAddToPlaylist={handleAddTrackToPlaylist}
                        onReorder={(fromIdx, toIdx) => {
                          setQueue((prev) => {
                            const next = [...prev];
                            const [moved] = next.splice(fromIdx, 1);
                            next.splice(toIdx, 0, moved);
                            queueRef.current = next;
                            const curVid = currentTrack?.videoId;
                            if (curVid) {
                              const newCur = next.findIndex((t) => t.videoId === curVid);
                              if (newCur >= 0) {
                                currentIndexRef.current = newCur;
                                setCurrentIndex(newCur);
                              }
                            }
                            return next;
                          });
                        }}
                        showAutoBadge
                      />
                    )}
                  </div>
                )}

                {/* LIBRARY VIEW: Favorites, Custom Playlists, Local Scanner & Sound Capsule */}
                {navTab === "library" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                    <div className="subtab-bar">
                      {(
                        [
                          ["favorites", `收藏與紀錄 (${favorites.length})`, Heart],
                          ["playlists", `自訂歌單 (${playlists.length})`, ListMusic],
                          ["local", `本機音樂庫 (${localTracks.length})`, FileMusic],
                          ["stats", "聆聽統計 (Sound Capsule)", BarChart3],
                        ] as const
                      ).map(([key, label, Icon]) => (
                        <button
                          key={key}
                          type="button"
                          className={`chip-btn ${librarySubTab === key ? "active" : ""}`}
                          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                          onClick={() => setLibrarySubTab(key)}
                        >
                          <Icon size={13} />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>

                    {librarySubTab === "favorites" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
                        <section>
                          <div className="section-header">
                            <div>
                              <h2 className="section-title">我的收藏 ({favorites.length})</h2>
                              <p className="section-sub">儲存在本機的喜愛歌曲清單</p>
                            </div>
                            {favorites.length > 0 && (
                              <button
                                type="button"
                                className="primary-btn"
                                style={{ padding: "7px 14px", fontSize: 12 }}
                                onClick={() => playTrackFromList(favorites[0], favorites)}
                              >
                                <Play size={13} fill="currentColor" />
                                播放全部收藏
                              </button>
                            )}
                          </div>
                          {favorites.length === 0 ? (
                            <div className="empty-state" style={{ padding: 24 }}>
                              <Heart size={28} />
                              <div>尚未收藏任何歌曲，點擊歌曲愛心即可加入。</div>
                            </div>
                          ) : (
                            <TrackTable
                              tracks={favorites}
                              currentVideoId={currentTrack?.videoId}
                              favoriteIds={favoriteIds}
                              downloadingIds={downloadingIds}
                              playlists={playlists}
                              onPlayTrack={(t) => playTrackFromList(t, favorites)}
                              onPlayNext={addTrackNext}
                              onAddToQueue={addTrackToQueue}
                              onToggleFavorite={toggleFavorite}
                              onDownloadTrack={handleDownloadTrack}
                              onClickArtist={(a) => void openEntityPage("artist", a)}
                              onClickAlbum={(alb) => void openEntityPage("album", alb)}
                              onAddToPlaylist={handleAddTrackToPlaylist}
                            />
                          )}
                        </section>

                        <section>
                          <div className="section-header">
                            <div>
                              <h2 className="section-title">最近播放紀錄 ({history.length})</h2>
                              <p className="section-sub">近期串流與本機播放過的曲目</p>
                            </div>
                            {history.length > 0 && (
                              <button
                                type="button"
                                className="secondary-btn"
                                style={{ padding: "6px 12px", fontSize: 12 }}
                                onClick={() => {
                                  setHistory([]);
                                  void clearPlayHistoryDb().catch(() => {});
                                }}
                              >
                                <Trash2 size={13} />
                                清除紀錄
                              </button>
                            )}
                          </div>
                          {history.length === 0 ? (
                            <div className="empty-state" style={{ padding: 24 }}>
                              <Disc3 size={28} />
                              <div>尚無播放紀錄。</div>
                            </div>
                          ) : (
                            <TrackTable
                              tracks={history}
                              currentVideoId={currentTrack?.videoId}
                              favoriteIds={favoriteIds}
                              downloadingIds={downloadingIds}
                              playlists={playlists}
                              onPlayTrack={(t) => playTrackFromList(t, history)}
                              onPlayNext={addTrackNext}
                              onAddToQueue={addTrackToQueue}
                              onToggleFavorite={toggleFavorite}
                              onDownloadTrack={handleDownloadTrack}
                              onClickArtist={(a) => void openEntityPage("artist", a)}
                              onClickAlbum={(alb) => void openEntityPage("album", alb)}
                              onAddToPlaylist={handleAddTrackToPlaylist}
                            />
                          )}
                        </section>
                      </div>
                    )}

                    {librarySubTab === "playlists" && (
                      <div className="playlist-shell">
                        <div className="panel-card playlist-sidebar-card">
                          <h3 style={{ margin: 0, fontSize: 15 }}>我的個人歌單</h3>

                          <div style={{ display: "flex", gap: 6 }}>
                            <input
                              type="text"
                              className="text-field"
                              style={{ flex: 1 }}
                              placeholder="輸入新歌單名稱..."
                              value={newPlaylistName}
                              onChange={(e) => setNewPlaylistName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") handleCreatePlaylist();
                              }}
                            />
                            <button
                              type="button"
                              className="primary-btn"
                              style={{ padding: "7px 11px", fontSize: 12 }}
                              onClick={() => handleCreatePlaylist()}
                            >
                              <Plus size={14} />
                              建立
                            </button>
                          </div>

                          <div style={{ display: "flex", gap: 6 }}>
                            <input
                              type="text"
                              className="text-field"
                              style={{ flex: 1 }}
                              placeholder="貼上 YouTube 歌單網址匯入..."
                              value={importPlaylistUrl}
                              onChange={(e) => setImportPlaylistUrl(e.target.value)}
                            />
                            <button
                              type="button"
                              className="secondary-btn"
                              style={{ padding: "7px 10px", fontSize: 12 }}
                              onClick={() => void handleImportPlaylistUrl()}
                              disabled={importingPlaylist || !importPlaylistUrl.trim()}
                              title="一鍵批量匯入 YouTube / YouTube Music 公開播放清單"
                            >
                              {importingPlaylist ? (
                                <Loader2 size={13} className="spin" />
                              ) : (
                                <Link2 size={13} />
                              )}
                              匯入
                            </button>
                          </div>

                          <label
                            className="secondary-btn"
                            style={{
                              width: "100%",
                              justifyContent: "center",
                              padding: "7px 10px",
                              fontSize: 12,
                              cursor: "pointer",
                            }}
                            title="從本機匯入 JSON 或 M3U / M3U8 歌單備份檔"
                          >
                            <Upload size={13} />
                            匯入本機 JSON / M3U 歌單檔
                            <input
                              type="file"
                              accept=".json,.m3u,.m3u8,application/json,audio/x-mpegurl"
                              style={{ display: "none" }}
                              onChange={(e) => {
                                void handleImportLocalPlaylistFile(e.target.files);
                                e.target.value = "";
                              }}
                            />
                          </label>

                          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                            {playlists.length === 0 ? (
                              <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "8px 2px" }}>
                                尚未建立任何個人歌單，可在上方新建、匯入 YouTube 歌單或上傳 JSON / M3U 檔。
                              </div>
                            ) : (
                              playlists.map((pl) => (
                                <button
                                  key={pl.id}
                                  type="button"
                                  className={`playlist-list-item ${activePlaylist?.id === pl.id ? "active" : ""}`}
                                  onClick={() => {
                                    setSelectedPlaylistId(pl.id);
                                    setRenamingPlaylist(false);
                                  }}
                                >
                                  {pl.coverUrl ? (
                                    <img
                                      src={pl.coverUrl}
                                      alt={pl.name}
                                      className="playlist-mini-cover"
                                    />
                                  ) : (
                                    <div className="playlist-mini-cover">
                                      <Music size={16} />
                                    </div>
                                  )}
                                  <div style={{ minWidth: 0, flex: 1 }}>
                                    <div className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>
                                      {pl.name}
                                    </div>
                                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                      {pl.tracks.length} 首曲目
                                    </div>
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="panel-card">
                          {!activePlaylist ? (
                            <div className="empty-state">
                              <ListMusic size={32} />
                              <div>建立或選擇一個歌單即可管理、排序、去重與匯出。</div>
                            </div>
                          ) : (
                            <>
                              <div className="section-header" style={{ marginBottom: 6 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
                                  {activePlaylist.coverUrl ? (
                                    <img
                                      src={activePlaylist.coverUrl}
                                      alt={activePlaylist.name}
                                      style={{
                                        width: 68,
                                        height: 68,
                                        borderRadius: 12,
                                        objectFit: "cover",
                                      }}
                                    />
                                  ) : (
                                    <div
                                      style={{
                                        width: 68,
                                        height: 68,
                                        borderRadius: 12,
                                        background: "rgba(255,255,255,0.08)",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                      }}
                                    >
                                      <ListMusic size={28} />
                                    </div>
                                  )}
                                  <div style={{ minWidth: 0 }}>
                                    {renamingPlaylist ? (
                                      <div style={{ display: "flex", gap: 6 }}>
                                        <input
                                          type="text"
                                          className="text-field"
                                          value={renamePlaylistName}
                                          onChange={(e) => setRenamePlaylistName(e.target.value)}
                                        />
                                        <button
                                          type="button"
                                          className="primary-btn"
                                          style={{ padding: "5px 10px", fontSize: 12 }}
                                          onClick={() => {
                                            const trimmed = renamePlaylistName.trim();
                                            if (trimmed) {
                                              commitPlaylists(
                                                playlists.map((p) =>
                                                  p.id === activePlaylist.id
                                                    ? { ...p, name: trimmed }
                                                    : p
                                                )
                                              );
                                              showToast(`已重新命名歌單為「${trimmed}」`);
                                            }
                                            setRenamingPlaylist(false);
                                          }}
                                        >
                                          確認
                                        </button>
                                      </div>
                                    ) : (
                                      <h2 className="section-title truncate">{activePlaylist.name}</h2>
                                    )}
                                    <p className="section-sub">
                                      共 {activePlaylist.tracks.length} 首曲目 · 支援拖曳調整順序
                                    </p>
                                  </div>
                                </div>

                                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                  {activePlaylist.tracks.length > 0 && (
                                    <button
                                      type="button"
                                      className="primary-btn"
                                      style={{ padding: "6px 12px", fontSize: 12 }}
                                      onClick={() =>
                                        playTrackFromList(
                                          displayedPlaylistTracks[0] ?? activePlaylist.tracks[0],
                                          displayedPlaylistTracks
                                        )
                                      }
                                    >
                                      <Play size={13} fill="currentColor" />
                                      播放
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="secondary-btn"
                                    style={{ padding: "6px 10px", fontSize: 12 }}
                                    onClick={() => {
                                      setRenamePlaylistName(activePlaylist.name);
                                      setRenamingPlaylist((v) => !v);
                                    }}
                                    title="重新命名"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                  <label
                                    className="secondary-btn"
                                    style={{ padding: "6px 10px", fontSize: 12, cursor: "pointer" }}
                                    title="上傳自訂歌單封面"
                                  >
                                    <ImagePlus size={13} />
                                    <input
                                      type="file"
                                      accept="image/*"
                                      style={{ display: "none" }}
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (!file) return;
                                        const reader = new FileReader();
                                        reader.onload = () => {
                                          if (typeof reader.result === "string") {
                                            commitPlaylists(
                                              playlists.map((p) =>
                                                p.id === activePlaylist.id
                                                  ? { ...p, coverUrl: reader.result as string }
                                                  : p
                                              )
                                            );
                                            showToast("已更新歌單自訂封面");
                                          }
                                        };
                                        reader.readAsDataURL(file);
                                        e.target.value = "";
                                      }}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    className="secondary-btn"
                                    style={{ padding: "6px 10px", fontSize: 12 }}
                                    onClick={() => handleDeduplicatePlaylist(activePlaylist.id)}
                                    title="一鍵移除重複歌曲"
                                  >
                                    <CopyCheck size={13} />
                                    去重
                                  </button>
                                  <button
                                    type="button"
                                    className="secondary-btn"
                                    style={{ padding: "6px 10px", fontSize: 12 }}
                                    onClick={() => {
                                      void exportPlaylistFile(activePlaylist, "json")
                                        .then((p) => showToast(`✅ 已匯出 JSON：${p}`))
                                        .catch((err) => showToast(`匯出失敗: ${String(err)}`, true));
                                    }}
                                    title="匯出為 JSON 備份"
                                  >
                                    <FileJson size={13} />
                                    JSON
                                  </button>
                                  <button
                                    type="button"
                                    className="secondary-btn"
                                    style={{ padding: "6px 10px", fontSize: 12 }}
                                    onClick={() => {
                                      void exportPlaylistFile(activePlaylist, "m3u")
                                        .then((p) => showToast(`✅ 已匯出 M3U：${p}`))
                                        .catch((err) => showToast(`匯出失敗: ${String(err)}`, true));
                                    }}
                                    title="匯出為 M3U 播放清單"
                                  >
                                    M3U
                                  </button>
                                  <button
                                    type="button"
                                    className="secondary-btn"
                                    style={{ padding: "6px 10px", fontSize: 12, color: "#fda4af" }}
                                    onClick={() => {
                                      const next = playlists.filter((p) => p.id !== activePlaylist.id);
                                      commitPlaylists(next);
                                      setSelectedPlaylistId(next[0]?.id ?? "");
                                      showToast(`已刪除歌單「${activePlaylist.name}」`);
                                    }}
                                    title="刪除歌單"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>

                              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                                <input
                                  type="text"
                                  className="text-field"
                                  style={{ flex: 1, minWidth: 160 }}
                                  placeholder="歌單內即時關鍵字過濾..."
                                  value={playlistFilter}
                                  onChange={(e) => setPlaylistFilter(e.target.value)}
                                />
                                <select
                                  className="text-field"
                                  value={playlistSort}
                                  onChange={(e) =>
                                    setPlaylistSort(e.target.value as "order" | "title" | "artist")
                                  }
                                >
                                  <option value="order" style={{ background: "#0d111d" }}>
                                    依加入順序（可拖曳）
                                  </option>
                                  <option value="title" style={{ background: "#0d111d" }}>
                                    依歌名排序
                                  </option>
                                  <option value="artist" style={{ background: "#0d111d" }}>
                                    依藝人排序
                                  </option>
                                </select>
                              </div>

                              {displayedPlaylistTracks.length === 0 ? (
                                <div className="empty-state" style={{ padding: 24 }}>
                                  <Music size={26} />
                                  <div>此歌單尚無符合條件的歌曲。</div>
                                </div>
                              ) : (
                                <TrackTable
                                  tracks={displayedPlaylistTracks}
                                  currentVideoId={currentTrack?.videoId}
                                  favoriteIds={favoriteIds}
                                  downloadingIds={downloadingIds}
                                  onPlayTrack={(t) => playTrackFromList(t, displayedPlaylistTracks)}
                                  onPlayNext={addTrackNext}
                                  onAddToQueue={addTrackToQueue}
                                  onToggleFavorite={toggleFavorite}
                                  onDownloadTrack={handleDownloadTrack}
                                  onClickArtist={(a) => void openEntityPage("artist", a)}
                                  onClickAlbum={(alb) => void openEntityPage("album", alb)}
                                  onRemoveAt={(idx) => {
                                    const targetTrack = displayedPlaylistTracks[idx];
                                    if (!targetTrack) return;
                                    commitPlaylists(
                                      playlists.map((p) =>
                                        p.id === activePlaylist.id
                                          ? {
                                              ...p,
                                              tracks: p.tracks.filter(
                                                (x) => x.videoId !== targetTrack.videoId
                                              ),
                                            }
                                          : p
                                      )
                                    );
                                  }}
                                  onReorder={
                                    playlistSort === "order" && !playlistFilter.trim()
                                      ? (fromIdx, toIdx) => {
                                          const reordered = [...activePlaylist.tracks];
                                          const [moved] = reordered.splice(fromIdx, 1);
                                          reordered.splice(toIdx, 0, moved);
                                          commitPlaylists(
                                            playlists.map((p) =>
                                              p.id === activePlaylist.id
                                                ? { ...p, tracks: reordered }
                                                : p
                                            )
                                          );
                                        }
                                      : undefined
                                  }
                                />
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {librarySubTab === "local" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                        <section className="panel-card">
                          <div className="section-header" style={{ marginBottom: 4 }}>
                            <div>
                              <h2 className="section-title">本機音樂庫與專輯牆</h2>
                              <p className="section-sub">
                                自動遞迴掃描（深度 6 層、上限 2000 首），解析 ID3 / FLAC Vorbis / MP4 標籤、ReplayGain、內嵌與資料夾封面
                              </p>
                            </div>
                            <label className="secondary-btn" style={{ padding: "6px 12px", fontSize: 12, cursor: "pointer" }}>
                              <FolderPlus size={14} />
                              單次選擇音檔
                              <input
                                type="file"
                                accept=".flac,.wav,.alac,.aiff,.m4a,.mp3,.ogg,.opus"
                                multiple
                                style={{ display: "none" }}
                                onChange={(e) => handleImportLocalLossless(e.target.files)}
                              />
                            </label>
                          </div>

                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <input
                              type="text"
                              className="text-field"
                              style={{ flex: 1, minWidth: 220 }}
                              placeholder="輸入音樂資料夾路徑（留空則自動掃描系統「音樂」資料夾）..."
                              value={localFolderPath}
                              onChange={(e) => setLocalFolderPath(e.target.value)}
                            />
                            <button
                              type="button"
                              className="primary-btn"
                              onClick={() => void handleScanLocalLibrary()}
                              disabled={scanningLocal}
                            >
                              {scanningLocal ? (
                                <Loader2 size={14} className="spin" />
                              ) : (
                                <FolderSearch size={14} />
                              )}
                              {scanningLocal ? "掃描中..." : "掃描本機音樂資料夾"}
                            </button>
                            {localTracks.length > 0 && (
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => playTrackFromList(localTracks[0], localTracks)}
                              >
                                <Play size={13} fill="currentColor" />
                                全部播放 ({localTracks.length})
                              </button>
                            )}
                          </div>

                          {localTracks.length > 0 && (
                            <div className="local-toolbar-row">
                              <div className="chip-row">
                                {(
                                  [
                                    ["albums", `專輯牆 (${localAlbums.length})`],
                                    ["tracks", `全部曲目 (${localFilteredTracks.length})`],
                                    ["artists", `藝人 (${localArtists.length})`],
                                  ] as const
                                ).map(([mode, label]) => (
                                  <button
                                    key={mode}
                                    type="button"
                                    className={`chip-btn ${localViewMode === mode ? "active" : ""}`}
                                    onClick={() => {
                                      setLocalViewMode(mode);
                                      setSelectedLocalAlbum(null);
                                    }}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                              <input
                                type="text"
                                className="text-field"
                                style={{ minWidth: 200, maxWidth: 280 }}
                                placeholder="篩選歌名、藝人或專輯..."
                                value={localSearchQuery}
                                onChange={(e) => setLocalSearchQuery(e.target.value)}
                              />
                            </div>
                          )}
                        </section>

                        {localTracks.length === 0 ? (
                          <div className="empty-state">
                            <FileMusic size={32} />
                            <div>尚未掃描到本機音檔，請輸入路徑並點擊「掃描本機音樂資料夾」。</div>
                          </div>
                        ) : localViewMode === "albums" ? (
                          selectedLocalAlbum ? (
                            (() => {
                              const albumObj = localAlbums.find((a) => a.name === selectedLocalAlbum);
                              if (!albumObj) return null;
                              return (
                                <div className="panel-card" style={{ gap: 14 }}>
                                  <div className="section-header" style={{ marginBottom: 4 }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
                                      <button
                                        type="button"
                                        className="secondary-btn"
                                        style={{ padding: "6px 10px", fontSize: 12 }}
                                        onClick={() => setSelectedLocalAlbum(null)}
                                      >
                                        <ArrowLeft size={14} /> 返回專輯牆
                                      </button>
                                      {albumObj.cover ? (
                                        <img src={albumObj.cover} alt={albumObj.name} className="album-detail-thumb" />
                                      ) : (
                                        <div className="album-detail-thumb album-thumb-fallback">
                                          <Disc3 size={28} />
                                        </div>
                                      )}
                                      <div style={{ minWidth: 0 }}>
                                        <h3 className="section-title truncate">{albumObj.name}</h3>
                                        <p className="section-sub truncate">
                                          {albumObj.artist}
                                          {albumObj.year ? ` · ${albumObj.year}` : ""} · 共 {albumObj.tracks.length} 首
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      className="primary-btn"
                                      onClick={() => playTrackFromList(albumObj.tracks[0], albumObj.tracks)}
                                    >
                                      <Play size={14} fill="currentColor" /> 播放專輯
                                    </button>
                                  </div>
                                  <TrackTable
                                    tracks={albumObj.tracks}
                                    currentVideoId={currentTrack?.videoId}
                                    favoriteIds={favoriteIds}
                                    playlists={playlists}
                                    onPlayTrack={(t) => playTrackFromList(t, albumObj.tracks)}
                                    onPlayNext={addTrackNext}
                                    onAddToQueue={addTrackToQueue}
                                    onToggleFavorite={toggleFavorite}
                                    onAddToPlaylist={handleAddTrackToPlaylist}
                                  />
                                </div>
                              );
                            })()
                          ) : (
                            <div className="album-wall-grid">
                              {localAlbums.map((alb) => (
                                <button
                                  key={alb.name}
                                  type="button"
                                  className="album-wall-card"
                                  onClick={() => setSelectedLocalAlbum(alb.name)}
                                >
                                  <div className="album-wall-cover-wrap">
                                    {alb.cover ? (
                                      <img src={alb.cover} alt={alb.name} className="album-wall-cover" />
                                    ) : (
                                      <div className="album-wall-cover album-thumb-fallback">
                                        <Disc3 size={36} />
                                      </div>
                                    )}
                                  </div>
                                  <div className="album-wall-title truncate">{alb.name}</div>
                                  <div className="album-wall-sub truncate">
                                    {alb.artist}
                                    {alb.year ? ` · ${alb.year}` : ""} · {alb.tracks.length} 首
                                  </div>
                                </button>
                              ))}
                            </div>
                          )
                        ) : localViewMode === "artists" ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                            {localArtists.map((art) => (
                              <div key={art.name} className="panel-card" style={{ gap: 10 }}>
                                <div className="section-header" style={{ marginBottom: 0 }}>
                                  <div style={{ minWidth: 0 }}>
                                    <h3 className="section-title truncate">{art.name}</h3>
                                    <p className="section-sub">{art.tracks.length} 首本機曲目</p>
                                  </div>
                                  <button
                                    type="button"
                                    className="secondary-btn"
                                    style={{ padding: "6px 12px", fontSize: 12 }}
                                    onClick={() => playTrackFromList(art.tracks[0], art.tracks)}
                                  >
                                    <Play size={13} fill="currentColor" /> 播放全部
                                  </button>
                                </div>
                                <TrackTable
                                  tracks={art.tracks}
                                  currentVideoId={currentTrack?.videoId}
                                  favoriteIds={favoriteIds}
                                  playlists={playlists}
                                  onPlayTrack={(t) => playTrackFromList(t, art.tracks)}
                                  onPlayNext={addTrackNext}
                                  onAddToQueue={addTrackToQueue}
                                  onToggleFavorite={toggleFavorite}
                                  onAddToPlaylist={handleAddTrackToPlaylist}
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <TrackTable
                            tracks={localFilteredTracks}
                            currentVideoId={currentTrack?.videoId}
                            favoriteIds={favoriteIds}
                            playlists={playlists}
                            onPlayTrack={(t) => playTrackFromList(t, localFilteredTracks)}
                            onPlayNext={addTrackNext}
                            onAddToQueue={addTrackToQueue}
                            onToggleFavorite={toggleFavorite}
                            onAddToPlaylist={handleAddTrackToPlaylist}
                          />
                        )}
                      </div>
                    )}

                    {librarySubTab === "stats" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                        <section className="capsule-grid">
                          <div className="capsule-stat-card">
                            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                              本月聆聽時長 ({currentMonthKey()})
                            </span>
                            <span className="capsule-stat-val tabular-nums">
                              {formatListenDuration(soundCapsuleData.monthSec)}
                            </span>
                          </div>
                          <div className="capsule-stat-card">
                            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                              累計總聆聽時長
                            </span>
                            <span className="capsule-stat-val tabular-nums">
                              {formatListenDuration(listeningStats.totalListenSeconds)}
                            </span>
                          </div>
                          <div className="capsule-stat-card">
                            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                              累計播放次數
                            </span>
                            <span className="capsule-stat-val tabular-nums">
                              {soundCapsuleData.totalPlays} 次
                            </span>
                          </div>
                        </section>

                        <section className="panel-card">
                          <h3 style={{ margin: 0, fontSize: 15 }}>最愛藝人排行 (Top Artists)</h3>
                          {soundCapsuleData.topArtists.length === 0 ? (
                            <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                              播放幾首歌曲後，系統將自動為您統計最常聆聽的藝人排行。
                            </div>
                          ) : (
                            <div className="chip-row">
                              {soundCapsuleData.topArtists.map(([artist, cnt], idx) => (
                                <button
                                  key={artist}
                                  type="button"
                                  className="chip-btn"
                                  onClick={() => void openEntityPage("artist", artist)}
                                >
                                  #{idx + 1} {artist} · {cnt} 次
                                </button>
                              ))}
                            </div>
                          )}
                        </section>

                        <section>
                          <div className="section-header">
                            <div>
                              <h2 className="section-title">最常播放歌曲 Top 10</h2>
                              <p className="section-sub">依本機累計播放次數自動排行</p>
                            </div>
                          </div>
                          {soundCapsuleData.topTracks.length === 0 ? (
                            <div className="empty-state" style={{ padding: 24 }}>
                              <BarChart3 size={28} />
                              <div>尚無足夠的播放統計資料。</div>
                            </div>
                          ) : (
                            <TrackTable
                              tracks={soundCapsuleData.topTracks.map((x) => ({
                                ...x.track,
                                album: `${x.track.album || "單曲"} · 播放 ${x.count} 次`,
                              }))}
                              currentVideoId={currentTrack?.videoId}
                              favoriteIds={favoriteIds}
                              downloadingIds={downloadingIds}
                              playlists={playlists}
                              onPlayTrack={(t) =>
                                playTrackFromList(
                                  t,
                                  soundCapsuleData.topTracks.map((x) => x.track)
                                )
                              }
                              onPlayNext={addTrackNext}
                              onAddToQueue={addTrackToQueue}
                              onToggleFavorite={toggleFavorite}
                              onDownloadTrack={handleDownloadTrack}
                              onClickArtist={(a) => void openEntityPage("artist", a)}
                              onAddToPlaylist={handleAddTrackToPlaylist}
                            />
                          )}
                        </section>
                      </div>
                    )}
                  </div>
                )}

                {/* SETTINGS, AUDIO QUALITY, INTEGRATIONS, AUTO-UPDATER & PLATFORM HONESTY */}
                {navTab === "settings" && (
                  <div className="settings-accordion-list">
                    {/* Group 1: Audio & Playback (Expanded by default) */}
                    <section className="settings-accordion">
                      <button
                        type="button"
                        className="settings-accordion-head"
                        onClick={() =>
                          setSettingsOpenGroups((prev) => ({ ...prev, audio: !prev.audio }))
                        }
                      >
                        <div className="settings-accordion-title">
                          <Sliders size={17} style={{ color: "var(--accent-secondary)" }} />
                          <span>音訊引擎、外觀與播放設定</span>
                        </div>
                        <span className="settings-accordion-chevron">
                          {settingsOpenGroups.audio ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                        </span>
                      </button>

                      {settingsOpenGroups.audio && (
                        <div className="settings-accordion-body">
                          <div className="settings-block">
                            <div className="settings-label">串流音質來源優先順序</div>
                            <p className="settings-help">
                              雲端串流來自 YouTube / YouTube Music（Opus / AAC 有損編碼）；如需真無損音質，請於「媒體庫 → 本機音樂庫」播放本機 FLAC / WAV / ALAC 音檔。
                            </p>
                            <div className="chip-row">
                              {(
                                [
                                  ["lossless", "最高位元率（Opus 48kHz 優先）"],
                                  ["high", "高音質（AAC / M4A）"],
                                  ["standard", "標準省流"],
                                ] as const
                              ).map(([q, lbl]) => (
                                <button
                                  key={q}
                                  type="button"
                                  className={`chip-btn ${audioQuality === q ? "active" : ""}`}
                                  onClick={() => setAudioQuality(q)}
                                >
                                  {lbl}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="auto-radio-card">
                            <div style={{ minWidth: 0 }}>
                              <div className="settings-toggle-title">
                                DSP 直通（繞過動態壓縮／限幅器）
                              </div>
                              <div className="settings-help" style={{ marginTop: 4 }}>
                                跳過 Web Audio 輸出端限幅器與動態壓縮，保留完整瞬態動態。注意：此開關不改變雲端串流原本的有損編碼格式。
                              </div>
                            </div>
                            <button
                              type="button"
                              className={`toggle-switch ${pureDirect ? "on" : ""}`}
                              onClick={() => {
                                const next = !pureDirect;
                                setPureDirect(next);
                                showToast(
                                  next
                                    ? "已啟用 DSP 直通（繞過動態壓縮／限幅器）"
                                    : "已啟用防破音安全限幅器 (Limiter)"
                                );
                              }}
                              aria-label="切換 DSP 直通（繞過動態壓縮限幅器）"
                            >
                              <span className="toggle-knob" />
                            </button>
                          </div>

                          <div className="auto-radio-card">
                            <div style={{ minWidth: 0 }}>
                              <div className="settings-toggle-title">
                                動態響度壓縮 (Dynamic Loudness Compressor)
                              </div>
                              <div className="settings-help" style={{ marginTop: 4 }}>
                                適合夜間或背景聆聽；若希望依曲目標籤準確平衡音量，建議前往「音效控制」啟用 ReplayGain。
                              </div>
                            </div>
                            <button
                              type="button"
                              className={`toggle-switch ${loudnessNorm ? "on" : ""}`}
                              onClick={() => setLoudnessNorm((v) => !v)}
                              aria-label="切換動態響度壓縮"
                            >
                              <span className="toggle-knob" />
                            </button>
                          </div>

                          <div className="settings-block">
                            <div className="settings-label">底部播放列資訊顯示</div>
                            <div className="chip-row">
                              {(
                                [
                                  ["lyrics", "即時單句同步歌詞"],
                                  ["spectrum", "迷你即時 FFT 頻譜"],
                                  ["off", "精簡隱藏"],
                                ] as const
                              ).map(([mode, lbl]) => (
                                <button
                                  key={mode}
                                  type="button"
                                  className={`chip-btn ${playerBarMode === mode ? "active" : ""}`}
                                  onClick={() => setPlayerBarMode(mode)}
                                >
                                  {lbl}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="settings-block">
                            <div className="settings-label">介面外觀風格</div>
                            <div className="chip-row">
                              <button
                                type="button"
                                className={`chip-btn ${glassMode === "acrylic" ? "active" : ""}`}
                                onClick={() => setGlassMode("acrylic")}
                              >
                                質感深色霧面 (Acrylic / Mica)
                              </button>
                              <button
                                type="button"
                                className={`chip-btn ${glassMode === "lite" ? "active" : ""}`}
                                onClick={() => setGlassMode("lite")}
                              >
                                純淨極簡深黑 (Solid)
                              </button>
                            </div>
                          </div>

                          {streamInfo && (
                            <div className="settings-readout-box">
                              <div className="info-kv">
                                <span className="info-k">目前實際格式與位元率</span>
                                <span className="info-v">
                                  {streamInfo.acodec.toUpperCase()} · {streamInfo.abr} · {streamInfo.sampleRate}
                                </span>
                              </div>
                              <div className="info-kv">
                                <span className="info-k">DSP 輸出路徑 / 來源引擎</span>
                                <span className="info-v">
                                  {loudnessNorm
                                    ? "動態響度壓縮"
                                    : pureDirect
                                      ? "DSP 直通（繞過限幅器）"
                                      : "防破音限幅器"}{" "}
                                  · {streamInfo.engineUsed}
                                </span>
                              </div>
                              <div className="info-kv">
                                <span className="info-k">ReplayGain 增益</span>
                                <span className="info-v tabular-nums">
                                  {replayGainMode === "off"
                                    ? "已關閉"
                                    : `${replayGainResult.appliedDb > 0 ? "+" : ""}${replayGainResult.appliedDb.toFixed(2)} dB`}
                                </span>
                              </div>
                            </div>
                          )}

                          <div className="auto-radio-card">
                            <div style={{ minWidth: 0 }}>
                              <div className="settings-toggle-title">
                                關閉視窗時縮小至系統匣 (背景播放)
                              </div>
                              <div className="settings-help" style={{ marginTop: 4 }}>
                                桌面版點擊右上角關閉時保留常駐列與系統媒體控制。
                              </div>
                            </div>
                            <button
                              type="button"
                              className={`toggle-switch ${closeToTray ? "on" : ""}`}
                              onClick={() => {
                                const next = !closeToTray;
                                setCloseToTray(next);
                                void setCloseToTrayCmd(next).catch(() => {});
                                showToast(next ? "已啟用縮小至系統匣背景播放" : "關閉視窗時將直接退出程式");
                              }}
                              aria-label="切換關閉時最小化至系統匣"
                            >
                              <span className="toggle-knob" />
                            </button>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Group 2: Desktop Lyrics, Discord RPC & Last.fm */}
                    <section className="settings-accordion">
                      <button
                        type="button"
                        className="settings-accordion-head"
                        onClick={() =>
                          setSettingsOpenGroups((prev) => ({
                            ...prev,
                            integrations: !prev.integrations,
                          }))
                        }
                      >
                        <div className="settings-accordion-title">
                          <PictureInPicture2 size={17} style={{ color: "var(--accent-secondary)" }} />
                          <span>桌面歌詞、Discord Rich Presence 與 Last.fm</span>
                        </div>
                        <span className="settings-accordion-chevron">
                          {settingsOpenGroups.integrations ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                        </span>
                      </button>

                      {settingsOpenGroups.integrations && (
                        <div className="settings-accordion-body">
                          <div className="auto-radio-card">
                            <div style={{ minWidth: 0 }}>
                              <div className="settings-toggle-title">桌面懸浮歌詞視窗（桌面版）</div>
                              <div className="settings-help" style={{ marginTop: 4 }}>
                                開啟可自由拖曳、調整字體大小與置頂鎖定的獨立無邊框歌詞條。
                              </div>
                            </div>
                            <button
                              type="button"
                              className="secondary-btn"
                              style={{ padding: "7px 12px", fontSize: 12.5, flexShrink: 0 }}
                              onClick={() => void handleToggleDesktopLyrics()}
                            >
                              {desktopLyricsOpen ? "關閉桌面歌詞" : "開啟桌面歌詞"}
                            </button>
                          </div>

                          <div className="settings-subcard">
                            <div className="auto-radio-card" style={{ padding: 0, background: "transparent", border: "none" }}>
                              <div style={{ minWidth: 0 }}>
                                <div className="settings-toggle-title">Discord Rich Presence（桌面版 IPC）</div>
                                <div className="settings-help" style={{ marginTop: 4 }}>
                                  透過本機 Discord IPC 顯示「正在聆聽」曲目與進度；請填入您的 Discord Application Client ID。
                                </div>
                              </div>
                              <button
                                type="button"
                                className={`toggle-switch ${discordRpcEnabled ? "on" : ""}`}
                                onClick={() => {
                                  const next = !discordRpcEnabled;
                                  setDiscordRpcEnabled(next);
                                  if (!next && discordClientId.trim()) {
                                    discordClearPresence(discordClientId).catch(() => {});
                                  }
                                }}
                                aria-label="切換 Discord Rich Presence"
                              >
                                <span className="toggle-knob" />
                              </button>
                            </div>
                            <input
                              type="text"
                              className="text-field"
                              placeholder="Discord Application Client ID（例如 123456789012345678）"
                              value={discordClientId}
                              onChange={(e) => setDiscordClientId(e.target.value)}
                            />
                          </div>

                          <div className="settings-subcard">
                            <div className="auto-radio-card" style={{ padding: 0, background: "transparent", border: "none" }}>
                              <div style={{ minWidth: 0 }}>
                                <div className="settings-toggle-title">
                                  Last.fm Scrobble
                                  {lastfmSessionKey && lastfmUsername ? ` · 已連線 (${lastfmUsername})` : ""}
                                </div>
                                <div className="settings-help" style={{ marginTop: 4 }}>
                                  曲目播放達 50% 或 4 分鐘自動記錄至 Last.fm；密碼僅用於單次換取 Session Key，絕不寫入本機設定檔。
                                </div>
                              </div>
                              <button
                                type="button"
                                className={`toggle-switch ${lastfmEnabled ? "on" : ""}`}
                                onClick={() => setLastfmEnabled((v) => !v)}
                                aria-label="切換 Last.fm Scrobble"
                              >
                                <span className="toggle-knob" />
                              </button>
                            </div>

                            <div className="settings-form-grid">
                              <input
                                type="text"
                                className="text-field"
                                placeholder="Last.fm API Key"
                                value={lastfmApiKey}
                                onChange={(e) => setLastfmApiKey(e.target.value)}
                              />
                              <input
                                type="password"
                                className="text-field"
                                placeholder="Last.fm API Secret"
                                value={lastfmApiSecret}
                                onChange={(e) => setLastfmApiSecret(e.target.value)}
                              />
                              <input
                                type="text"
                                className="text-field"
                                placeholder="Last.fm 使用者名稱"
                                value={lastfmUsername}
                                onChange={(e) => setLastfmUsername(e.target.value)}
                              />
                              <input
                                type="password"
                                className="text-field"
                                placeholder="密碼（僅單次登入換取 Token，不儲存）"
                                value={lastfmPasswordInput}
                                onChange={(e) => setLastfmPasswordInput(e.target.value)}
                              />
                            </div>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="primary-btn"
                                style={{ padding: "7px 14px", fontSize: 12.5 }}
                                disabled={lastfmAuthLoading}
                                onClick={() => void handleLastfmLogin()}
                              >
                                {lastfmAuthLoading ? <Loader2 size={14} className="spin" /> : null}
                                {lastfmSessionKey ? "重新登入 Last.fm" : "登入取得 Session Key"}
                              </button>
                              {lastfmSessionKey && (
                                <button
                                  type="button"
                                  className="secondary-btn"
                                  style={{ padding: "7px 12px", fontSize: 12.5 }}
                                  onClick={() => {
                                    setLastfmSessionKey("");
                                    setLastfmEnabled(false);
                                    showToast("已登出 Last.fm");
                                  }}
                                >
                                  清除連線
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Group 3: Audio Cache & Offline Space */}
                    <section className="settings-accordion">
                      <button
                        type="button"
                        className="settings-accordion-head"
                        onClick={() =>
                          setSettingsOpenGroups((prev) => ({ ...prev, cache: !prev.cache }))
                        }
                      >
                        <div className="settings-accordion-title">
                          <HardDrive size={17} style={{ color: "var(--accent-secondary)" }} />
                          <span>音訊智慧快取與離線空間</span>
                        </div>
                        <span className="settings-accordion-chevron">
                          {settingsOpenGroups.cache ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                        </span>
                      </button>

                      {settingsOpenGroups.cache && (
                        <div className="settings-accordion-body">
                          <div className="info-kv">
                            <span className="info-k">已快取曲目數</span>
                            <span className="info-v tabular-nums">
                              {cacheStats ? `${cacheStats.entryCount} 首` : "統計中..."}
                            </span>
                          </div>
                          <div className="info-kv">
                            <span className="info-k">快取佔用空間 / LRU 上限</span>
                            <span className="info-v tabular-nums">
                              {cacheStats
                                ? `${formatBytes(cacheStats.totalBytes)} / ${formatBytes(cacheStats.maxBytes)}`
                                : "0 B / 2.00 GB"}
                            </span>
                          </div>
                          {cacheStats?.cacheDir && (
                            <div className="settings-block">
                              <div className="settings-label">快取資料夾完整路徑</div>
                              <div className="path-copy-box">
                                <code>{cacheStats.cacheDir}</code>
                                <button
                                  type="button"
                                  className="secondary-btn"
                                  style={{ padding: "5px 10px", fontSize: 12, flexShrink: 0 }}
                                  onClick={() => {
                                    void navigator.clipboard
                                      ?.writeText(cacheStats.cacheDir)
                                      .then(() => showToast("已複製快取資料夾路徑"))
                                      .catch(() => showToast("複製路徑失敗", true));
                                  }}
                                >
                                  <Copy size={13} /> 複製
                                </button>
                              </div>
                            </div>
                          )}
                          <p className="settings-help">
                            曲目播放或緩衝達 80% 後自動寫入本機快取，重播即時開啟不重抓網路；超出 2 GB 上限時依 LRU 機制清除最久未播音檔。
                          </p>
                          <div>
                            <button
                              type="button"
                              className="secondary-btn"
                              style={{ padding: "7px 12px", fontSize: 12.5 }}
                              onClick={() => {
                                void clearAudioCache()
                                  .then(() => {
                                    showToast("已清空本機串流音訊快取");
                                    void refreshEngineStatus();
                                  })
                                  .catch((err) => showToast(`清理快取失敗: ${String(err)}`, true));
                              }}
                            >
                              <Trash2 size={13} />
                              清理音訊快取
                            </button>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Group 4: App & Core Updates */}
                    <section className="settings-accordion">
                      <button
                        type="button"
                        className="settings-accordion-head"
                        onClick={() =>
                          setSettingsOpenGroups((prev) => ({ ...prev, updates: !prev.updates }))
                        }
                      >
                        <div className="settings-accordion-title">
                          <ArrowUpCircle size={17} style={{ color: "var(--accent-secondary)" }} />
                          <span>版本檢查與串流核心更新</span>
                          {(updateStatus?.appUpdateAvailable || updateStatus?.ytdlpUpdateAvailable) && (
                            <span className="nav-badge dj" style={{ marginLeft: 4 }}>NEW</span>
                          )}
                        </div>
                        <span className="settings-accordion-chevron">
                          {settingsOpenGroups.updates ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                        </span>
                      </button>

                      {settingsOpenGroups.updates && (
                        <div className="settings-accordion-body">
                          <div className="info-kv">
                            <span className="info-k">AetherMusic 目前版本</span>
                            <span className="info-v tabular-nums">
                              v{updateStatus?.currentAppVersion || appVersion}
                              {updateStatus?.latestAppVersion && updateStatus.appUpdateAvailable
                                ? ` → 最新 v${updateStatus.latestAppVersion}`
                                : updateStatus?.latestAppVersion
                                  ? "（已是最新）"
                                  : ""}
                            </span>
                          </div>
                          <div className="info-kv">
                            <span className="info-k">串流核心 (yt-dlp / InnerTube)</span>
                            <span className="info-v tabular-nums">
                              {updateStatus?.ytdlpCurrentVersion || engineStatus?.ytdlpVersion || "Rust InnerTube"}
                              {updateStatus?.ytdlpLatestVersion && updateStatus.ytdlpUpdateAvailable
                                ? ` → 最新 ${updateStatus.ytdlpLatestVersion}`
                                : ""}
                            </span>
                          </div>
                          {updateStatus?.releaseNotes && (
                            <div className="path-copy-box">
                              <code>{updateStatus.releaseNotes}</code>
                            </div>
                          )}

                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            <button
                              type="button"
                              className="secondary-btn"
                              style={{ padding: "8px 14px", fontSize: 12.5 }}
                              onClick={() => void handleCheckUpdates(false)}
                              disabled={checkingUpdate}
                            >
                              <RefreshCw size={13} className={checkingUpdate ? "spin" : ""} />
                              檢查更新
                            </button>
                            {updateStatus?.appUpdateAvailable && (
                              <button
                                type="button"
                                className="primary-btn"
                                style={{ padding: "8px 14px", fontSize: 12.5 }}
                                onClick={() => void handleRunAppUpdate()}
                                disabled={updatingApp || updatingCore}
                              >
                                {updatingApp ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                                {updatingApp
                                  ? "下載並安裝更新中..."
                                  : `一鍵更新 AetherMusic v${updateStatus.latestAppVersion}`}
                              </button>
                            )}
                            <button
                              type="button"
                              className={updateStatus?.appUpdateAvailable ? "secondary-btn" : "primary-btn"}
                              style={{ padding: "8px 14px", fontSize: 12.5 }}
                              onClick={() => void handleRunCoreUpdate()}
                              disabled={updatingCore || updatingApp}
                            >
                              {updatingCore ? <Loader2 size={14} className="spin" /> : <ArrowUpCircle size={14} />}
                              {updatingCore ? "更新串流核心中..." : "一鍵更新串流核心"}
                            </button>
                            {updateStatus?.releaseUrl && (
                              <button
                                type="button"
                                className="secondary-btn"
                                style={{ padding: "8px 14px", fontSize: 12.5 }}
                                onClick={() => void handleOpenExternalUrl(updateStatus.releaseUrl)}
                              >
                                前往 GitHub Releases
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Group 5: Platform Honesty, Engine Diagnostics & GPL-3.0 */}
                    <section className="settings-accordion">
                      <button
                        type="button"
                        className="settings-accordion-head"
                        onClick={() =>
                          setSettingsOpenGroups((prev) => ({ ...prev, system: !prev.system }))
                        }
                      >
                        <div className="settings-accordion-title">
                          <ShieldCheck size={17} style={{ color: "var(--accent-secondary)" }} />
                          <span>系統診斷、平台支援說明與 GPL-3.0 授權</span>
                        </div>
                        <span className="settings-accordion-chevron">
                          {settingsOpenGroups.system ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                        </span>
                      </button>

                      {settingsOpenGroups.system && (
                        <div className="settings-accordion-body">
                          <div className="info-kv">
                            <span className="info-k">目前執行環境</span>
                            <span className="info-v">
                              {engineStatus ? `${engineStatus.platform} / ${engineStatus.arch}` : "偵測中"}
                            </span>
                          </div>
                          <div className="info-kv">
                            <span className="info-k">主力支援平台</span>
                            <span className="info-v">Windows / Linux / Android</span>
                          </div>
                          <div className="info-kv">
                            <span className="info-k">macOS / iOS 狀態</span>
                            <span className="info-v">macOS 社群實驗版（無實機測試）· iOS 不支援</span>
                          </div>
                          <div className="info-kv">
                            <span className="info-k">全域快捷鍵</span>
                            <span className="info-v">Ctrl/Cmd+Alt+Space (播放) · M (迷你視窗)</span>
                          </div>
                          <div className="info-kv">
                            <span className="info-k">本地 Range 代理伺服器</span>
                            <span className="info-v tabular-nums">
                              {engineStatus?.proxyPort
                                ? `http://127.0.0.1:${engineStatus.proxyPort}`
                                : "未啟動"}
                            </span>
                          </div>

                          {engineStatus?.ytdlpPath && (
                            <div className="settings-block">
                              <div className="settings-label">yt-dlp 執行檔完整路徑</div>
                              <div className="path-copy-box">
                                <code>{engineStatus.ytdlpPath}</code>
                                <button
                                  type="button"
                                  className="secondary-btn"
                                  style={{ padding: "5px 10px", fontSize: 12, flexShrink: 0 }}
                                  onClick={() => {
                                    void navigator.clipboard
                                      ?.writeText(engineStatus.ytdlpPath)
                                      .then(() => showToast("已複製 yt-dlp 路徑"))
                                      .catch(() => showToast("複製路徑失敗", true));
                                  }}
                                >
                                  <Copy size={13} /> 複製
                                </button>
                              </div>
                            </div>
                          )}

                          <p className="settings-help">
                            採用 <strong>GNU General Public License v3.0 (GPL-3.0)</strong> 開源授權發佈。若需協助回報 Android 播放除錯紀錄，可連接 USB 後執行 <code>adb logcat -s AetherMusic</code>。
                          </p>
                          <div className="path-copy-box">
                            <code>https://github.com/hankyleisplay/AetherMusic</code>
                            <button
                              type="button"
                              className="secondary-btn"
                              style={{ padding: "5px 10px", fontSize: 12, flexShrink: 0 }}
                              onClick={() => void refreshEngineStatus(true, true)}
                              disabled={detectingEngine}
                            >
                              <RefreshCw size={13} className={detectingEngine ? "spin" : ""} />
                              {detectingEngine ? "偵測中..." : "重新偵測引擎"}
                            </button>
                          </div>
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>
            </main>

            {/* Right Persistent Panel (Queue + Song Info ONLY — Lyrics Deduplicated) */}
            {sidePanelOpen && (
              <aside className="side-panel">
                <div className="side-panel-tabs">
                  <button
                    type="button"
                    className={`side-tab-btn ${sideTab === "queue" ? "active" : ""}`}
                    onClick={() => setSideTab("queue")}
                  >
                    佇列 ({queue.length})
                  </button>
                  <button
                    type="button"
                    className={`side-tab-btn ${sideTab === "info" ? "active" : ""}`}
                    onClick={() => setSideTab("info")}
                  >
                    歌曲資訊
                  </button>
                </div>

                <div className="side-panel-body">
                  {sideTab === "queue" && (
                    <>
                      <div className="auto-radio-card">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 5 }}>
                            <Sparkles size={13} style={{ color: "var(--accent-secondary)" }} />
                            <span>自動推薦接續播放</span>
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 2 }}>
                            佇列播完時由 YTMAPI 自動載入
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`toggle-switch ${autoRadio ? "on" : ""}`}
                          onClick={() => setAutoRadio((v) => !v)}
                          aria-label="切換自動推薦"
                        >
                          <span className="toggle-knob" />
                        </button>
                      </div>

                      {currentTrack && !currentTrack.localFileUrl && !currentTrack.localFilePath && (
                        <button
                          type="button"
                          className="secondary-btn"
                          style={{ width: "100%", justifyContent: "center", fontSize: 12, padding: "7px 12px" }}
                          onClick={() => void appendRecommendations(currentTrack.videoId, false)}
                          disabled={fetchingRecs}
                        >
                          {fetchingRecs ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                          <span>{fetchingRecs ? "正在推薦..." : "立即擴充相關推薦曲目"}</span>
                        </button>
                      )}

                      {queue.length === 0 ? (
                        <div className="empty-state" style={{ padding: "28px 10px" }}>
                          <ListMusic size={26} />
                          <div style={{ fontSize: 12.5 }}>佇列尚無歌曲</div>
                        </div>
                      ) : (
                        queue.map((track, idx) => {
                          const isCur = idx === currentIndex;
                          return (
                            <div
                              key={`${track.videoId}-${idx}`}
                              className={`queue-item ${isCur ? "current" : ""}`}
                              onDoubleClick={() => void playQueueIndex(idx, false)}
                            >
                              <AlbumArt
                                thumbnailUrl={track.thumbnailUrl}
                                videoId={track.videoId}
                                title={track.title}
                                artist={track.artist}
                                className="queue-thumb"
                              />
                              <div
                                className="queue-info"
                                style={{ cursor: "pointer" }}
                                onClick={() => void playQueueIndex(idx, false)}
                              >
                                <div className="truncate" style={{ fontSize: 12.5, fontWeight: 600 }}>
                                  {track.title}
                                </div>
                                <div className="truncate" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                                  {track.artist}
                                </div>
                                {track.isAutoRecommended && (
                                  <span className="auto-tag">
                                    <Sparkles size={9} /> 自動推薦
                                  </span>
                                )}
                              </div>
                              {!track.localFileUrl &&
                                !track.localFilePath &&
                                !track.videoId.startsWith("local-") && (
                                  <button
                                    type="button"
                                    className="action-icon-btn"
                                    title="下載離線音檔 (含封面與標籤)"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleDownloadTrack(track);
                                    }}
                                    disabled={downloadingIds.has(track.videoId)}
                                  >
                                    {downloadingIds.has(track.videoId) ? (
                                      <Loader2 size={13} className="spin" />
                                    ) : (
                                      <Download size={13} />
                                    )}
                                  </button>
                                )}
                              <button
                                type="button"
                                className="action-icon-btn"
                                title="移除"
                                onClick={() => removeFromQueue(idx)}
                              >
                                <X size={13} />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </>
                  )}

                  {sideTab === "info" && (
                    <>
                      {!currentTrack ? (
                        <div className="empty-state">
                          <Info size={26} />
                          <div style={{ fontSize: 12.5 }}>播放歌曲後將顯示曲目詳細資訊與音訊規格</div>
                        </div>
                      ) : (
                        <>
                          <div className="info-card">
                            <AlbumArt
                              thumbnailUrl={songDetail?.thumbnailUrl || currentTrack.thumbnailUrl}
                              videoId={currentTrack.videoId}
                              title={songDetail?.title || currentTrack.title}
                              artist={songDetail?.artist || currentTrack.artist}
                              style={{
                                width: "100%",
                                aspectRatio: "1 / 1",
                                borderRadius: 10,
                                objectFit: "cover",
                              }}
                            />
                            <div style={{ fontSize: 15, fontWeight: 700 }}>
                              {songDetail?.title || currentTrack.title}
                            </div>
                            <button
                              type="button"
                              className="entity-link"
                              style={{ fontSize: 12.5, color: "var(--text-secondary)" }}
                              onClick={() =>
                                void openEntityPage("artist", songDetail?.artist || currentTrack.artist)
                              }
                            >
                              {songDetail?.artist || currentTrack.artist}
                            </button>
                            <div className="info-kv">
                              <span className="info-k">專輯</span>
                              <span className="info-v truncate">
                                {songDetail?.album || currentTrack.album || "單曲 / 未分類"}
                              </span>
                            </div>
                            <div className="info-kv">
                              <span className="info-k">播放熱度</span>
                              <span className="info-v">{songDetail?.viewCountText || "—"}</span>
                            </div>
                            <div className="info-kv">
                              <span className="info-k">音訊規格</span>
                              <span className="info-v">
                                {streamInfo
                                  ? `${streamInfo.acodec.toUpperCase()} · ${streamInfo.abr} · ${streamInfo.sampleRate}`
                                  : "解析中"}
                              </span>
                            </div>
                            <div className="info-kv">
                              <span className="info-k">串流引擎</span>
                              <span className="info-v">{streamInfo?.engineUsed || "—"}</span>
                            </div>
                          </div>

                          {songDetail && songDetail.relatedTracks.length > 0 && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 600,
                                  color: "var(--text-secondary)",
                                  padding: "4px 2px",
                                }}
                              >
                                YTMAPI 相關歌曲推薦
                              </div>
                              {songDetail.relatedTracks.slice(0, 8).map((rel) => (
                                <div
                                  key={rel.videoId}
                                  className="queue-item"
                                  onClick={() => playSingleTrack(rel)}
                                  style={{ cursor: "pointer" }}
                                >
                                  <AlbumArt
                                    thumbnailUrl={rel.thumbnailUrl}
                                    videoId={rel.videoId}
                                    title={rel.title}
                                    artist={rel.artist}
                                    className="queue-thumb"
                                  />
                                  <div className="queue-info">
                                    <div className="truncate" style={{ fontSize: 12.5, fontWeight: 600 }}>
                                      {rel.title}
                                    </div>
                                    <div
                                      className="truncate"
                                      style={{ fontSize: 11.5, color: "var(--text-secondary)" }}
                                    >
                                      {rel.artist}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className="action-icon-btn"
                                    title="加入佇列"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      addTrackToQueue(rel);
                                    }}
                                  >
                                    <Plus size={13} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              </aside>
            )}
          </div>

          {/* Sleep Timer Popover */}
          {sleepMenuOpen && (
            <div className="sleep-popover">
              <div className="playlist-popover-title" style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <Clock size={12} />
                睡眠定時器（時間戳計時 · 結束前 10 秒漸弱）
              </div>
              {([15, 30, 45, 60] as const).map((mins) => (
                <button
                  key={mins}
                  type="button"
                  className="playlist-popover-item"
                  onClick={() => startSleepTimer(mins)}
                >
                  {mins} 分鐘後停止
                </button>
              ))}
              <button
                type="button"
                className="playlist-popover-item"
                onClick={() => startSleepTimer("track")}
              >
                播完當前歌曲後停止
              </button>
              {sleepState.mode !== "off" && (
                <button
                  type="button"
                  className="playlist-popover-item"
                  style={{ color: "#fda4af" }}
                  onClick={() => startSleepTimer("off")}
                >
                  關閉定時器
                  {sleepState.mode === "timer" ? `（剩餘 ${formatTime(sleepRemainingSec)}）` : "（播完本首）"}
                </button>
              )}
            </div>
          )}

          {/* Bottom Fixed Transport Bar with Inline Lyric / Mini FFT Slot */}
          <footer className="player-bar">
            <div className="player-left">
              {currentTrack ? (
                <>
                  <AlbumArt
                    thumbnailUrl={currentTrack.thumbnailUrl}
                    videoId={currentTrack.videoId}
                    title={currentTrack.title}
                    artist={currentTrack.artist}
                    className="player-cover"
                    onClick={() => setNavTab("lyrics")}
                    style={{ cursor: "pointer" }}
                  />
                  <div className="player-track-meta">
                    <div
                      className="player-title truncate"
                      title={currentTrack.title}
                      onClick={() => setNavTab("lyrics")}
                      style={{ cursor: "pointer" }}
                    >
                      {currentTrack.title}
                    </div>
                    <div className="player-artist-row">
                      <button
                        type="button"
                        className="player-artist entity-link truncate"
                        title={currentTrack.artist}
                        onClick={() => void openEntityPage("artist", currentTrack.artist)}
                      >
                        {currentTrack.artist}
                      </button>
                      {streamInfo && (
                        <span className="quality-badge">
                          {streamInfo.engineUsed === "local-file" ||
                          streamInfo.engineUsed === "local-proxy"
                            ? streamInfo.acodec.toUpperCase()
                            : `${streamInfo.acodec.toUpperCase()} · ${streamInfo.abr}`}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`action-icon-btn ${favoriteIds.has(currentTrack.videoId) ? "liked" : ""}`}
                    title="收藏 / 取消收藏"
                    onClick={() => toggleFavorite(currentTrack)}
                  >
                    <Heart
                      size={16}
                      fill={favoriteIds.has(currentTrack.videoId) ? "currentColor" : "none"}
                    />
                  </button>
                  {!currentTrack.localFileUrl &&
                    !currentTrack.localFilePath &&
                    !currentTrack.videoId.startsWith("local-") && (
                      <button
                        type="button"
                        className="action-icon-btn"
                        title="下載離線音檔 (含封面與標籤)"
                        onClick={() => void handleDownloadTrack(currentTrack)}
                        disabled={downloadingIds.has(currentTrack.videoId)}
                      >
                        {downloadingIds.has(currentTrack.videoId) ? (
                          <Loader2 size={15} className="spin" />
                        ) : (
                          <Download size={15} />
                        )}
                      </button>
                    )}
                </>
              ) : (
                <div className="player-track-meta">
                  <div className="player-title truncate">AetherMusic v{appVersion}</div>
                  <div className="player-artist truncate">跨平臺音樂播放器 · 雲端串流與本機音樂庫</div>
                </div>
              )}
            </div>

            <div className="player-center">
              <div className="transport-controls">
                <button
                  type="button"
                  className={`ctrl-btn ${shuffle ? "active" : ""}`}
                  title="隨機播放"
                  onClick={() => setShuffle((s) => !s)}
                >
                  <Shuffle size={16} />
                </button>
                <button
                  type="button"
                  className="ctrl-btn"
                  title="上一首"
                  onClick={handlePrev}
                  disabled={!currentTrack}
                >
                  <SkipBack size={18} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className="play-main-btn"
                  title={isPlaying ? "暫停 (Space)" : "播放 (Space)"}
                  onClick={() => void togglePlayPause()}
                >
                  {isBuffering ? (
                    <Loader2 size={18} className="spin" />
                  ) : isPlaying ? (
                    <Pause size={18} fill="currentColor" />
                  ) : (
                    <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
                  )}
                </button>
                <button
                  type="button"
                  className="ctrl-btn"
                  title="下一首"
                  onClick={() => void handleNext(crossfadeSec > 0)}
                  disabled={!currentTrack}
                >
                  <SkipForward size={18} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className={`ctrl-btn ${repeatMode !== "off" ? "active" : ""}`}
                  title={`重複模式: ${repeatMode === "off" ? "關閉" : repeatMode === "all" ? "列表循環" : "單曲循環"}`}
                  onClick={cycleRepeatMode}
                >
                  {repeatMode === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
                </button>
              </div>

              <div className="progress-row">
                <span className="time-label tabular-nums">{formatTime(currentTime)}</span>
                <input
                  type="range"
                  className="range-slider"
                  min={0}
                  max={duration > 0 ? duration : 100}
                  step={0.1}
                  value={Math.min(currentTime, duration > 0 ? duration : 100)}
                  style={{ "--progress": `${progressPct}%` } as React.CSSProperties}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  disabled={!currentTrack}
                />
                <span className="time-label tabular-nums">{formatTime(duration)}</span>
              </div>
            </div>

            <div className="player-right">
              {playerBarMode === "lyrics" && currentLyricText ? (
                <button
                  type="button"
                  className="player-inline-lyric desktop-only truncate"
                  title="點擊開啟完整同步歌詞"
                  onClick={() => setNavTab("lyrics")}
                >
                  ♪ {currentLyricText}
                </button>
              ) : playerBarMode === "spectrum" ? (
                <SpectrumCanvas
                  analyser={analyser}
                  isPlaying={isPlaying}
                  variant="mini"
                  mode={visualizerStyle}
                />
              ) : null}
              <button
                type="button"
                className={`ctrl-btn ${sleepState.mode !== "off" ? "active" : ""}`}
                title={
                  sleepState.mode === "timer"
                    ? `睡眠定時剩餘 ${formatTime(sleepRemainingSec)}`
                    : sleepState.mode === "track"
                      ? "播完本首停止"
                      : "睡眠定時器"
                }
                onClick={() => setSleepMenuOpen((v) => !v)}
              >
                <Moon size={16} />
              </button>
              <button
                type="button"
                className={`ctrl-btn desktop-only ${navTab === "eq" ? "active" : ""}`}
                title="音效控制（10 段 EQ / AutoEq / ReplayGain）"
                onClick={() => setNavTab(navTab === "eq" ? "home" : "eq")}
              >
                <Sliders size={16} />
              </button>
              <button
                type="button"
                className={`ctrl-btn desktop-only ${navTab === "lyrics" ? "active" : ""}`}
                title="動態歌詞視圖"
                onClick={() => setNavTab(navTab === "lyrics" ? "home" : "lyrics")}
              >
                <Mic2 size={16} />
              </button>
              <button
                type="button"
                className={`ctrl-btn desktop-only ${sidePanelOpen && sideTab === "queue" ? "active" : ""}`}
                title="播放佇列面板"
                onClick={() => {
                  if (!sidePanelOpen) {
                    setSidePanelOpen(true);
                    setSideTab("queue");
                  } else if (sideTab !== "queue") {
                    setSideTab("queue");
                  } else {
                    setSidePanelOpen(false);
                  }
                }}
              >
                <ListMusic size={16} />
              </button>
              <div className="volume-wrap">
                <button
                  type="button"
                  className="ctrl-btn"
                  title={muted ? "取消靜音" : "靜音"}
                  onClick={() => setMuted((m) => !m)}
                >
                  {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
                <input
                  type="range"
                  className="range-slider"
                  min={0}
                  max={1}
                  step={0.01}
                  value={muted ? 0 : volume}
                  style={{ "--progress": `${volumePct}%` } as React.CSSProperties}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    if (v > 0 && muted) setMuted(false);
                  }}
                />
              </div>
            </div>
          </footer>

          {/* Mobile / Android Bottom Navigation Bar */}
          <nav className="mobile-bottom-nav" aria-label="行動導覽列">
            <button
              type="button"
              className={`mobile-nav-btn ${navTab === "home" ? "active" : ""}`}
              onClick={() => setNavTab("home")}
            >
              <Home size={18} />
              <span>首頁</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${navTab === "search" ? "active" : ""}`}
              onClick={() => setNavTab("search")}
            >
              <Search size={18} />
              <span>搜尋</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${navTab === "eq" ? "active" : ""}`}
              onClick={() => setNavTab("eq")}
            >
              <Sliders size={18} />
              <span>音效</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${navTab === "lyrics" ? "active" : ""}`}
              onClick={() => setNavTab("lyrics")}
            >
              <Mic2 size={18} />
              <span>歌詞</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${navTab === "queue" ? "active" : ""}`}
              onClick={() => setNavTab("queue")}
            >
              <ListMusic size={18} />
              <span>佇列</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${navTab === "library" ? "active" : ""}`}
              onClick={() => setNavTab("library")}
            >
              <Library size={18} />
              <span>媒體庫</span>
            </button>
          </nav>
        </>
      )}
    </div>
  );
}
