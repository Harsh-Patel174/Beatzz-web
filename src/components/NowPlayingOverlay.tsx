import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Download,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  MoreHorizontal,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Song } from '../types/music.ts';
import { AUDIO_QUALITY_OPTIONS } from '../types/music.ts';
import { formatDuration } from '../utils/normalize.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from './Artwork.tsx';

interface NowPlayingOverlayProps {
  onOpenMenu: (song: Song, anchorRect?: DOMRect) => void;
}

export function NowPlayingOverlay({ onOpenMenu }: NowPlayingOverlayProps) {
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    currentSong,
    isPlaying,
    isBuffering,
    positionMs,
    durationMs,
    volume,
    shuffle,
    repeatMode,
    preferredQuality,
    sleepTimer,
    lyrics,
    togglePlayPause,
    playNext,
    playPrevious,
    seekToMs,
    setVolume,
    toggleShuffle,
    cycleRepeatMode,
    isFavorite,
    toggleFavorite,
    isOfflineSaved,
    toggleOfflineSave,
    queueOpen,
    setQueueOpen,
    setEqOpen,
    setSleepTimerOpen,
    setQualityPickerOpen,
    pipWindow,
    pipSupported,
    togglePip,
  } = useBeatzz();

  const [showLyrics, setShowLyrics] = useState(false);
  const lastVolRef = useRef(0.9);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  const activeLyricIndex = useMemo(() => {
    if (lyrics.syncedLines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.syncedLines.length; i++) {
      if (lyrics.syncedLines[i].timeMs <= positionMs + 250) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics.syncedLines, positionMs]);

  const currentLyricPreview =
    activeLyricIndex >= 0 ? lyrics.syncedLines[activeLyricIndex]?.text : undefined;

  useEffect(() => {
    if (showLyrics && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIndex, showLyrics]);

  // Keyboard shortcuts when Now Playing is open (or global when not typing)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!currentSong) return;

      if (e.code === 'Space') {
        e.preventDefault();
        void togglePlayPause();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekToMs(Math.min(durationMs || positionMs + 5000, positionMs + 5000));
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekToMs(Math.max(0, positionMs - 5000));
      } else if (e.key === 'n' || e.key === 'N') {
        void playNext();
      } else if (e.key === 'p' || e.key === 'P') {
        void playPrevious();
      } else if (e.key === 'm' || e.key === 'M') {
        if (volume > 0) {
          lastVolRef.current = volume;
          setVolume(0);
        } else {
          setVolume(lastVolRef.current || 0.85);
        }
      } else if (e.code === 'Escape' && nowPlayingOpen) {
        setNowPlayingOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentSong,
    durationMs,
    nowPlayingOpen,
    playNext,
    playPrevious,
    positionMs,
    seekToMs,
    setNowPlayingOpen,
    setVolume,
    togglePlayPause,
    volume,
  ]);

  if (!nowPlayingOpen || !currentSong) return null;

  const fav = isFavorite(currentSong.id);
  const offline = isOfflineSaved(currentSong.id) || currentSong.isOfflineSaved;
  const qualityObj = AUDIO_QUALITY_OPTIONS.find((q) => q.id === preferredQuality);

  const sleepBadgeText = sleepTimer.active
    ? sleepTimer.mode === 'end_of_track'
      ? 'Track end'
      : `${Math.ceil(sleepTimer.remainingMs / 60_000)}m`
    : null;

  const seekMax = Math.max(durationMs, 1000);
  const seekVal = Math.min(positionMs, seekMax);
  const seekPct = durationMs > 0 ? Math.min(100, Math.max(0, (seekVal / seekMax) * 100)) : 0;
  const volPct = Math.min(100, Math.max(0, volume * 100));

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-[#121214] text-white overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Now Playing: ${currentSong.title}`}
    >
      {/* Ambient blurred artwork background + dark translucent scrim */}
      {currentSong.artworkUrl && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center scale-110 blur-3xl opacity-45 transition-all duration-700"
          style={{ backgroundImage: `url("${currentSong.artworkUrl}")` }}
        />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/70 to-[#121214]/95"
      />

      <div
        className={`relative z-10 flex-1 flex flex-col min-h-0 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          queueOpen ? 'md:pr-[28rem]' : 'md:pr-0'
        }`}
      >
      {/* Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-4 sm:px-8 pt-4 pb-2">
        <button
          type="button"
          onClick={() => setNowPlayingOpen(false)}
          aria-label="Minimize Now Playing"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
        >
          <ChevronDown className="w-6 h-6" />
        </button>

        <div className="text-center">
          <p className="text-[11px] uppercase tracking-widest text-white/65 font-semibold">
            Now Playing
          </p>
          {currentSong.album && (
            <p className="text-xs text-white/85 font-medium truncate max-w-[200px] sm:max-w-xs">
              {currentSong.album}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => onOpenMenu(currentSong, e.currentTarget.getBoundingClientRect())}
          aria-label="More track options"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
        >
          <MoreHorizontal className="w-5 h-5" />
        </button>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-between max-w-2xl w-full mx-auto px-5 sm:px-8 py-4 overflow-y-auto">
        {/* Artwork OR Synced Lyrics Panel */}
        <div className="w-full flex-1 flex flex-col items-center justify-center min-h-[260px]">
          {!showLyrics ? (
            <div className="flex flex-col items-center w-full">
              {/* Standard rounded square album artwork card (NO spinning vinyl animation) */}
              <div className="relative w-64 h-64 sm:w-80 sm:h-80 rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.65)] overflow-hidden border border-white/15 bg-black/30">
                <Artwork
                  src={currentSong.artworkUrl}
                  alt={currentSong.title}
                  className="w-full h-full"
                  rounded="2xl"
                />
                {/* Clickable Audio Quality Badge */}
                <button
                  type="button"
                  onClick={() => setQualityPickerOpen(true)}
                  className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-md border border-white/20 text-[11px] font-bold tracking-wide text-[#8EBBFF] hover:bg-black/85 transition-colors"
                  aria-label="Select audio quality"
                >
                  {currentSong.isLossless ? 'LOSSLESS' : qualityObj?.bitrateLabel || '320 kbps'}
                </button>
              </div>

              {/* Live single-line lyric preview below cover art */}
              <button
                type="button"
                onClick={() => setShowLyrics(true)}
                className="mt-4 min-h-[32px] px-3 text-center text-xs sm:text-sm text-white/75 hover:text-white transition-colors line-clamp-1"
              >
                {currentLyricPreview
                  ? `♪ ${currentLyricPreview}`
                  : lyrics.status === 'loading'
                    ? 'Loading lyrics...'
                    : 'Tap Lyrics to view words'}
              </button>
            </div>
          ) : (
            <div className="w-full max-w-lg h-72 sm:h-80 rounded-2xl bg-black/35 border border-white/10 p-4 overflow-y-auto space-y-2 text-center">
              {lyrics.status === 'loading' ? (
                <div className="h-full flex items-center justify-center text-white/70 gap-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span className="text-sm">Fetching synced lyrics...</span>
                </div>
              ) : lyrics.syncedLines.length > 0 ? (
                lyrics.syncedLines.map((line, idx) => {
                  const isActive = idx === activeLyricIndex;
                  return (
                    <button
                      key={`${line.timeMs}_${idx}`}
                      ref={isActive ? activeLyricRef : undefined}
                      type="button"
                      onClick={() => seekToMs(line.timeMs)}
                      className={`block w-full py-1.5 px-2 rounded-lg text-center transition-all ${
                        isActive
                          ? 'text-lg sm:text-xl font-bold text-[#8EBBFF] bg-white/10 scale-[1.02]'
                          : 'text-sm sm:text-base text-white/55 hover:text-white/90'
                      }`}
                    >
                      {line.text}
                    </button>
                  );
                })
              ) : lyrics.plainLyrics ? (
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-white/85">
                  {lyrics.plainLyrics}
                </pre>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-white/60 text-sm">
                  <Mic2 className="w-8 h-8 mb-2 opacity-60" />
                  {lyrics.instrumental ? 'Instrumental Track' : 'Lyrics unavailable for this track'}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Track Title + Favorite + Lyrics Toggle */}
        <div className="w-full space-y-4 pt-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-xl sm:text-2xl font-extrabold truncate text-white">
                {currentSong.title}
              </h2>
              <p className="text-sm text-white/70 truncate mt-0.5">{currentSong.artist}</p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowLyrics((v) => !v)}
                aria-label={showLyrics ? 'Show album art' : 'Show lyrics'}
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors ${
                  showLyrics ? 'bg-[#8EBBFF] text-[#181818]' : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Mic2 className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => void toggleFavorite(currentSong)}
                aria-label={fav ? 'Unlike track' : 'Like track'}
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors ${
                  fav ? 'text-[#FF6B8B] bg-white/10' : 'text-white/80 bg-white/10 hover:bg-white/20'
                }`}
              >
                <Heart className={`w-5 h-5 ${fav ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>

          {/* Seek Bar */}
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={seekMax}
              value={seekVal}
              onChange={(e) => seekToMs(Number(e.target.value))}
              aria-label="Seek position"
              style={{ '--slider-pct': `${seekPct}%` } as React.CSSProperties}
              className="beatzz-progress-slider w-full"
            />
            <div className="flex justify-between text-xs tabular-nums text-white/65">
              <span>{formatDuration(positionMs)}</span>
              <span>{durationMs > 0 ? formatDuration(durationMs) : '--:--'}</span>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center justify-between max-w-md mx-auto">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors ${
                shuffle ? 'text-[#8EBBFF]' : 'text-white/70 hover:text-white'
              }`}
            >
              <Shuffle className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => void playPrevious()}
              aria-label="Previous track"
              className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full text-white hover:bg-white/10"
            >
              <SkipBack className="w-6 h-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => void togglePlayPause()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-16 h-16 flex items-center justify-center rounded-full bg-[#8EBBFF] text-[#181818] shadow-xl hover:scale-105 transition-transform"
            >
              {isBuffering ? (
                <Loader2 className="w-7 h-7 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-7 h-7 fill-current" />
              ) : (
                <Play className="w-7 h-7 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void playNext()}
              aria-label="Next track"
              className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full text-white hover:bg-white/10"
            >
              <SkipForward className="w-6 h-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors ${
                repeatMode !== 'off' ? 'text-[#8EBBFF]' : 'text-white/70 hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-5 h-5" />
              ) : (
                <Repeat className="w-5 h-5" />
              )}
            </button>
          </div>

          {/* Bottom Quick Actions & Volume */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setEqOpen(true)}
                aria-label="Equalizer and Audio FX"
                className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-white/80 hover:bg-white/10"
              >
                <Sliders className="w-4 h-4" />
                <span className="hidden sm:inline">EQ</span>
              </button>

              <button
                type="button"
                onClick={() => setSleepTimerOpen(true)}
                aria-label="Sleep Timer"
                className={`min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium hover:bg-white/10 ${
                  sleepTimer.active ? 'text-[#3DD68C]' : 'text-white/80'
                }`}
              >
                <Clock className="w-4 h-4" />
                {sleepBadgeText && <span>{sleepBadgeText}</span>}
              </button>

              {!currentSong.isLocal &&
                currentSong.source !== 'ONLINE_YTMUSIC' &&
                currentSong.source !== 'ONLINE_MUSICBRAINZ' && (
                  <button
                    type="button"
                    onClick={() => void toggleOfflineSave(currentSong)}
                    aria-label={offline ? 'Remove offline save' : 'Save offline'}
                    className={`min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium hover:bg-white/10 ${
                      offline ? 'text-[#3DD68C]' : 'text-white/80'
                    }`}
                  >
                    {offline ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                  </button>
                )}
            </div>

            {/* Volume slider on desktop/tablet */}
            <div className="hidden sm:flex items-center gap-2 w-32">
              <button
                type="button"
                onClick={() => setVolume(volume > 0 ? 0 : 0.85)}
                aria-label="Toggle mute"
                className="text-white/80 hover:text-white"
              >
                {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                aria-label="Volume"
                style={{ '--slider-pct': `${volPct}%` } as React.CSSProperties}
                className="beatzz-progress-slider w-full"
              />
            </div>

            <button
              type="button"
              onClick={() => setQueueOpen(!queueOpen)}
              aria-label={queueOpen ? 'Close Queue' : 'Open Queue'}
              className={`min-w-[44px] min-h-[44px] px-3 flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors ${
                queueOpen
                  ? 'bg-[#8EBBFF] text-[#181818]'
                  : 'text-white/90 bg-white/10 hover:bg-white/20'
              }`}
            >
              <ListMusic className="w-4 h-4" />
              <span>Queue</span>
            </button>

            {pipSupported && (
              <button
                type="button"
                onClick={() => void togglePip()}
                aria-label="Pop out floating mini player"
                title="Floating Mini Player"
                className={`min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center rounded-xl transition-colors ${
                  pipWindow
                    ? 'bg-[#8EBBFF] text-[#181818]'
                    : 'text-white/85 bg-white/10 hover:bg-white/20'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </main>
      </div>
    </div>
  );
}
