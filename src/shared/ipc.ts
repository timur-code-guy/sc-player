import type { SearchKind } from "./provider";
import type { AppErrorInfo, DownloadOption, Lyrics, LyricsHit, Page, Playlist, QueueSource, Resolved, SavedProfile, StreamInfo, Track, TrackDetails, User, SteamWallpaper } from "./types";

/**
 * The one contract between main and renderer. main registers a handler for every InvokeMap channel, preload exposes
 * them as typed methods on window.sky; events flow main → renderer through EventMap. Nothing else crosses the bridge.
 */

export type AuthMode = "session" | "public";
export interface AuthStatus {
  mode: AuthMode;
  user: User | null;
  /** SoundCloud ended the session just now (it refused the token): the page says so instead of quietly showing "Sign in" */
  ended?: boolean;
}

/** active — visible and focused; blurred — visible, another app has focus; hidden — minimized, hidden or in the tray */
export type WindowActivity = "active" | "blurred" | "hidden";

export type QualityPref = "auto" | "0" | "1" | "2";
export type RepeatMode = "off" | "all" | "one";

export interface PlayerSnapshot {
  queue: Track[];
  /** the queue in its order before shuffle was turned on, null when shuffle is off */
  original: Track[] | null;
  index: number;
  source: QueueSource;
  position: number;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
}

export type HotkeyAction = "playPause" | "next" | "previous" | "showWindow";
export type PlayerCommand = "playPause" | "next" | "previous";

/** What main needs to know about playback: tray menu and tooltip, notifications. */
export interface PlayerInfo {
  track: { id: number; title: string; artist: string; artworkUrl: string | null; permalinkUrl?: string } | null;
  playing: boolean;
  /** for Discord's time bar: when the track would have started at the current position (ms since 1970), and its length */
  startedAt?: number;
  durationMs?: number;
}

export type UpdateStatus =
  | { state: "idle" | "checking" | "none" }
  | { state: "available"; version: string; portable: boolean }
  | { state: "downloading"; version: string; percent: number }
  | { state: "ready"; version: string }
  | { state: "error"; message: string };

export interface NetCheck {
  name: string;
  ok: boolean;
  ms: number | null;
  detail: string;
}

export interface AppInfo {
  version: string;
  portable: boolean;
  packaged: boolean;
  logsDir: string;
  /** this run started without the graphics card (Memory saver as it was at start) */
  memorySaver: boolean;
}
export type StreamQuality = "high" | "low";
/** studio — the 2.0 look (dark glass over a living background); og — the hand-drawn night sky of 1.x */
export type Design = "studio" | "og";
/** what fills the window behind the studio design */
export type BackgroundKind = "liquid" | "cover" | "file" | "none";
/** The studio design's knobs. */
export interface Look {
  design: Design;
  bg: BackgroundKind;
  /** the picked image / GIF / video, copied into userData/backgrounds ("" = none) */
  bgFile: string;
  bgFileType: "image" | "video" | "";
  /** px, 0..40 */
  bgBlur: number;
  /** how much the background is darkened under the interface, 0..100 */
  bgDim: number;
  /** how much the background moves with the music, 0..100 (40 = the calm default) */
  bgReact: number;
  /** how opaque the glass panels are, 10..100 */
  panelOpacity: number;
  /** px of blur behind the panels, 0..60 */
  panelBlur: number;
  /** no blur behind panels (for slow PCs) */
  lite: boolean;
  /** a fixed accent "#rrggbb"; "" = from the cover */
  accent: string;
  /** the interface's own colour "#rrggbb" — panels, menus, the window behind them — kept dark; "" = graphite */
  surface: string;
}
export type PopupCorner = "bottom-right" | "top-right" | "bottom-left" | "top-left";

