import { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  ListMusic,
  Loader2,
  Plus,
  Smartphone,
  X,
} from 'lucide-react';
import type { PlaylistModel } from '../types/music.ts';
import {
  decodeBeatzzPlaylistLink,
  isBeatzzPlaylistLink,
  type DecodedBeatzzPlaylist,
} from '../utils/beatzzShareLink.ts';
import {
  resolveBeatzzPlaylistSongs,
  type BeatzzImportProgress,
} from '../utils/beatzzShareImport.ts';
import { formatDuration } from '../utils/normalize.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from './Artwork.tsx';

export function SharedPlaylistPreviewModal() {
  const {
    createPlaylist,
    openDetail,
    setActiveTab,
    preferredQuality,
    showToast,
  } = useBeatzz();

  const [decoded, setDecoded] = useState<DecodedBeatzzPlaylist | null>(null);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [progress, setProgress] = useState<BeatzzImportProgress | null>(null);
  const [savedPlaylist, setSavedPlaylist] = useState<PlaylistModel | null>(null);

  useEffect(() => {
    const checkCurrentUrl = async () => {
      const fullUrl = window.location.href;
      if (!isBeatzzPlaylistLink(fullUrl)) return;
      try {
        setDecodeError(null);
        setSavedPlaylist(null);
        const result = await decodeBeatzzPlaylistLink(fullUrl);
        setDecoded(result);
      } catch (err) {
        setDecodeError(
          err instanceof Error ? err.message : 'Unable to decode shared Beatzz playlist link'
        );
      }
    };

    void checkCurrentUrl();
    const onUrlChange = () => void checkCurrentUrl();
    window.addEventListener('hashchange', onUrlChange);
    window.addEventListener('popstate', onUrlChange);
    return () => {
      window.removeEventListener('hashchange', onUrlChange);
      window.removeEventListener('popstate', onUrlChange);
    };
  }, []);

  const dismiss = () => {
    setDecoded(null);
    setDecodeError(null);
    setSavedPlaylist(null);
    setProgress(null);
    if (window.location.pathname === '/playlist' || window.location.hash.includes('d=')) {
      window.history.replaceState(null, '', '/');
    }
  };

  const handleCopyToLibrary = async () => {
    if (!decoded) return;
    setCopying(true);
    try {
      const songs = await resolveBeatzzPlaylistSongs(decoded, preferredQuality, setProgress);
      if (songs.length === 0) {
        throw new Error('Could not match any playable tracks from this playlist');
      }
      const pl = await createPlaylist(
        decoded.title,
        `Shared Beatzz Playlist (${songs.length} tracks)`,
        songs,
        'Beatzz Link',
        decoded.coverUrl || songs.find((s) => s.artworkUrl)?.artworkUrl
      );
      setSavedPlaylist(pl);
      showToast(`Copied "${pl.name}" to your Library`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to copy playlist', 'error');
    } finally {
      setCopying(false);
    }
  };

  if (!decoded && !decodeError) return null;

  const appDeepLink = decoded ? `beatzz://playlist#v=1&d=${decoded.rawPayload}` : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
      onClick={dismiss}
      role="dialog"
      aria-modal="true"
      aria-label="Shared Beatzz Playlist Preview"
    >
      <div
        className="w-full sm:max-w-lg bg-[var(--surface)] border border-[var(--stroke)] rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[var(--stroke)]">
          <div className="flex items-center gap-3.5 min-w-0">
            <Artwork
              src={decoded?.coverUrl || decoded?.tracks.find((t) => t.song.artworkUrl)?.song.artworkUrl}
              alt={decoded?.title || 'Shared Playlist'}
              className="w-16 h-16 shrink-0"
              rounded="xl"
            />
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#8EBBFF] text-[#181818] text-[10px] font-bold uppercase tracking-wider">
                <ListMusic className="w-3 h-3" /> Beatzz Playlist Link
              </span>
              <h2 className="font-display font-bold text-lg text-[var(--text-primary)] truncate mt-1">
                {decoded?.title || 'Invalid Playlist Link'}
              </h2>
              {decoded && (
                <p className="text-xs text-[var(--text-secondary)]">
                  {decoded.tracks.length} track{decoded.tracks.length === 1 ? '' : 's'}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={dismiss}
            aria-label="Close shared playlist preview"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {decodeError ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-sm text-[var(--rose)] font-medium">{decodeError}</p>
            <button
              type="button"
              onClick={dismiss}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--surface-elevated)] text-sm font-semibold text-[var(--text-primary)]"
            >
              Dismiss
            </button>
          </div>
        ) : (
          decoded && (
            <>
              {/* Tracklist Preview */}
              <div className="flex-1 overflow-y-auto my-3 space-y-1.5 pr-1 max-h-72">
                {decoded.tracks.map((entry, idx) => (
                  <div
                    key={`${entry.song.id}_${idx}`}
                    className="flex items-center gap-3 p-2 rounded-xl bg-[var(--surface-elevated)]/60"
                  >
                    <span className="w-5 text-center text-xs tabular-nums text-[var(--text-muted)]">
                      {idx + 1}
                    </span>
                    <Artwork
                      src={entry.song.artworkUrl}
                      alt={entry.song.title}
                      className="w-10 h-10"
                      rounded="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {entry.song.title}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
                        {entry.song.artist}
                      </p>
                    </div>
                    {entry.song.durationMs > 0 && (
                      <span className="text-xs tabular-nums text-[var(--text-muted)] shrink-0">
                        {formatDuration(entry.song.durationMs)}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {copying && progress && progress.total > 0 && (
                <div className="space-y-1.5 pb-3">
                  <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                    <span>Copying &amp; matching tracks...</span>
                    <span className="tabular-nums font-semibold">
                      {progress.matched} matched / {progress.processed} of {progress.total}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-high)] overflow-hidden">
                    <div
                      className="h-full bg-[#8EBBFF] transition-all duration-200"
                      style={{
                        width: `${Math.round((progress.processed / progress.total) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col sm:flex-row gap-2.5 pt-3 border-t border-[var(--stroke)]">
                {savedPlaylist ? (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = savedPlaylist.id;
                      dismiss();
                      setActiveTab('library');
                      openDetail({ type: 'playlist', id: targetId, isUserPlaylist: true });
                    }}
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[var(--emerald)] text-[#181818] font-bold text-sm flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4" /> Open Playlist
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={copying}
                    onClick={() => void handleCopyToLibrary()}
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#8EBBFF] text-[#181818] font-bold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
                  >
                    {copying ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    {copying ? 'Copying...' : 'Copy Playlist to Library'}
                  </button>
                )}

                {appDeepLink && (
                  <a
                    href={appDeepLink}
                    className="sm:hidden min-h-[48px] px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-primary)] font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <Smartphone className="w-4 h-4 text-[var(--accent)]" />
                    Open in Beatzz App
                    <ExternalLink className="w-3.5 h-3.5 opacity-70" />
                  </a>
                )}
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
}
