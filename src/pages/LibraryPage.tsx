import { useRef, useState } from 'react';
import {
  Check,
  Download,
  FileUp,
  FolderUp,
  Heart,
  Link2,
  ListMusic,
  Play,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import type { PlaylistModel, Song } from '../types/music.ts';
import { compositeProvider } from '../providers/CompositeMusicProvider.ts';
import {
  extractSpotifyPlaylistId,
  extractYouTubePlaylistId,
  fetchSpotifyPublicPlaylist,
  fetchYouTubeMusicPublicPlaylist,
} from '../providers/supportingApis.ts';
import {
  decodeBeatzzPlaylistLink,
  isBeatzzPlaylistLink,
} from '../utils/beatzzShareLink.ts';
import { resolveBeatzzPlaylistSongs } from '../utils/beatzzShareImport.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from '../components/Artwork.tsx';
import { SongRow } from '../components/SongRow.tsx';
import { parseBeatzzImportFile, SharePlaylistModal } from '../components/SharePlaylistModal.tsx';

type LibraryTab = 'playlists' | 'favorites' | 'local' | 'offline';

interface LibraryPageProps {
  onOpenMenu: (song: Song, anchorRect?: DOMRect) => void;
}

export function LibraryPage({ onOpenMenu }: LibraryPageProps) {
  const {
    playlists,
    createPlaylist,
    favorites,
    localSongs,
    importLocalFiles,
    removeLocalSong,
    offlineSongs,
    playSong,
    openDetail,
    preferredQuality,
    showToast,
    reloadLibrary,
  } = useBeatzz();

  const [tab, setTab] = useState<LibraryTab>('playlists');
  const [reloading, setReloading] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);

  // External URL / Beatzz Link playlist import state
  const [importMode, setImportMode] = useState<'beatzz' | 'spotify' | 'ytmusic' | null>(null);
  const [importUrl, setImportUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    matched: number;
    processed: number;
    total: number;
    title?: string;
  } | null>(null);
  const [importedPlaylistResult, setImportedPlaylistResult] = useState<PlaylistModel | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [shareTarget, setShareTarget] = useState<PlaylistModel | null>(null);

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim()) return;
    await createPlaylist(newPlName.trim());
    setNewPlName('');
    setShowCreateForm(false);
    showToast('Playlist created', 'success');
  };

  const handleExternalImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawInput = importUrl.trim();
    if (!rawInput) return;

    setImportedPlaylistResult(null);

    // Auto-detect Beatzz playlist links even if pasted into Spotify or YT Music import input
    if (isBeatzzPlaylistLink(rawInput)) {
      setImporting(true);
      setImportProgress({ matched: 0, processed: 0, total: 0 });
      try {
        const decoded = await decodeBeatzzPlaylistLink(rawInput);
        const songs = await resolveBeatzzPlaylistSongs(
          decoded,
          preferredQuality,
          setImportProgress
        );
        if (songs.length === 0) {
          throw new Error('Could not resolve playable tracks from this Beatzz link');
        }
        const pl = await createPlaylist(
          decoded.title,
          `Imported via Beatzz Link (${songs.length} tracks)`,
          songs,
          'Beatzz Link',
          decoded.coverUrl || songs.find((s) => s.artworkUrl)?.artworkUrl
        );
        setImportedPlaylistResult(pl);
        setImportUrl('');
        showToast(`Imported "${pl.name}" (${songs.length} tracks)`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Invalid Beatzz playlist link', 'error');
      } finally {
        setImporting(false);
      }
      return;
    }

    const spotifyId = extractSpotifyPlaylistId(rawInput);
    const ytId = extractYouTubePlaylistId(rawInput);

    if (!spotifyId && !ytId) {
      showToast(
        'Paste a valid Beatzz playlist link, public Spotify playlist URL, or YouTube Music playlist URL',
        'error'
      );
      return;
    }

    setImporting(true);
    setImportProgress({ matched: 0, processed: 0, total: 0 });
    try {
      const payload = spotifyId
        ? await fetchSpotifyPublicPlaylist(spotifyId)
        : await fetchYouTubeMusicPublicPlaylist(ytId!);

      if (payload.tracks.length === 0) {
        throw new Error('No tracks found in that public playlist');
      }

      const total = payload.tracks.length;
      setImportProgress({ matched: 0, processed: 0, total, title: payload.title });

      const matchedSongs: Song[] = [];
      const seenIds = new Set<string>();
      let processed = 0;

      let exactMatches = 0;

      // Match in small batches of 3 for speed + clean live progress
      for (let i = 0; i < payload.tracks.length; i += 3) {
        const batch = payload.tracks.slice(i, i + 3);
        const batchResults = await Promise.allSettled(
          batch.map((tr) =>
            compositeProvider.matchPlayableTrack(
              tr.title,
              tr.artist,
              preferredQuality,
              tr.durationMs
            )
          )
        );
        batchResults.forEach((res, idx) => {
          processed += 1;
          const tr = batch[idx];
          if (!tr) return;

          if (res.status === 'fulfilled' && res.value && !seenIds.has(res.value.id)) {
            exactMatches += 1;
            seenIds.add(res.value.id);
            const preservedArtwork =
              tr.artworkUrl ||
              (res.value.source === 'ONLINE_JIOSAAVN' || res.value.source === 'ONLINE_SUPABASE'
                ? res.value.artworkUrl
                : undefined);
            matchedSongs.push({
              ...res.value,
              title: tr.title || res.value.title,
              artist: tr.artist && tr.artist !== 'Unknown Artist' ? tr.artist : res.value.artist,
              artworkUrl: preservedArtwork,
              durationMs: tr.durationMs || res.value.durationMs,
            });
          } else {
            // Preserve the authentic imported track instead of substituting a random song or DJ remix.
            // It will resolve to a clean original stream on play when available (or play official preview if present).
            const fallbackId = tr.videoId
              ? `ytm_${tr.videoId}`
              : `imported_${Date.now()}_${processed}_${tr.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
            if (!seenIds.has(fallbackId)) {
              seenIds.add(fallbackId);
              matchedSongs.push({
                id: fallbackId,
                externalId: tr.videoId,
                title: tr.title,
                artist: tr.artist || 'Unknown Artist',
                durationMs: tr.durationMs || 0,
                artworkUrl: tr.artworkUrl,
                source: tr.videoId ? 'ONLINE_YTMUSIC' : 'ONLINE_MUSICBRAINZ',
                needsResolution: true,
              });
            }
          }
          setImportProgress({
            matched: exactMatches,
            processed,
            total,
            title: payload.title,
          });
        });
      }

      const pl = await createPlaylist(
        payload.title,
        payload.subtitle || `Imported (${exactMatches}/${total} full streams matched)`,
        matchedSongs,
        spotifyId ? 'Spotify' : 'YouTube Music',
        payload.coverUrl
      );

      setImportedPlaylistResult(pl);
      setImportUrl('');
      showToast(
        exactMatches === total
          ? `Imported "${pl.name}" (${exactMatches}/${total} matched)`
          : `Imported "${pl.name}" (${exactMatches}/${total} full streams matched, rest preserved cleanly without remixes)`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Playlist import failed', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleBeatzzJsonImport = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBeatzzImportFile(text);
      const created = await createPlaylist(
        parsed.name,
        parsed.description,
        parsed.songs,
        '.beatzz.json'
      );
      showToast(`Imported "${created.name}" (${created.songs.length} tracks)`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid .beatzz.json file', 'error');
    }
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      await importLocalFiles(e.dataTransfer.files);
      setTab('local');
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Your Library
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Playlists, liked songs, local audio files, and offline downloads
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> New Playlist
          </button>

          <button
            type="button"
            onClick={() => {
              setImportedPlaylistResult(null);
              setImportMode((m) => (m === 'beatzz' ? null : 'beatzz'));
            }}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] flex items-center gap-1.5"
          >
            <Link2 className="w-4 h-4 text-[var(--accent)]" /> Beatzz Link
          </button>

          <button
            type="button"
            onClick={() => {
              setImportedPlaylistResult(null);
              setImportMode((m) => (m === 'spotify' ? null : 'spotify'));
            }}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] flex items-center gap-1.5"
          >
            <Link2 className="w-4 h-4 text-[var(--emerald)]" /> Spotify
          </button>

          <button
            type="button"
            onClick={() => {
              setImportedPlaylistResult(null);
              setImportMode((m) => (m === 'ytmusic' ? null : 'ytmusic'));
            }}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] flex items-center gap-1.5"
          >
            <Link2 className="w-4 h-4 text-[var(--rose)]" /> YT Music
          </button>

          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--surface)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] flex items-center gap-1.5"
          >
            <FileUp className="w-4 h-4 text-[var(--emerald)]" /> Import .beatzz.json
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,.beatzz.json"
            className="hidden"
            onChange={(e) => {
              void handleBeatzzJsonImport(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Create Playlist Form */}
      {showCreateForm && (
        <form
          onSubmit={(e) => void handleCreatePlaylist(e)}
          className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] flex flex-col sm:flex-row gap-3"
        >
          <input
            type="text"
            value={newPlName}
            onChange={(e) => setNewPlName(e.target.value)}
            placeholder="Playlist name (e.g., Late Night Drive)"
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold"
          >
            Create
          </button>
        </form>
      )}

      {/* Import Beatzz Link / Spotify / YouTube Music URL */}
      {importMode && (
        <form
          onSubmit={(e) => void handleExternalImport(e)}
          className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] space-y-3"
        >
          <div>
            <h3 className="font-semibold text-sm text-[var(--text-primary)]">
              {importMode === 'beatzz'
                ? 'Import Beatzz Playlist Link'
                : importMode === 'spotify'
                  ? 'Import Public Spotify Playlist'
                  : 'Import Public YouTube Music Playlist'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {importMode === 'beatzz'
                ? 'Paste a shared Beatzz playlist link (or message containing one) from Web or Android.'
                : 'Paste a public playlist URL (Beatzz playlist links are also auto-detected here).'}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              placeholder={
                importMode === 'beatzz'
                  ? 'https://.../playlist#v=1&d=... or beatzz://playlist#v=1&d=...'
                  : importMode === 'spotify'
                    ? 'https://open.spotify.com/playlist/...'
                    : 'https://music.youtube.com/playlist?list=...'
              }
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={importing}
              className="min-h-[44px] px-5 rounded-xl bg-[#8EBBFF] text-[#181818] text-sm font-bold disabled:opacity-60"
            >
              {importing ? 'Importing...' : 'Import'}
            </button>
          </div>

          {importing && importProgress && (
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                <span>
                  {importProgress.title ? `Processing "${importProgress.title}"...` : 'Decoding playlist...'}
                </span>
                <span className="tabular-nums font-semibold">
                  {importProgress.matched} matched / {importProgress.processed} of {importProgress.total}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[var(--surface-high)] overflow-hidden">
                <div
                  className="h-full bg-[#8EBBFF] transition-all duration-200"
                  style={{
                    width: `${
                      importProgress.total > 0
                        ? Math.round((importProgress.processed / importProgress.total) * 100)
                        : 15
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {importedPlaylistResult && !importing && (
            <div className="p-3 rounded-xl bg-[var(--emerald)]/15 border border-[var(--emerald)]/35 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--emerald)]">
                <Check className="w-4 h-4 shrink-0" />
                <span>
                  Saved &ldquo;{importedPlaylistResult.name}&rdquo; ({importedPlaylistResult.songs.length} tracks)
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const targetId = importedPlaylistResult.id;
                  setImportMode(null);
                  setImportedPlaylistResult(null);
                  openDetail({ type: 'playlist', id: targetId, isUserPlaylist: true });
                }}
                className="min-h-[38px] px-4 rounded-lg bg-[var(--emerald)] text-[#181818] text-xs font-bold"
              >
                Open Playlist
              </button>
            </div>
          )}
        </form>
      )}

      {/* Library Section Tabs + Reload Button */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <div className="flex items-center gap-2" role="tablist">
          {(
            [
              { id: 'playlists', label: `Playlists (${playlists.length})`, icon: ListMusic },
              { id: 'favorites', label: `Liked Songs (${favorites.length})`, icon: Heart },
              { id: 'local', label: `Local Music (${localSongs.length})`, icon: FolderUp },
              { id: 'offline', label: `Offline (${offlineSongs.length})`, icon: Download },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`min-h-[44px] px-4 rounded-full text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'bg-[var(--surface)] border border-[var(--stroke)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            void (async () => {
              setReloading(true);
              try {
                await reloadLibrary();
              } finally {
                setReloading(false);
              }
            })();
          }}
          disabled={reloading}
          aria-label="Reload library"
          title="Reload & sync library"
          className="min-h-[44px] px-4 rounded-full bg-[var(--surface)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] flex items-center gap-2 whitespace-nowrap transition-colors disabled:opacity-60 shrink-0"
        >
          <RefreshCw className={`w-4 h-4 text-[var(--accent)] ${reloading ? 'animate-spin' : ''}`} />
          Reload
        </button>
      </div>

      {/* Playlists Tab */}
      {tab === 'playlists' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {playlists.length === 0 ? (
            <div className="sm:col-span-2 lg:col-span-3 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-8 text-center">
              <p className="font-semibold text-[var(--text-primary)]">No playlists yet</p>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Create a playlist, import from Spotify/YT Music, or import a .beatzz.json file.
              </p>
            </div>
          ) : (
            playlists.map((pl) => (
              <div
                key={pl.id}
                className="group rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-4 flex items-center gap-3.5 hover:bg-[var(--surface-elevated)] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => openDetail({ type: 'playlist', id: pl.id, isUserPlaylist: true })}
                  className="flex-1 min-w-0 flex items-center gap-3.5 text-left"
                >
                  <Artwork
                    src={pl.artworkUrl || pl.songs[0]?.artworkUrl}
                    alt={pl.name}
                    className="w-16 h-16"
                    rounded="xl"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[var(--text-primary)] truncate">{pl.name}</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {pl.songs.length} track{pl.songs.length === 1 ? '' : 's'}
                      {pl.importedFrom ? ` · ${pl.importedFrom}` : ''}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setShareTarget(pl)}
                  aria-label={`Share ${pl.name}`}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--surface-high)]"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Favorites Tab */}
      {tab === 'favorites' && (
        <div className="space-y-3">
          {favorites.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-8 text-center">
              <p className="font-semibold text-[var(--text-primary)]">No liked songs yet</p>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Tap the heart icon on any track to build your Favorites collection.
              </p>
            </div>
          ) : (
            <>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void playSong(favorites[0], favorites, 0)}
                  className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold flex items-center gap-2"
                >
                  <Play className="w-4 h-4 fill-current" /> Play All ({favorites.length})
                </button>
              </div>
              <div className="bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2 space-y-1">
                {favorites.map((song, idx) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    index={idx}
                    queueContext={favorites}
                    onOpenMenu={onOpenMenu}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Local Music Tab */}
      {tab === 'local' && (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => void handleDropFiles(e)}
            className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-[var(--accent)] bg-[var(--accent-container)]/35'
                : 'border-[var(--stroke)] bg-[var(--surface)]'
            }`}
          >
            <FolderUp className="w-8 h-8 mx-auto text-[var(--accent)]" />
            <p className="mt-2 font-semibold text-sm text-[var(--text-primary)]">
              Drag & drop MP3, M4A, FLAC, WAV, or OGG files here
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Files are stored locally in your browser&apos;s IndexedDB for persistent playback.
            </p>
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="mt-3 min-h-[44px] px-5 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold"
            >
              Choose Audio Files
            </button>
            <input
              ref={audioInputRef}
              type="file"
              multiple
              accept="audio/*,.mp3,.m4a,.flac,.wav,.ogg"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void importLocalFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {localSongs.length > 0 && (
            <div className="bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2 space-y-1">
              {localSongs.map((song, idx) => (
                <SongRow
                  key={song.id}
                  song={song}
                  index={idx}
                  queueContext={localSongs}
                  onOpenMenu={onOpenMenu}
                  rightSlot={
                    <button
                      type="button"
                      onClick={() => void removeLocalSong(song.id)}
                      aria-label={`Delete local file ${song.title}`}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--rose)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  }
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Offline Saved Tab */}
      {tab === 'offline' && (
        <div className="space-y-3">
          {offlineSongs.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-8 text-center">
              <p className="font-semibold text-[var(--text-primary)]">No offline tracks saved</p>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Use the download icon on any track to cache it locally for offline listening.
              </p>
            </div>
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2 space-y-1">
              {offlineSongs.map((song, idx) => (
                <SongRow
                  key={song.id}
                  song={song}
                  index={idx}
                  queueContext={offlineSongs}
                  onOpenMenu={onOpenMenu}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {shareTarget && (
        <SharePlaylistModal
          title={shareTarget.name}
          description={shareTarget.description}
          artworkUrl={shareTarget.artworkUrl || shareTarget.songs[0]?.artworkUrl}
          songs={shareTarget.songs}
          onClose={() => setShareTarget(null)}
        />
      )}
    </div>
  );
}