/** Everything on the Settings screen. main reads the parts it acts on (tray, autostart, hotkeys, notifications). */
export interface Prefs {
  /** when the list runs out (repeat off), keep playing similar tracks */
  autopilot: boolean;
  /** the window's ✕ hides it to the tray instead of quitting */
  closeToTray: boolean;
  startWithWindows: boolean;
  /** started with Windows: stay in the tray */
  startMinimized: boolean;
  /** a toast when the track changes while the window isn't in front */
  notifications: boolean;
  /** a small card with the cover, title and artist in a corner of the screen for a few seconds on a track change */
  trackPopup: boolean;
  /** "Listening to sc player" with the track on the Discord profile (the Discord app on this computer) */
  discordPresence: boolean;
  /** the night design's clouds drifting behind the window */
  skyClouds: boolean;
  /** stars twinkle with the top end, the edges flash on the kick (an analyser on the output) */
  reactiveSky: boolean;
  /** clouds and the glow take the colour of the cover */
  coverTint: boolean;
  popupCorner: PopupCorner;
  /** global shortcuts, Electron accelerator strings; "" = off */
  hotkeys: Record<HotkeyAction, string>;
  streamQuality: StreamQuality;
  /** seconds of overlap between tracks, 0 = off */
  crossfade: number;
  eq: { enabled: boolean; preset: string; gains: number[] };
  /** audio output device id, "" = system default */
  outputDevice: string;
  blockedArtists: { id: number; username: string }[];
  /** tracks whose title or artist contains one of these are hidden and skipped */
  hiddenKeywords: string[];
  /** check GitHub for a new version at start and every few hours */
  checkUpdates: boolean;
  /** play another SoundCloud upload of a track that is only streamed with DRM (or as a 30 s preview) */
  substitute: boolean;
  /** how close the other upload's length must be, seconds */
  substituteTolerance: number;
  /** tracks the user told not to substitute */
  noSubstitute: number[];
  look: Look;
  /** the full screen player's spectrum */
  spectrum: SpectrumLook;
  /**
   * The full screen player rests: with nothing to read (the visualizer, a track without lyrics) and no mouse or keys
   * for a few seconds, its buttons and words fade back so the picture and the sound show
   */
  restingPlayer: boolean;
  /** ♥ is kept on this computer (main/local-likes) instead of going to SoundCloud; its SoundCloud likes still show */
  localLikes: boolean;
  /** the interface's language; "auto" follows the system (Russian for a Russian system, Ukrainian for a Ukrainian one, English otherwise) */
  language: Language;
  /**
   * Memory saver: no graphics card (Chromium draws on the processor), lighter effects and the cover instead of the
   * liquid background — about 100 MB less. The graphics card is chosen at start, so it takes a restart.
   */
  memorySaver: boolean;
}

export type Language = "auto" | "en" | "ru" | "uk";

export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const PREFS_DEFAULTS: Prefs = {
  autopilot: true,
  closeToTray: true,
  startWithWindows: false,
  startMinimized: true,
  notifications: false,
  trackPopup: false,
  discordPresence: true,
  skyClouds: true,
  reactiveSky: true,
  coverTint: true,
  popupCorner: "bottom-right",
  hotkeys: { playPause: "Control+Alt+Space", next: "Control+Alt+Right", previous: "Control+Alt+Left", showWindow: "Control+Alt+S" },
  streamQuality: "high",
  crossfade: 0,
  eq: { enabled: false, preset: "flat", gains: EQ_BANDS.map(() => 0) },
  outputDevice: "",
  blockedArtists: [],
  hiddenKeywords: [],
  checkUpdates: true,
  substitute: true,
  substituteTolerance: 3,
  noSubstitute: [],
  look: { design: "studio", bg: "liquid", bgFile: "", bgFileType: "", bgBlur: 14, bgDim: 72, bgReact: 40, panelOpacity: 58, panelBlur: 30, lite: false, accent: "", surface: "" },
  spectrum: { place: "cover", style: "bars", height: 120, color: "accent", mirror: true },
  restingPlayer: false,
  localLikes: true,
  language: "auto",
  memorySaver: false,
};

