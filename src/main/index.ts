// first: the moment our code began (see boot.ts)
import { scriptStartMs } from "./boot";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { release } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, session, shell, type IpcMainInvokeEvent } from "electron";
import { RENDERER_DEFAULTS, type AuthStatus, type InvokeChannel, type InvokeMap, type PlayerCommand, type PlayerInfo, type RendererState, type Result } from "@shared/ipc";
import type { MusicProvider, SearchKind } from "@shared/provider";
import { artwork, type QueueSource, type Track } from "@shared/types";
import { DemoProvider } from "./demo";
import { flushLocalLikes, savedPlaylists, setPlaylistSaved, visiblePlaylists, withLocalLikes } from "./local-likes";
import { addDroppedFiles, addLocalFiles, flushLocalTracks, isLocalTrack, localLibrary, removeLocalTrack, serveLocalTracks, showLocalTrack, withLocalTracks } from "./local-tracks";
import { addLocal, copiesOf, copyLocal, createLocal, deleteLocal, exportLocal, importLocal, flushLocalPlaylists, isLocal, localIds, localPlaylist, localPlaylists, localTracks, MAX_TRACKS, renameLocal, setLocalTracks } from "./local-playlists";
import { flushLyrics, lyricsFor, pickLyrics, searchLyrics, setOwnLyrics } from "./lyrics";
import { auth, authStatus, chromeUserAgent, provider, ScError, scSession, finishBrowserSignIn, registerLinks, startBrowserSignIn, stopBrowserSignIn, toErrorInfo, tokenFromArgs, waitingForBrowser } from "./soundcloud";
import { flushAlternatives } from "./soundcloud/alternatives";
import { m } from "./i18n";
import { patchRenderer, prefs, store } from "./store";
import { unopenedSecrets } from "./store/secrets";
import { applyAutostart, startedHidden } from "./system/autostart";
import { integrateLinux } from "./system/linux";
import { dropBackgrounds, keepImport, pickBackground, registerBackgroundScheme, saveBackground, serveBackgrounds } from "./system/background";
import { findWallpaper, workshopId } from "./system/steam-wallpaper";
import { applyHotkeys, initHotkeys, suspendHotkeys } from "./system/hotkeys";
import { log, logsDir } from "./system/log";
import { loadReport, watchLoad } from "./system/diagnostics";
import { netCheck } from "./system/netcheck";
import { setDiscordEnabled, updateDiscord } from "./system/discord";
import { notifyTrack } from "./system/notify";
import { createTray, showWindow, updateTray } from "./system/tray";
import { updateThumbar } from "./system/thumbar";
import { previewTrackPopup, trackPopup } from "./system/track-popup";
import * as updater from "./system/updater";
import { createMainWindow, isAppUrl, send } from "./windows/main-window";

let main: BrowserWindow | null = null;
let quitting = false;
/** the last playback state the page reported (tray, taskbar buttons, popup preview) */
let playerInfo: PlayerInfo = { track: null, playing: false };
const command = (c: PlayerCommand) => send(main, "player:command", c);

// The app was called "sky player" before: move its data (settings, sign-in) to the new folder once. If the new folder
// already exists without settings (a first start that couldn't move the old one), it is set aside, not deleted.
{
  const old = join(app.getPath("appData"), "sky player");
  const current = app.getPath("userData");
  const has = (dir: string) => existsSync(join(dir, "settings.json"));
  if (old !== current && has(old) && !has(current)) {
    try {
      if (existsSync(current)) renameSync(current, `${current}.unused-${Date.now()}`);
      renameSync(old, current);
    } catch {
      /* in use or not allowed: start fresh */
    }
  }
}

function devProfile(): string | undefined {
  return process.env.SKY_PROFILE || process.argv.find((a) => a.startsWith("--sky-profile="))?.slice("--sky-profile=".length) || undefined;
}

