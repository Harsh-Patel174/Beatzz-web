import { useState } from 'react';
import { Check, Copy, Download, Link2, Share2, X } from 'lucide-react';
import type { BeatzzExportFile, PlaylistModel, Song } from '../types/music.ts';
import { encodeBeatzzPlaylistLink } from '../utils/beatzzShareLink.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';

interface SharePlaylistModalProps {
  title: string;
  description?: string;
  artworkUrl?: string;
  songs: Song[];
  onClose: () => void;
}

export function SharePlaylistModal({
  title,
  description,
  artworkUrl,
  songs,
  onClose,
}: SharePlaylistModalProps) {
  const { showToast } = useBeatzz();
  const [copiedMode, setCopiedMode] = useState<'link' | 'text' | 'json' | null>(null);

  const getShareUrl = async (): Promise<string> => {
    return encodeBeatzzPlaylistLink({
      name: title,
      artworkUrl: artworkUrl || songs.find((s) => s.artworkUrl)?.artworkUrl,
      songs,
    });
  };

  const buildTracklistText = (shareUrl?: string) => {
    const header = `🎵 ${title}${description ? ` — ${description}` : ''} (${songs.length} tracks)\n`;
    const lines = songs.map((s, i) => `${i + 1}. ${s.title} — ${s.artist}`);
    const footer = shareUrl ? `\n\nOpen in Beatzz:\n${shareUrl}` : '\n\nShared via Beatzz';
    return `${header}\n${lines.join('\n')}${footer}`;
  };

  const buildExportJson = (): BeatzzExportFile => ({
    format: 'beatzz-playlist-v1',
    exportedAt: new Date().toISOString(),
    playlist: {
      name: title,
      description,
      songs,
    },
  });

  const handleCopyPlaylistLink = async () => {
    try {
      const url = await getShareUrl();
      await navigator.clipboard.writeText(url);
      setCopiedMode('link');
      showToast('Playlist link copied to clipboard', 'success');
      setTimeout(() => setCopiedMode(null), 2000);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate playlist link', 'error');
    }
  };

  const handleSharePlaylistLink = async () => {
    try {
      const url = await getShareUrl();
      if (navigator.share) {
        try {
          await navigator.share({
            title: `${title} · Beatzz`,
            text: `Listen to "${title}" on Beatzz (${songs.length} tracks)`,
            url,
          });
          return;
        } catch {
          // Fall back to clipboard copy
        }
      }
      await navigator.clipboard.writeText(url);
      setCopiedMode('link');
      showToast('Playlist link copied to clipboard', 'success');
      setTimeout(() => setCopiedMode(null), 2000);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to share playlist link', 'error');
    }
  };

  const handleNativeShare = async () => {
    let url: string | undefined;
    try {
      if (songs.length > 0) url = await getShareUrl();
    } catch {
      // Optional link append
    }
    const text = buildTracklistText(url);
    if (navigator.share) {
      try {
        await navigator.share({ title: `${title} · Beatzz`, text, url });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyText(url);
  };

  const handleCopyText = async (precomputedUrl?: string) => {
    try {
      let url = precomputedUrl;
      if (!url && songs.length > 0) {
        url = await getShareUrl().catch(() => undefined);
      }
      await navigator.clipboard.writeText(buildTracklistText(url));
      setCopiedMode('text');
      showToast('Tracklist copied to clipboard', 'success');
      setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      showToast('Clipboard copy unavailable', 'error');
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(buildExportJson(), null, 2));
      setCopiedMode('json');
      showToast('Portable playlist JSON copied', 'success');
      setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      showToast('Clipboard copy unavailable', 'error');
    }
  };

  const handleDownloadBeatzzFile = () => {
    const payload = JSON.stringify(buildExportJson(), null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = title.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'playlist';
    a.href = url;
    a.download = `${safeName}.beatzz.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${safeName}.beatzz.json`, 'success');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${title}`}
    >
      <div
        className="w-full sm:max-w-md bg-[var(--surface)] border border-[var(--stroke)] rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-[var(--stroke)]">
          <div>
            <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
              Share Playlist
            </h3>
            <p className="text-xs text-[var(--text-secondary)] truncate max-w-[260px]">
              {title} · {songs.length} tracks
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share sheet"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            disabled={songs.length === 0}
            onClick={() => void handleCopyPlaylistLink()}
            className="w-full min-h-[48px] flex items-center justify-between px-4 rounded-xl bg-[#8EBBFF] text-[#181818] font-bold text-sm hover:opacity-95 disabled:opacity-50"
          >
            <span className="flex items-center gap-2.5">
              {copiedMode === 'link' ? (
                <Check className="w-4 h-4" />
              ) : (
                <Link2 className="w-4 h-4" />
              )}
              Copy playlist link
            </span>
          </button>

          <button
            type="button"
            disabled={songs.length === 0}
            onClick={() => void handleSharePlaylistLink()}
            className="w-full min-h-[48px] flex items-center justify-between px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-primary)] font-semibold text-sm hover:bg-[var(--surface-high)] disabled:opacity-50"
          >
            <span className="flex items-center gap-2.5">
              <Share2 className="w-4 h-4 text-[#8EBBFF]" />
              Share playlist link
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleNativeShare()}
            className="w-full min-h-[48px] flex items-center justify-between px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-primary)] font-medium text-sm hover:bg-[var(--surface-high)]"
          >
            <span className="flex items-center gap-2.5">
              <Share2 className="w-4 h-4 text-[var(--accent)]" />
              Share tracklist
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="w-full min-h-[48px] flex items-center justify-between px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-primary)] font-medium text-sm hover:bg-[var(--surface-high)]"
          >
            <span className="flex items-center gap-2.5">
              {copiedMode === 'text' ? (
                <Check className="w-4 h-4 text-[var(--emerald)]" />
              ) : (
                <Copy className="w-4 h-4 text-[var(--accent)]" />
              )}
              Copy Tracklist Text
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyJson()}
            className="w-full min-h-[48px] flex items-center justify-between px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-primary)] font-medium text-sm hover:bg-[var(--surface-high)]"
          >
            <span className="flex items-center gap-2.5">
              {copiedMode === 'json' ? (
                <Check className="w-4 h-4 text-[var(--emerald)]" />
              ) : (
                <Copy className="w-4 h-4 text-[var(--accent)]" />
              )}
              Copy Portable JSON
            </span>
          </button>

          <button
            type="button"
            onClick={handleDownloadBeatzzFile}
            className="w-full min-h-[48px] flex items-center justify-between px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-primary)] font-medium text-sm hover:bg-[var(--surface-high)]"
          >
            <span className="flex items-center gap-2.5">
              <Download className="w-4 h-4 text-[var(--emerald)]" />
              Export .beatzz.json File
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function parseBeatzzImportFile(rawJson: string): PlaylistModel {
  const parsed = JSON.parse(rawJson) as Partial<BeatzzExportFile> & {
    name?: string;
    songs?: Song[];
  };

  const playlistObj = parsed.playlist ?? (parsed.songs ? { name: parsed.name || 'Imported Playlist', songs: parsed.songs } : null);
  if (!playlistObj || !Array.isArray(playlistObj.songs)) {
    throw new Error('Invalid .beatzz.json playlist format');
  }
  const now = Date.now();
  return {
    id: `pl_${now}_${Math.random().toString(36).slice(2, 6)}`,
    name: String(playlistObj.name || 'Imported Playlist'),
    description: playlistObj.description ? String(playlistObj.description) : undefined,
    artworkUrl: playlistObj.songs[0]?.artworkUrl,
    songs: playlistObj.songs.filter((s) => s && s.title && s.artist),
    createdAt: now,
    updatedAt: now,
    importedFrom: '.beatzz.json',
  };
}