/** Fills in anything missing from stored prefs (new options in a newer version). */
export function withPrefDefaults(stored: Partial<Prefs> | undefined): Prefs {
  const p = { ...PREFS_DEFAULTS, ...stored };
  return { ...p, hotkeys: { ...PREFS_DEFAULTS.hotkeys, ...stored?.hotkeys }, eq: { ...PREFS_DEFAULTS.eq, ...stored?.eq }, look: { ...PREFS_DEFAULTS.look, ...stored?.look, design: "studio" }, spectrum: { ...PREFS_DEFAULTS.spectrum, ...stored?.spectrum } };
}

/** State the renderer keeps in main's store (settings.json in userData). */
/** How the full screen player draws the sound. */
export interface SpectrumLook {
  /** around the cover, along the bottom of the window, both, or none */
  place: "cover" | "bottom" | "both" | "off";
  style: "bars" | "lines" | "dots";
  /** the bottom one's height, px */
  height: number;
  color: "accent" | "white";
  /** the bottom one: the lows in the middle, mirrored to both sides (else lows on the left) */
  mirror: boolean;
}

export interface PinnedPlaylist {
  id: string;
  title: string;
  artworkUrl: string | null;
  trackCount: number;
}

export interface RendererState {
  /** player volume 0..1 and mute, kept between runs */
  volume: number;
  muted: boolean;
  quality: QualityPref;
  savedProfiles: SavedProfile[];
  /** playlists pinned to the sidebar */
  pinnedPlaylists: PinnedPlaylist[];
  history: Track[];
  searchHistory: string[];
  prefs: Prefs;
  player: PlayerSnapshot | null;
}

export const RENDERER_DEFAULTS: RendererState = {
  volume: 0.8,
  muted: false,
  quality: "auto",
  savedProfiles: [],
  pinnedPlaylists: [],
  history: [],
  searchHistory: [],
  prefs: PREFS_DEFAULTS,
  player: null,
};

export interface InvokeMap {
  "auth:status": () => AuthStatus;
  "auth:logout": () => AuthStatus;
  /** sign in through the user's own browser: opens the helper page and waits for its link (15 min) */
  "auth:browser": () => void;
  /** Settings: show the track popup now, with the current track */
  "popup:preview": () => void;
  "auth:browserCancel": () => void;
  /** the bot protection stopped an action: open this soundcloud.com page in the app's session; resolves on close */
  "auth:check": (url: string) => void;