/** SKY_DEMO=1 in development: made-up data instead of SoundCloud (src/main/demo.ts). */
const DEMO = !app.isPackaged && process.env.SKY_DEMO === "1";
// the demo keeps its own settings, history and sign-in, apart from the real ones (with SKY_PROFILE, one per profile)
if (DEMO) app.setPath("userData", join(app.getPath("appData"), `sc player demo${devProfile() ? ` ${devProfile()!.replace(/[^\w-]/g, "")}` : ""}`));
// SKY_PROFILE=<name> in development: real SoundCloud with a data folder of its own (signed out, fresh settings); a
// scplayer:// link started by Windows carries it as --sky-profile=<name> (no environment then), so it reaches this
// instance and not the main profile
else if (!app.isPackaged && devProfile()) app.setPath("userData", join(app.getPath("appData"), `sc player ${devProfile()!.replace(/[^\w-]/g, "")}`));
// music from this computer is answered by local-tracks, everything else by SoundCloud
// and likes are kept on this computer (Settings → Playback), SoundCloud's shown with them
/** SoundCloud itself (or the demo's made-up one) */
const sc: MusicProvider = DEMO ? new DemoProvider() : provider;
const data: MusicProvider = withLocalLikes(withLocalTracks(sc), () => prefs().localLikes);
const signedIn = () => DEMO || !!auth.token();
/** full tracks for any number of ids, in their order (the provider takes 200 at a time) */
async function tracksOf(ids: number[]): Promise<Track[]> {
  const out: Track[] = [];
  for (let i = 0; i < ids.length; i += 200) out.push(...(await data.getTracks(ids.slice(i, i + 200))));
  return out;
}
const status = async (): Promise<AuthStatus> => (DEMO ? { mode: "session", user: await data.getMe() } : authStatus());
// Memory saver (Settings → App): Chromium draws on the processor and the graphics card's process, ~100 MB of the
// app's ~300, isn't started. The choice only counts before the app is ready, so changing it takes a restart.
/** our modules loaded (ms after the process started) */
const modulesLoadedMs = Math.round(process.uptime() * 1000);
const memorySaver = prefs().memorySaver;
if (memorySaver) app.disableHardwareAcceleration();
/** the system for a report and the log: Windows 10.0.19045, Linux 6.8.0-49-generic */
const systemName = () => (process.platform === "linux" ? `Linux ${release()}` : `Windows ${release()}`);
// the graphics process failing is what leaves an empty window; Chromium retries and then draws without it
app.on("child-process-gone", (_e, d) => {
  if (d.reason !== "clean-exit") log("main", `${d.type}${d.name ? ` (${d.name})` : ""} process gone: ${d.reason} (exit ${d.exitCode})`);
});

// a second copy (a click on a scplayer:// link, the menu entry again) hands its arguments over and leaves — it must
// not run the start below as well (it signed in and wrote files before quitting)
const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) app.quit();
registerBackgroundScheme();
app.setAppUserModelId("com.skythemontage.scplayer");

// ---- IPC ------------------------------------------------------------------------------------------------------------

type Handler<K extends InvokeChannel> = (e: IpcMainInvokeEvent, ...args: Parameters<InvokeMap[K]>) => ReturnType<InvokeMap[K]> | Promise<ReturnType<InvokeMap[K]>>;

/** Every channel answers with a Result: errors cross the bridge as { code, message }, never as thrown objects. */
function handle<K extends InvokeChannel>(channel: K, fn: Handler<K>) {
  ipcMain.handle(channel, async (e, ...args): Promise<Result<unknown>> => {
    if (!e.senderFrame || !isAppUrl(e.senderFrame.url)) return { ok: false, error: { code: "unknown", message: "untrusted sender" } };
    try {
      return { ok: true, data: await fn(e, ...(args as Parameters<InvokeMap[K]>)) };
    } catch (err) {
      const info = toErrorInfo(err);
      if (info.code !== "not_found") log("main", `${channel}: ${info.code} ${info.message}`);
      return { ok: false, error: info };
    }
  });
}

// arguments come from the page: check their types before they reach anything
const bad = (what: string): never => {
  throw new ScError("unknown", `bad argument: ${what}`);
};
const str = (v: unknown, what: string) => (typeof v === "string" && v.length < 4096 ? v : bad(what));
const cursor = (v: unknown) => (v === null || v === undefined ? null : str(v, "cursor"));
const id = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : bad("id"));
const kinds: SearchKind[] = ["tracks", "playlists", "users"];
/** a queue source from the page: only the fields each kind needs, type-checked */
function queueSource(v: unknown): QueueSource {
  const s = (typeof v === "object" && v !== null ? v : bad("source")) as Record<string, unknown>;
  switch (s.kind) {
    case "likes":
      return { kind: "likes", userId: s.userId === "me" ? "me" : id(s.userId), cursor: null };
    case "userTracks":
      return { kind: "userTracks", userId: id(s.userId), cursor: null };
    case "playlist":
      return { kind: "playlist", playlistId: str(s.playlistId, "playlist id"), cursor: null };
    case "search":
      return { kind: "search", query: str(s.query, "query"), cursor: null };
    case "feed":
      return { kind: "feed", cursor: null };
    default:
      return { kind: "static" };
  }
}

