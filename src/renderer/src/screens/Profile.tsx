import { artwork } from "@shared/types";
import { useMemo } from "react";
import type { QueueSource } from "@shared/types";
import { useUser, useUserTracks } from "@/api/queries";
import ListFilter, { useListFilter } from "@/components/tracks/ListFilter";
import TrackList from "@/components/tracks/TrackList";
import { PaperButton } from "@/components/ui/Buttons";
import Tabs from "@/components/ui/Tabs";
import Icon from "@/components/ui/Icon";
import { Screen } from "@/components/ui/Screen";
import { EmptyState, ErrorState, Loading } from "@/components/ui/States";
import { useT } from "@/i18n";
import { compactNumber } from "@/lib/format";
import { saveProfile, unsaveProfile } from "@/lib/links";
import { call } from "@/lib/sky";
import { useSettings } from "@/state/settings";
import { useAuth } from "@/state/auth";
import { useViewState } from "@/state/viewState";
import { LikesList } from "./Likes";
import { PlaylistsView } from "./Playlists";

type Tab = "tracks" | "likes" | "playlists";

/** The tracks a user uploaded, paged in while scrolling; the queue keeps loading them as it plays. */
function UserTracks({ userId, label }: { userId: number; label: string }) {
  const t = useT();
  const q = useUserTracks(userId);
  const tracks = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  const cursor = q.data?.pages[q.data.pages.length - 1]?.next ?? null;
  const source = useMemo<QueueSource>(() => ({ kind: "userTracks", userId, cursor }), [userId, cursor]);
  const f = useListFilter(`tracks:${userId}`, tracks, source, { hasMore: !!q.hasNextPage, loadingMore: q.isFetchingNextPage, loadMore: () => void q.fetchNextPage() });
  if (q.isPending) return <Loading />;
  if (q.isError && !tracks.length) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!tracks.length) return <EmptyState caption={t.emptyTracks} />;
  return (
    <>
      <ListFilter f={f} count={f.tracks.length} />
      {f.tracks.length ? (
        <TrackList tracks={f.tracks} source={f.source} hasMore={!f.active && q.hasNextPage} loadingMore={q.isFetchingNextPage} onLoadMore={() => void q.fetchNextPage()} label={label} />
      ) : (
        <EmptyState caption={f.loadingAll ? t.loadingAll : t.nothingFound} />
      )}
      {q.isFetchNextPageError && <ErrorState compact error={q.error} onRetry={() => void q.fetchNextPage()} />}
    </>
  );
}

/** Any user's public tracks, likes and playlists — works without signing in. Can be kept in the sidebar. */
export default function Profile({ userId }: { userId: number }) {
  const t = useT();
  const saved = useSettings((s) => s.savedProfiles.some((p) => p.id === userId));
  const signedInUser = useAuth((s) => (s.status?.mode === "session" ? s.status.user : null));
  const isMe = signedInUser?.id === userId;
  const user = useUser(userId);
  const u = user.data;
  // artists open on their own tracks; listeners (no uploads) on their likes
  const [tab, setTab] = useViewState<Tab>("tab", u && !u.trackCount ? "likes" : "tracks");

  return (
    <Screen label={u?.username ?? t.profiles} part={tab}>
      {user.isError && !u ? (
        <ErrorState error={user.error} onRetry={() => void user.refetch()} />
      ) : (
        <header className="relative isolate mb-5 min-h-[18rem] overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-glow/20 via-[var(--panel)] to-black/50 shadow-[0_16px_45px_rgba(0,0,0,0.24)] lg:aspect-[2.55/1] lg:min-h-[18rem]">
          {u?.bannerUrl && <img src={u.bannerUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-center opacity-90" draggable={false} />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/10" />
          <div className="relative flex min-h-[18rem] flex-col justify-end gap-5 p-5 sm:p-7">
            <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-end md:gap-5">
              <div className="flex min-w-0 items-end gap-4 md:flex-1 md:gap-5">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-white/70 bg-[var(--paper)] shadow-[0_6px_24px_rgba(0,0,0,0.42)] sm:h-28 sm:w-28">
                {u?.avatarUrl && <img src={artwork(u.avatarUrl, "t300x300") ?? undefined} alt="" className="h-full w-full object-cover" draggable={false} />}
              </div>
              <div className="min-w-0 flex-1 pb-1">
                {isMe && <div className="mb-1 font-type text-[10px] uppercase tracking-[0.24em] text-white/70">{t.myProfile}</div>}
                <h1 className="display-heading break-words text-3xl leading-tight text-white drop-shadow md:text-5xl">{u?.username}</h1>
                {u && <div className="mt-1 flex flex-wrap gap-x-3 font-type text-xs text-white/75 sm:text-sm">{u.city && <span>{u.city}</span>}{u.followers !== null && <span>{t.followers(compactNumber(u.followers))}</span>}</div>}
              </div>
              </div>
              <div className="flex shrink-0 justify-end gap-1.5 md:mb-1">
                {u && !isMe && <PaperButton className="!border-white/30 !bg-black/30 !text-white hover:!bg-black/50" onClick={() => (saved ? unsaveProfile(userId) : saveProfile(u))} aria-pressed={saved}><Icon name={saved ? "close" : "plus"} size={16} /> <span className="hidden sm:inline">{saved ? t.removeProfile : t.addProfile}</span></PaperButton>}
                {u?.permalinkUrl && <PaperButton className="!border-white/30 !bg-black/30 !text-white hover:!bg-black/50" aria-label={t.openOnSoundCloud} title={t.openOnSoundCloud} onClick={() => void call("shell:open", u.permalinkUrl)}><Icon name="external" size={16} /></PaperButton>}
              </div>
            </div>
            {u?.description && <p className="line-clamp-2 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-white/85">{u.description}</p>}
            {u && (
              <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-white/15 pt-3 font-type text-xs text-white/85 sm:gap-x-9">
                {u.trackCount !== null && <span><b className="mr-1.5 text-white">{compactNumber(u.trackCount)}</b>{t.tracksTab}</span>}
                {u.likesCount !== null && <span><b className="mr-1.5 text-white">{compactNumber(u.likesCount)}</b>{t.likes}</span>}
                {u.playlistCount !== null && <span><b className="mr-1.5 text-white">{compactNumber(u.playlistCount)}</b>{t.playlists}</span>}
                {u.followingsCount !== null && <span><b className="mr-1.5 text-white">{compactNumber(u.followingsCount)}</b>{t.following}</span>}
              </div>
            )}
          </div>
        </header>
      )}
      <Tabs
        options={[
          ["tracks", t.tracksTab],
          ["likes", t.likes],
          ["playlists", t.playlists],
        ]}
        value={tab}
        onChange={setTab}
        className="mb-4"
      />
      {!u && user.isPending ? (
        <Loading />
      ) : tab === "tracks" ? (
        <UserTracks key={`t${userId}`} userId={userId} label={`${u?.username ?? ""} — ${t.tracksTab}`} />
      ) : tab === "likes" ? (
        <LikesList key={`l${userId}`} userId={userId} label={`${u?.username ?? ""} — ${t.likes}`} />
      ) : (
        <PlaylistsView key={`p${userId}`} userId={userId} />
      )}
    </Screen>
  );
}