  "data:me": () => User | null;
  "data:likes": (cursor: string | null) => Page<Track>;
  "data:playlists": (cursor: string | null) => Page<Playlist>;
  "data:playlist": (id: string) => Playlist;
  /** a cover for a playlist listed without one: its first track's (or that uploader's picture), null if none */
  "data:playlistCover": (id: string) => string | null;
  "data:playlistTracks": (id: string, cursor: string | null) => Page<Track>;
  "data:user": (id: number) => User;
  "data:userLikes": (userId: number, cursor: string | null) => Page<Track>;
  "data:userTracks": (userId: number, cursor: string | null) => Page<Track>;
  "data:userPlaylists": (userId: number, cursor: string | null) => Page<Playlist>;
  "data:followings": (userId: number | "me", cursor: string | null) => Page<User>;
  "data:resolve": (url: string) => Resolved;
  "data:tracks": (ids: number[]) => Track[];
  "data:sourceIds": (source: QueueSource) => number[];
  "data:related": (trackId: number) => Track[];
  "data:trackDetails": (trackId: number) => TrackDetails;
  /** `deep`: read more search pages (the user asked for another upload and the first search found too few) */
  "data:alternatives": (trackId: number, deep?: boolean) => Track[];
  /** the words of a track (LRCLIB), null when none were found */
  "lyrics:get": (q: { trackId: number; artist: string; title: string; durationMs: number }) => Lyrics | null;
  "lyrics:search": (text: string) => LyricsHit[];
  /** use this LRCLIB record for the track from now on */
  "lyrics:pick": (trackId: number, lyricsId: number) => Lyrics | null;
  /** the user's own words for a track (plain, or LRC with times); null takes them away. The words now, or null to look again */
  "lyrics:setOwn": (track: { trackId: number; artist: string; title: string }, text: string | null) => Lyrics | null;
  "data:feed": (cursor: string | null) => Page<Track>;
  /** `refresh`: read them again from SoundCloud (after liking on the site) */
  "data:likedIds": (refresh?: boolean) => number[];
  "data:setLiked": (trackId: number, liked: boolean) => void;
  /** albums and playlists ♥-ed in the app (kept on this computer) */
  "data:savedPlaylists": () => string[];
  /** ♥ / un-♥ an album or playlist (un-♥ also hides one the account liked on SoundCloud) */
  "data:setPlaylistSaved": (playlistId: string, saved: boolean) => void;
  "data:myPlaylists": () => Playlist[];
  "data:addToPlaylist": (playlistId: string, trackId: number) => void;
  /** a playlist of your own, kept on this computer (an id starting with "local-") */
  "data:createPlaylist": (title: string, trackIds: number[]) => Playlist;
  /**
   * a SoundCloud playlist copied to this computer (parts of 500 when longer); copied before: those copies again,
   * with existed true
   */
  "data:copyPlaylist": (playlistId: string) => { made: Playlist[]; existed: boolean };
  /** an own playlist's whole track list in this order (reordered, or with tracks taken out) */
  "data:setPlaylistTracks": (playlistId: string, trackIds: number[]) => void;
  "data:renamePlaylist": (playlistId: string, title: string) => void;
  "data:deletePlaylist": (playlistId: string) => void;
  /** all own playlists to a file the person picks: how many, or null (cancelled) */
  "data:exportPlaylists": () => number | null;
  /** own playlists from such a file, added: how many, or null (none picked) */
  "data:importPlaylists": () => number | null;
  "data:search": (query: string, kind: SearchKind, cursor: string | null) => Page<Track> | Page<Playlist> | Page<User>;
  "data:suggest": (query: string) => string[];
  "data:stream": (trackId: number) => StreamInfo;
  "data:downloadOptions": (trackId: number) => DownloadOption[];
  "data:saveTrack": (trackId: number, option: string, title: string) => boolean;
  "data:waveform": (url: string) => number[];

  /** Settings → background: pick an image, GIF or video; main copies it into userData. null when cancelled */
  "bg:pick": () => { file: string; type: "image" | "video" } | null;
  /** music from this computer (main/local-tracks), newest first */
  "local:list": () => Track[];
  /** files (or a folder) picked in a dialog; how many were added */
  "local:add": (folder: boolean) => number;
  /** files or folders dropped onto the window; how many were added */
  "local:addPaths": (paths: string[]) => number;
  "local:remove": (trackId: number) => void;
  "local:show": (trackId: number) => void;
  /** a Wallpaper Engine wallpaper by its Steam Workshop link, if Steam has it on this computer */
  "bg:steamFind": (link: string) => SteamWallpaper;
  /** the wallpaper's page in Steam (to subscribe, so Steam downloads it) */
  "bg:steamOpen": (id: string) => void;
  /** the imported video as it is (no 2K copy) */
  "bg:keepImport": (url: string) => { file: string; type: "video" };
  /** a video made here (the 2K copy) as the background */
  "bg:saveVideo": (data: Uint8Array) => { file: string; type: "video" };

  "win:minimize": () => void;
  "win:toggleMaximize": () => void;
  "win:close": () => void;

  "store:get": () => RendererState;
  "store:set": (patch: Partial<RendererState>) => void;

  "shell:open": (url: string) => void;
  "clipboard:write": (text: string) => void;
  "clipboard:read": () => string;

  "player:state": (info: PlayerInfo) => void;
  "hotkeys:suspend": (suspended: boolean) => void;
  "app:info": () => AppInfo;
  /** quit and start again (a setting that only takes effect at start) */
  "app:relaunch": () => void;
  "log:write": (message: string) => void;
  "diag:openLogs": () => void;
  "diag:netcheck": () => NetCheck[];
  /** a report file the person saves (version, Windows, a few settings, the computer and the app's load, the end of the log), then the page to write on; false when cancelled */
  "diag:report": () => boolean;
  "diag:clearCache": () => void;
  "update:check": () => UpdateStatus;
  "update:download": () => void;
  "update:install": () => void;
}