function registerIpc() {
  handle("auth:status", () => status());
  handle("auth:browser", () => startBrowserSignIn());
  handle("auth:browserCancel", () => stopBrowserSignIn());
  handle("auth:check", (_e, url) => {
    const to = str(url, "url");
    return auth.check(/^https:\/\/(www\.|m\.)?soundcloud\.com\//.test(to) ? to : "https://soundcloud.com/", main);
  });
  handle("auth:logout", async () => {
    await auth.logout();
    provider.reset();
    const status = await authStatus();
    send(main, "auth:changed", status);
    return status;
  });

  handle("data:me", () => data.getMe());
  handle("data:likes", (_e, c) => data.getLikes(cursor(c)));
  // playlists: SoundCloud's for the signed in, ones on this computer (local-playlists.ts) for everyone
  handle("data:playlists", async (_e, c) => {
    const from = cursor(c);
    // albums and playlists ♥-ed here (local-likes.ts) next, then SoundCloud's
    if (!signedIn()) return { items: from ? [] : [...localPlaylists(), ...savedPlaylists()], next: null };
    const page = await data.getPlaylists(from);
    const items = visiblePlaylists(page.items);
    return from ? { ...page, items } : { ...page, items: [...localPlaylists(), ...savedPlaylists(), ...items] };
  });
  handle("data:playlist", (_e, p) => {
    const pid = str(p, "playlist id");
    return isLocal(pid) ? localPlaylist(pid) : data.getPlaylist(pid);
  });
  // a playlist without a cover of its own shows its first track's, as on SoundCloud; lists leave the tracks out and
  // even the playlist itself sends them as bare ids, so the first few are read. Once per playlist while the app runs
  // (a failed read is asked again next time).
  const covers = new Map<string, string | null>();
  handle("data:playlistCover", async (_e, p) => {
    const pid = str(p, "playlist id");
    if (isLocal(pid)) return localPlaylist(pid).artworkUrl;
    if (!covers.has(pid)) {
      let url = (await data.getPlaylist(pid)).artworkUrl;
      if (!url) {
        const ids = (await data.getSourceIds({ kind: "playlist", playlistId: pid, cursor: null })).slice(0, 5);
        url = (await data.getTracks(ids)).find((t) => t.artworkUrl)?.artworkUrl ?? null;
      }
      covers.set(pid, url);
    }
    return covers.get(pid) ?? null;
  });
  handle("data:playlistTracks", (_e, p, c) => {
    const pid = str(p, "playlist id");
    return isLocal(pid) ? localTracks(pid, cursor(c), (ids) => data.getTracks(ids)) : data.getPlaylistTracks(pid, cursor(c));
  });
  handle("data:user", (_e, u) => data.getUser(id(u)));
  handle("data:userLikes", (_e, u, c) => data.getUserLikes(id(u), cursor(c)));
  handle("data:userTracks", (_e, u, c) => data.getUserTracks(id(u), cursor(c)));
  handle("data:userPlaylists", (_e, u, c) => data.getUserPlaylists(id(u), cursor(c)));
  handle("data:followings", (_e, u, c) => data.getFollowings(u === "me" ? "me" : id(u), cursor(c)));
  handle("data:tracks", (_e, ids) => data.getTracks(Array.isArray(ids) ? ids.map(id) : bad("ids")));
  handle("data:sourceIds", (_e, source) => {
    const s = queueSource(source);
    return s.kind === "playlist" && isLocal(s.playlistId) ? localIds(s.playlistId) : data.getSourceIds(s);
  });
  handle("data:related", (_e, t) => data.getRelated(id(t)));
  handle("data:trackDetails", (_e, t) => data.getTrackDetails(id(t)));
  handle("data:alternatives", (_e, t, deep) => data.getAlternatives(id(t), deep === true));
  handle("lyrics:get", (_e, q) => {
    const o = (q ?? {}) as Record<string, unknown>;
    return lyricsFor({ trackId: id(o.trackId), artist: str(o.artist, "artist"), title: str(o.title, "title"), durationMs: typeof o.durationMs === "number" ? o.durationMs : 0 });
  });
  handle("lyrics:search", (_e, text) => searchLyrics(str(text, "text")));
  handle("lyrics:pick", (_e, t, l) => pickLyrics(id(t), id(l)));
  handle("lyrics:setOwn", (_e, q, text) => {
    const o = (q ?? {}) as Record<string, unknown>;
    // a whole song is longer than the usual argument
    const words = text === null ? null : typeof text === "string" && text.length <= 30_000 ? text : bad("text");
    return setOwnLyrics({ trackId: id(o.trackId), artist: str(o.artist, "artist"), title: str(o.title, "title") }, words);
  });
  handle("data:feed", (_e, c) => data.getFeed(cursor(c)));
  handle("data:likedIds", (_e, refresh) => data.getLikedIds(refresh === true));
  handle("data:setLiked", (_e, t, on) => (on === true ? data.like(id(t)) : data.unlike(id(t))));
  handle("data:savedPlaylists", () => savedPlaylists().map((p) => p.id));
  handle("data:setPlaylistSaved", async (_e, p, on) => {
    const pid = str(p, "playlist id");
    if (isLocal(pid)) bad("playlist id");
    // kept as SoundCloud has it now, not as the page sent it
    setPlaylistSaved(pid, on === true ? await data.getPlaylist(pid) : null);
  });
  // own playlists are made and changed on this computer: SoundCloud's bot protection refuses playlist changes from
  // the app (POST and PUT /playlists, tested 2026-10-25); SoundCloud's own playlists are for listening here
  const localId = (p: unknown) => {
    const pid = str(p, "playlist id");
    return isLocal(pid) ? pid : bad("playlist id");
  };
  handle("data:myPlaylists", () => localPlaylists());
  handle("data:addToPlaylist", async (_e, p, t) => {
    const pid = localId(p);
    const [track] = await data.getTracks([id(t)]);
    if (track) addLocal(pid, track);
  });
  handle("data:createPlaylist", async (_e, title, ids) => {
    const list = Array.isArray(ids) ? ids.slice(0, MAX_TRACKS).map(id) : bad("ids");
    return createLocal(str(title, "title").slice(0, 100), await tracksOf(list));
  });
  handle("data:copyPlaylist", async (_e, p) => {
    const pid = str(p, "playlist id");
    if (isLocal(pid)) bad("playlist id");
    const before = copiesOf(pid);
    if (before.length) return { made: before, existed: true };
    const [list, ids] = await Promise.all([data.getPlaylist(pid), data.getSourceIds({ kind: "playlist", playlistId: pid, cursor: null })]);
    // up to 10 parts; tracks that are gone from SoundCloud drop out on the way
    return { made: copyLocal(pid, list.title.slice(0, 100), await tracksOf(ids.slice(0, MAX_TRACKS * 10))), existed: false };
  });
  handle("data:setPlaylistTracks", (_e, p, ids) => setLocalTracks(localId(p), Array.isArray(ids) ? ids.slice(0, MAX_TRACKS).map(id) : bad("ids")));
  handle("data:renamePlaylist", (_e, p, title) => renameLocal(localId(p), str(title, "title").slice(0, 100)));
  handle("data:deletePlaylist", (_e, p) => deleteLocal(localId(p)));
  /** a file with all of them (a backup, another PC): how many were saved, or null when the save was cancelled */
  handle("data:exportPlaylists", async () => {
    const { text, count } = exportLocal();
    const date = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog(...((main ? [main] : []) as [BrowserWindow]), {
      defaultPath: join(app.getPath("documents"), `sc player playlists ${date}.json`),
      filters: [{ name: m().playlistsFile, extensions: ["json"] }],
    });
    if (r.canceled || !r.filePath) return null;
    await writeFile(r.filePath, text, "utf8");
    return count;
  });
  /** playlists from such a file, added next to these: how many, or null when none was picked */
  handle("data:importPlaylists", async () => {
    const r = await dialog.showOpenDialog(...((main ? [main] : []) as [BrowserWindow]), { properties: ["openFile"], filters: [{ name: m().playlistsFile, extensions: ["json"] }] });
    const path = r.filePaths[0];
    if (r.canceled || !path) return null;
    const text = await readFile(path, "utf8");
    if (text.length > 20 * 1024 * 1024) return bad("file");
    return importLocal(text);
  });
  handle("data:resolve", (_e, url) => data.resolve(str(url, "url")));
  handle("data:search", (_e, q, kind, c) => data.search(str(q, "query"), kinds.includes(kind) ? kind : bad("kind"), cursor(c)));
  handle("data:suggest", (_e, q) => data.searchSuggestions(str(q, "query")));
  handle("data:stream", (_e, t) => data.getStreamUrl(id(t)));
  handle("data:downloadOptions", (_e, t) => data.getDownloadOptions(id(t)));
  handle("data:saveTrack", async (_e, t, quality, title) => {
    const trackId = id(t);
    const options = await data.getDownloadOptions(trackId);
    const selected = options.find((entry) => entry.quality === str(quality, "quality")) ?? bad("quality");
    const isSoundCloudMediaUrl = (url: string) => {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && (parsed.hostname.endsWith(".sndcdn.com") || parsed.hostname.endsWith(".soundcloud.cloud"));
    };
    if (!isSoundCloudMediaUrl(selected.url)) bad("stream URL");
    const cleanTitle = [...str(title, "title")].map((char) => /[<>:"/\\|?*]/.test(char) || char.charCodeAt(0) <= 0x1f ? "_" : char).join("").replace(/[. ]+$/g, "").slice(0, 150) || "track";
    const r = await dialog.showSaveDialog(...((main ? [main] : []) as [BrowserWindow]), {
      defaultPath: join(app.getPath("music"), `${cleanTitle}.${selected.format}`),
      filters: [{ name: selected.format === "mp3" ? "MP3 audio" : "AAC audio", extensions: [selected.format] }],
    });
    if (r.canceled || !r.filePath) return false;
    const { Conversion, HLS_FORMATS, Input, Mp4OutputFormat, Mp3OutputFormat, MP3, Output, UrlSource, FilePathTarget } = await import("mediabunny");
    const details = await data.getTrackDetails(trackId);
    const coverUrl = details.track.artworkUrl ? artwork(details.track.artworkUrl, "t500x500") : null;
    let image: { data: Uint8Array; mimeType: string; kind: "coverFront" } | undefined;
    if (coverUrl && isSoundCloudMediaUrl(coverUrl)) {
      const cover = await scSession().fetch(coverUrl);
      const length = Number(cover.headers.get("content-length") ?? 0);
      if (cover.ok && isSoundCloudMediaUrl(cover.url || coverUrl) && (!length || length <= 8 * 1024 * 1024)) {
        const bytes = new Uint8Array(await cover.arrayBuffer());
        if (bytes.byteLength <= 8 * 1024 * 1024) image = { data: bytes, mimeType: cover.headers.get("content-type")?.split(";")[0] || "image/jpeg", kind: "coverFront" };
      }
    }
    const notes = [
      details.track.permalinkUrl,
      details.label ? `Label: ${details.label}` : "",
      details.tags.length ? `Tags: ${details.tags.join(", ")}` : "",
      details.plays !== null ? `Plays: ${details.plays}` : "",
      details.likes !== null ? `Likes: ${details.likes}` : "",
      details.reposts !== null ? `Reposts: ${details.reposts}` : "",
      details.comments !== null ? `Comments: ${details.comments}` : "",
    ].filter(Boolean).join("\n");
    const dateValue = details.releaseDate ?? details.createdAt;
    const date = dateValue ? new Date(dateValue) : undefined;
    const metadata = {
      title: details.track.title,
      artist: details.track.artist,
      albumArtist: details.track.artist,
      ...(details.album ? { album: details.album } : {}),
      ...(details.genre ? { genre: details.genre } : {}),
      ...(details.description ? { description: details.description } : {}),
      ...(notes ? { comment: notes } : {}),
      ...(date && Number.isFinite(date.getTime()) ? { date } : {}),
      ...(image ? { images: [image] } : {}),
    };
    const source = new UrlSource(selected.url, { fetchFn: async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!isSoundCloudMediaUrl(url)) throw new ScError("unavailable", "untrusted SoundCloud media URL");
      const response = await scSession().fetch(input instanceof Request ? input : url, init);
      if (!isSoundCloudMediaUrl(response.url || url)) throw new ScError("unavailable", "untrusted SoundCloud media redirect");
      return response;
    } });
    const input = new Input({ source, formats: selected.protocol === "hls" ? HLS_FORMATS : [MP3] });
    const output = new Output({ format: selected.protocol === "hls" ? new Mp4OutputFormat() : new Mp3OutputFormat(), target: new FilePathTarget(r.filePath) });
    try {
      const conversion = await Conversion.init({ input, output, tracks: "primary", copy: { mode: "forced" }, tags: metadata, showWarnings: false });
      if (!conversion.isValid) throw new ScError("unavailable", "SoundCloud's audio stream could not be saved with its metadata");
      await conversion.execute();
    } catch (err) {
      const { rm } = await import("node:fs/promises");
      await rm(r.filePath, { force: true });
      throw err;
    } finally {
      await input.dispose();
    }
    return true;
  });
  handle("data:waveform", (_e, url) => data.getWaveform(str(url, "url")));

  handle("bg:pick", () => pickBackground(main));
  handle("bg:steamFind", (_e, link) => {
    const wid = workshopId(str(link, "link"));
    return wid ? findWallpaper(wid) : { found: false as const, id: "", reason: "link" as const };
  });
  handle("bg:steamOpen", (_e, wid) => {
    const item = workshopId(str(wid, "id")) ?? bad("id");
    // Steam opens the page itself (subscribing there downloads it); without Steam, the page on the web
    void shell.openExternal(`steam://url/CommunityFilePage/${item}`).catch(() => shell.openExternal(`https://steamcommunity.com/sharedfiles/filedetails/?id=${item}`));
  });
  handle("bg:keepImport", (_e, url) => keepImport(str(url, "url")));
  handle("bg:saveVideo", (_e, data) => (data instanceof Uint8Array && data.length > 0 && data.length <= 300 * 1024 * 1024 ? saveBackground(Buffer.from(data), "mp4") : bad("video")) as { file: string; type: "video" });


  handle("local:list", () => localLibrary());
  handle("local:add", (_e, folder) => addLocalFiles(main, folder === true));
  handle("local:addPaths", (_e, paths) => addDroppedFiles(Array.isArray(paths) ? paths.slice(0, 5000).map((p) => str(p, "path")) : bad("paths")));
  handle("local:remove", (_e, t) => (isLocalTrack(id(t)) ? removeLocalTrack(id(t)) : bad("id")));
  handle("local:show", (_e, t) => (isLocalTrack(id(t)) ? showLocalTrack(id(t)) : bad("id")));
  handle("win:minimize", () => main?.minimize());
  handle("win:toggleMaximize", () => {
    if (main?.isMaximized()) main.unmaximize();
    else main?.maximize();
  });
  handle("win:close", () => main?.close());

  handle("store:get", () => store().get().renderer);
  handle("store:set", (_e, patch) => {
    if (typeof patch !== "object" || patch === null) bad("patch");
    const known = Object.keys(RENDERER_DEFAULTS);
    const before = prefs();
    patchRenderer(Object.fromEntries(Object.entries(patch).filter(([k]) => known.includes(k))) as Partial<RendererState>);
    if ("prefs" in patch) applySystemPrefs(before);
    // the tray menu and the taskbar buttons speak the new language at once
    if (prefs().language !== before.language) {
      updateTray(playerInfo);
      updateThumbar(main, playerInfo, command, true);
    }
  });

  handle("player:state", (_e, info) => {
    playerInfo = info;
    const inFront = !!main?.isVisible() && !!main?.isFocused();
    updateTray(info);
    updateThumbar(main, info, command);
    updateDiscord(info);
    void notifyTrack(info, prefs().notifications, inFront);
    trackPopup(info, { enabled: prefs().trackPopup, corner: prefs().popupCorner, windowInFront: inFront, design: prefs().look.design });
  });
  handle("popup:preview", () => {
    const sample: PlayerInfo = { track: { id: -1, title: "Track title", artist: "Artist", artworkUrl: null }, playing: true };
    previewTrackPopup(playerInfo.track ? playerInfo : sample, prefs().popupCorner, prefs().look.design);
  });
  handle("hotkeys:suspend", (_e, on) => {
    send(main, "hotkeys:failed", suspendHotkeys(on === true));
  });
  handle("app:info", () => ({ version: app.getVersion(), portable: !!process.env.PORTABLE_EXECUTABLE_DIR, packaged: app.isPackaged, logsDir: logsDir(), memorySaver }));
  handle("app:relaunch", () => {
    app.relaunch({ args: process.argv.slice(1).filter((a) => a !== "--updated") });
    app.quit();
  });
  handle("log:write", (_e, message) => log("page", str(message, "message")));
  handle("diag:openLogs", async () => {
    await shell.openPath(logsDir());
  });
  handle("diag:netcheck", () => netCheck());
  /**
   * "Report a problem": what the app knows that helps (version, Windows, a few settings, the computer and the app's
   * load over the last minutes, the end of the log) in a file the person saves and attaches; then the page to write on
   * opens. Nothing secret: no tokens, codes or names — only whether one is signed in — and anything token-like in the
   * log is blanked.
   */
  handle("diag:report", async () => {
    const p = prefs();
    const read = async (name: string) => (await readFile(join(logsDir(), name), "utf8").catch(() => "")).split(/\r?\n/);
    const lines = [...(await read("main.old.log")), ...(await read("main.log"))].filter(Boolean).slice(-400);
    const version = app.getVersion();
    const text = [
      `sc player ${version}${app.isPackaged ? "" : " (development)"}${process.env.PORTABLE_EXECUTABLE_DIR ? " portable" : ""}`,
      `${systemName()} (${process.arch})`,
      `signed in to SoundCloud: ${signedIn() ? "yes" : "no"}`,
      `stream quality: ${p.streamQuality}`,
      ...(await loadReport(p.look, memorySaver)),
      "",
      "--- the end of the log ---",
      ...lines.map((l) => l.replace(/[A-Za-z0-9_-]{24,}/g, "…")),
    ].join("\n");
    const date = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog(...((main ? [main] : []) as [BrowserWindow]), {
      defaultPath: join(app.getPath("documents"), `sc player report ${date}.txt`),
      filters: [{ name: m().textFile, extensions: ["txt"] }],
    });
    if (r.canceled || !r.filePath) return false;
    await writeFile(r.filePath, text, "utf8");
    shell.showItemInFolder(r.filePath);
    const body = `sc player ${version}, ${systemName()}\n\nWhat happened:\n\n\nWhat I expected:\n\n\n(The report file ${r.filePath.split(/[\\/]/).pop()} is attached.)`;
    const params = new URLSearchParams({ title: "Problem: sc player", body });
    void shell.openExternal(`https://github.com/timur-code-guy/sc-player/issues/new?${params.toString()}`);
    return true;
  });
  handle("diag:clearCache", async () => {
    provider.reset();
    await Promise.all([session.defaultSession.clearCache(), scSession().clearCache()]);
  });
  handle("update:check", () => updater.check());
  handle("update:download", () => updater.download());
  handle("update:install", () => {
    quitting = true;
  if (waitingForBrowser()) stopBrowserSignIn();
    updater.install();
  });

  handle("clipboard:write", (_e, text) => clipboard.writeText(str(text, "text")));
  handle("clipboard:read", async () => (await clipboard.readText()).slice(0, 2000));
  handle("shell:open", (_e, url) => {
    const target = new URL(str(url, "url"));
    if (target.protocol === "https:") void shell.openExternal(target.href);
  });

}

/** Settings changed: apply what main is responsible for (autostart, global shortcuts). */
function applySystemPrefs(before: ReturnType<typeof prefs>) {
  const now = prefs();
  if (now.startWithWindows !== before.startWithWindows) applyAutostart(now.startWithWindows);
  if (JSON.stringify(now.hotkeys) !== JSON.stringify(before.hotkeys)) send(main, "hotkeys:failed", applyHotkeys(now.hotkeys));
  setDiscordEnabled(now.discordPresence);
}

// ---- network --------------------------------------------------------------------------------------------------------

/**
 * Audio is fetched by the page (hls.js), from SoundCloud's CDN. If a CDN response comes without CORS headers the
 * player would fail, so they are added for those hosts only.
 */
function allowAudioCors() {
  session.defaultSession.webRequest.onHeadersReceived({ urls: ["https://*.sndcdn.com/*", "https://*.soundcloud.cloud/*"] }, (details, callback) => {
    const headers = details.responseHeaders ?? {};
    const has = Object.keys(headers).some((k) => k.toLowerCase() === "access-control-allow-origin");
    if (!has) headers["Access-Control-Allow-Origin"] = ["*"];
    callback({ responseHeaders: headers });
  });
}

// ---- lifecycle ------------------------------------------------------------------------------------------------------

/** The browser sign-in's link (scplayer://signin?token=…) arrives as a second instance's arguments. */
async function signInFromBrowser(argv: string[]) {
  const token = tokenFromArgs(argv);
  if (!token) return;
  // more than 15 minutes since "Sign in with your browser", or the app was started by the link: asked first, so
  // another page can't sign the app into someone else's account
  if (!waitingForBrowser()) {
    const ask: Electron.MessageBoxOptions = {
      type: "question",
      buttons: [m().signIn, m().cancel],
      defaultId: 0,
      cancelId: 1,
      message: m().signInAsk,
      detail: m().signInAskDetail,
    };
    const { response } = await (main ? dialog.showMessageBox(main, ask) : dialog.showMessageBox(ask));
    if (response !== 0) {
      log("main", "login: browser link turned down");
      return;
    }
  }
  auth.useToken(token);
  provider.reset();
  const status = await authStatus();
  // a refused token is forgotten by authStatus: the app stays signed out and keeps waiting for another try
  if (status.mode === "session") {
    // the link stays registered: next time the bookmark alone signs in (after the question above)
    finishBrowserSignIn();
    log("main", "login: signed in through the browser");
  } else {
    log("main", "login: browser token refused");
    send(main, "auth:browserRefused", null);
  }
  send(main, "auth:changed", status);
}

let pendingUrls: string[] = [];

function handleIncomingUrls(urls: string[]) {
  if (main && !main.webContents.isLoading()) {
    showWindow(main);
    void signInFromBrowser(urls);
  } else {
    pendingUrls.push(...urls);
  }
}

app.on("second-instance", (_e, argv) => {
  handleIncomingUrls(argv);
});

app.on("open-url", (event, url) => {
  event.preventDefault();
  handleIncomingUrls([url]);
});

app.on("window-all-closed", () => {
  app.quit();
});
app.on("activate", () => {
  showWindow(main);
});
app.on("before-quit", () => {
  quitting = true;
  store().flush();
  flushAlternatives();
  flushLyrics();
  flushLocalPlaylists();
  flushLocalTracks();
  flushLocalLikes();
  setDiscordEnabled(false);
});
process.on("uncaughtException", (err) => log("main", `uncaught: ${err.stack ?? err.message}`));

/**
 * Started with an encryption key other than the one on disk (seen right after an update, while the old copy was still
 * closing): nothing saved opens, so the sign-in looks gone. One restart reads the key again. Tried
 * once for the same values, so a key that is really gone (another Windows user) doesn't restart the app every time.
 */
function restartForKey(): boolean {
  const bad = unopenedSecrets();
  if (!bad.length) return false;
  const mark = join(app.getPath("userData"), "key-restart");
  const tried = createHash("sha1").update(bad.join("|")).digest("hex");
  let last = "";
  try {
    last = readFileSync(mark, "utf8");
  } catch {
    /* never restarted */
  }
  if (last === tried) {
    log("main", `${bad.length} saved secret(s) can't be opened, even after a restart`);
    return false;
  }
  writeFileSync(mark, tried);
  log("main", `${bad.length} saved secret(s) can't be opened: restarting once to read the key again`);
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== "--updated") });
  app.exit(0);
  return true;
}