export interface EventMap {
  "win:activity": WindowActivity;
  "win:maximized": boolean;
  "auth:changed": AuthStatus;
  /** the browser sign-in: its link arrived and SoundCloud refused the token */
  "auth:browserRefused": null;
  /** tray menu, global hotkeys */
  "player:command": PlayerCommand;
  /** global hotkeys that could not be registered (taken by another app) */
  "hotkeys:failed": HotkeyAction[];
  "update:status": UpdateStatus;
}

export type InvokeChannel = keyof InvokeMap;
export type Result<T> = { ok: true; data: T } | { ok: false; error: AppErrorInfo };

/** Runtime allowlist for preload; the check below fails to compile when a channel is missing. */
export const INVOKE_CHANNELS = [
  "bg:pick",
  "local:list",
  "local:add",
  "local:addPaths",
  "local:remove",
  "local:show",
  "bg:steamFind",
  "bg:steamOpen",
  "bg:keepImport",
  "bg:saveVideo",

  "auth:status",
  "auth:logout",
  "auth:browser",
  "auth:check",
  "popup:preview",
  "auth:browserCancel",
  "data:me",
  "data:likes",
  "data:playlists",
  "data:playlist",
  "data:playlistCover",
  "data:playlistTracks",
  "data:user",
  "data:userLikes",
  "data:userTracks",
  "data:userPlaylists",
  "data:followings",
  "data:resolve",
  "data:tracks",
  "data:sourceIds",
  "data:related",
  "data:trackDetails",
  "data:alternatives",
  "lyrics:get",
  "lyrics:search",
  "lyrics:pick",
  "lyrics:setOwn",
  "data:feed",
  "data:likedIds",
  "data:setLiked",
  "data:savedPlaylists",
  "data:setPlaylistSaved",
  "data:myPlaylists",
  "data:addToPlaylist",
  "data:createPlaylist",
  "data:copyPlaylist",
  "data:setPlaylistTracks",
  "data:renamePlaylist",
  "data:deletePlaylist",
  "data:exportPlaylists",
  "data:importPlaylists",
  "data:search",
  "data:suggest",
  "data:stream",
  "data:downloadOptions",
  "data:saveTrack",
  "data:waveform",
  "win:minimize",
  "win:toggleMaximize",
  "win:close",
  "store:get",
  "store:set",
  "shell:open",
  "clipboard:write",
  "clipboard:read",
  "player:state",
  "hotkeys:suspend",
  "app:info",
  "app:relaunch",
  "log:write",
  "diag:openLogs",
  "diag:report",
  "diag:netcheck",
  "diag:clearCache",
  "update:check",
  "update:download",
  "update:install",
] as const satisfies readonly InvokeChannel[];
export const EVENT_CHANNELS = ["win:activity", "win:maximized", "auth:changed", "auth:browserRefused", "player:command", "hotkeys:failed", "update:status"] as const satisfies readonly (keyof EventMap)[];

type MissingInvoke = Exclude<InvokeChannel, (typeof INVOKE_CHANNELS)[number]>;
type MissingEvent = Exclude<keyof EventMap, (typeof EVENT_CHANNELS)[number]>;
export const _channelsComplete: [MissingInvoke, MissingEvent] extends [never, never] ? true : never = true;

/** What preload puts on window.sky. */
export interface SkyBridge {
  platform: string;
  invoke<K extends InvokeChannel>(channel: K, ...args: Parameters<InvokeMap[K]>): Promise<Result<ReturnType<InvokeMap[K]>>>;
  on<K extends keyof EventMap>(channel: K, listener: (payload: EventMap[K]) => void): () => void;
  /** where a file dropped onto the window is on disk (to add music from this computer) */
  pathOf(file: File): string;
}