void app.whenReady().then(async () => {
  if (!firstInstance || restartForKey()) return;
  // where a slow start goes: before this, Chromium itself (on Linux often a desktop portal or D-Bus that doesn't answer)
  const readyMs = Math.round(process.uptime() * 1000);
  /** a start step that takes over half a second goes into the log (a slow start on Linux: which one it was) */
  const timed = <T>(name: string, run: () => T): T => {
    const t = performance.now();
    const out = run();
    const ms = Math.round(performance.now() - t);
    if (ms > 500) log("main", `start: ${name} took ${ms} ms`);
    return out;
  };
  const timedAsync = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
    const t = performance.now();
    const out = await run();
    const ms = Math.round(performance.now() - t);
    if (ms > 500) log("main", `start: ${name} took ${ms} ms`);
    return out;
  };
  scSession().setUserAgent(chromeUserAgent());
  allowAudioCors();
  serveBackgrounds();
  serveLocalTracks();
  // backgrounds left over from a change while the old one was still playing
  dropBackgrounds(prefs().look.bgFile);
  registerIpc();
  await timedAsync("sign-in", () => auth.restore());
  const p = prefs();
  main = timed("window", () => createMainWindow({ startHidden: startedHidden() && p.startMinimized, closeToTray: () => prefs().closeToTray, quitting: () => quitting }));
  main.once("ready-to-show", () => log("main", `start: our code at ${scriptStartMs} ms, modules loaded at ${modulesLoadedMs} ms, ready in ${readyMs} ms, window in ${Math.round(process.uptime() * 1000)} ms`));
  // an empty window (the page never drawn) leaves nothing in the log otherwise: what failed, and with which graphics
  main.webContents.on("render-process-gone", (_e, d) => log("main", `page process gone: ${d.reason} (exit ${d.exitCode})`));
  main.webContents.on("did-fail-load", (_e, code, desc, url, isMain) => {
    if (isMain) log("main", `page didn't load: ${desc} (${code}) ${url}`);
  });
  main.webContents.once("did-finish-load", () => {
    const status = app.getGPUFeatureStatus() as unknown as Record<string, string>;
    log("main", `start: page loaded; ${systemName()}; gpu_compositing ${status.gpu_compositing}, webgl ${status.webgl}${memorySaver ? "; memory saver on" : ""}`);
  });
  main.on("closed", () => (main = null));
  // the app's own load, for "Report a problem"
  watchLoad(() => ({ playing: playerInfo.playing, window: !main ? "closed" : !main.isVisible() ? "in the tray" : main.isMinimized() ? "minimized" : main.isFocused() ? "in front" : "shown" }));
  // started by the browser sign-in's link (the app wasn't running)
  main.webContents.once("did-finish-load", () => {
    const startupArgs = [...process.argv, ...pendingUrls];
    pendingUrls = [];
    void signInFromBrowser(startupArgs);
  });
  // links open the installed app (in development they would point at this checkout)
  if (app.isPackaged) {
    // an AppImage writes its menu entry first: the link handler is that entry
    timed("menu entry", integrateLinux);
    timed("links", registerLinks);
  }
  // Windows forgets the taskbar buttons while the window is hidden
  main.on("show", () => updateThumbar(main, playerInfo, command, true));
  timed("tray", () => createTray({
    window: () => main,
    command,
    quit: () => {
      quitting = true;
      app.quit();
    },
  }));
  initHotkeys((action) => (action === "showWindow" ? showWindow(main) : send(main, "player:command", action)));
  const failed = timed("hotkeys", () => applyHotkeys(p.hotkeys));
  timed("discord", () => setDiscordEnabled(p.discordPresence));
  main.webContents.once("did-finish-load", () => send(main, "hotkeys:failed", failed));
  timed("autostart", () => applyAutostart(p.startWithWindows));
  log("main", `start: set up in ${Math.round(process.uptime() * 1000) - readyMs} ms after ready`);
  updater.initUpdater(() => main, () => prefs().checkUpdates);
});
