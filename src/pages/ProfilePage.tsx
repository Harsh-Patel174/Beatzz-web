import { useMemo } from 'react';
import {
  Clock,
  Disc3,
  Moon,
  PictureInPicture2,
  RotateCcw,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { AUDIO_QUALITY_OPTIONS } from '../types/music.ts';
import { clearDiscoveryCacheAndCooldown } from '../repositories/discoveryRepository.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';

const GENRE_OPTIONS = [
  'Indie Pop',
  'Bollywood',
  'Lo-Fi',
  'Electronic',
  'Hip-Hop',
  'Rock',
  'Acoustic',
  'Classical',
  'Jazz',
  'R&B',
  'Ambient',
  'Punjabi',
];

const MOOD_OPTIONS = ['Chill', 'Focus', 'Workout', 'Romantic', 'Party', 'Late Night'];
const LANGUAGE_OPTIONS = ['Hindi', 'English', 'Punjabi', 'Tamil', 'Telugu', 'Instrumental'];

export function ProfilePage() {
  const {
    theme,
    toggleTheme,
    preferredQuality,
    setPreferredQuality,
    interests,
    updateInterests,
    history,
    favorites,
    playlists,
    resetRecommendationSignals,
    clearRecentSearches,
    setEqOpen,
    setSleepTimerOpen,
    pipSupported,
    autoPipEnabled,
    setAutoPipEnabled,
    showToast,
  } = useBeatzz();

  const stats = useMemo(() => {
    const totalPlays = history.reduce((sum, entry) => sum + entry.playCount, 0);
    const artistCounts = new Map<string, number>();
    for (const entry of history) {
      const a = entry.song.artist.split(',')[0].trim();
      if (a) artistCounts.set(a, (artistCounts.get(a) ?? 0) + entry.playCount);
    }
    const topArtist = [...artistCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '—';
    return {
      totalPlays,
      uniqueTracks: history.length,
      uniqueArtists: artistCounts.size,
      topArtist,
    };
  }, [history]);

  const toggleInterestItem = (key: 'genres' | 'moods' | 'languages', val: string) => {
    const current = interests[key];
    const exists = current.includes(val);
    const nextList = exists ? current.filter((x) => x !== val) : [...current, val];
    updateInterests({ ...interests, [key]: nextList });
  };

  return (
    <div className="space-y-8 pb-8 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Profile & Settings
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Customize theme, streaming quality, audio FX, and recommendation signals
        </p>
      </div>

      {/* Listening Stats */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3" aria-label="Listening statistics">
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)]">
          <p className="text-xs text-[var(--text-muted)]">Total Plays</p>
          <p className="font-display text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
            {stats.totalPlays}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)]">
          <p className="text-xs text-[var(--text-muted)]">Liked Songs</p>
          <p className="font-display text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
            {favorites.length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)]">
          <p className="text-xs text-[var(--text-muted)]">Playlists</p>
          <p className="font-display text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
            {playlists.length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)]">
          <p className="text-xs text-[var(--text-muted)]">Top Artist</p>
          <p className="font-display text-base font-bold text-[var(--accent)] mt-1.5 truncate">
            {stats.topArtist}
          </p>
        </div>
      </section>

      {/* Appearance & Audio FX */}
      <section className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] divide-y divide-[var(--stroke)]">
        <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {theme === 'dark' ? (
              <Moon className="w-5 h-5 text-[var(--accent)]" />
            ) : (
              <Sun className="w-5 h-5 text-[var(--amber)]" />
            )}
            <div>
              <h2 className="font-semibold text-sm text-[var(--text-primary)]">Appearance</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Switch between Dark Mode and Light Mode
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={theme === 'dark'}
            onClick={toggleTheme}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-high)]"
          >
            {theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
          </button>
        </div>

        <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Sliders className="w-5 h-5 text-[var(--accent)]" />
            <div>
              <h2 className="font-semibold text-sm text-[var(--text-primary)]">Equalizer & Audio FX</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                5-band EQ, Bass Boost, and Loudness Compressor
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setEqOpen(true)}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--accent-container)] text-[var(--accent)] text-sm font-semibold"
            >
              Open Equalizer
            </button>
            <button
              type="button"
              onClick={() => setSleepTimerOpen(true)}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5"
            >
              <Clock className="w-4 h-4" /> Sleep Timer
            </button>
          </div>
        </div>

        {pipSupported && (
          <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <PictureInPicture2 className="w-5 h-5 text-[var(--accent)]" />
              <div>
                <h2 className="font-semibold text-sm text-[var(--text-primary)]">
                  Auto Floating Mini Player
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Automatically pop out controls when switching tabs while music plays (Chrome/Edge)
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoPipEnabled}
              onClick={() => setAutoPipEnabled(!autoPipEnabled)}
              className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold transition-colors ${
                autoPipEnabled
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-secondary)]'
              }`}
            >
              {autoPipEnabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>
        )}
      </section>

      {/* Streaming Quality */}
      <section className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Disc3 className="w-5 h-5 text-[var(--accent)]" />
          <h2 className="font-display font-bold text-base text-[var(--text-primary)]">
            Streaming Quality Preference
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {AUDIO_QUALITY_OPTIONS.map((opt) => {
            const active = preferredQuality === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => void setPreferredQuality(opt.id)}
                className={`min-h-[60px] p-3.5 rounded-xl border text-left transition-colors ${
                  active
                    ? 'bg-[var(--accent-container)]/60 border-[var(--accent)]'
                    : 'bg-[var(--surface-elevated)] border-[var(--stroke)] hover:bg-[var(--surface-high)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-[var(--text-primary)]">{opt.label}</span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--surface)] text-[var(--accent)]">
                    {opt.bitrateLabel}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1">{opt.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Interest Tuning */}
      <section className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-4 sm:p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-[var(--accent)]" />
          <div>
            <h2 className="font-display font-bold text-base text-[var(--text-primary)]">
              Interest Tuning
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Blended with your listening history and favorites for &ldquo;For You&rdquo; &amp; &ldquo;Your Vibe&rdquo;
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Genres
            </p>
            <div className="flex flex-wrap gap-2">
              {GENRE_OPTIONS.map((g) => {
                const selected = interests.genres.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => toggleInterestItem('genres', g)}
                    className={`min-h-[40px] px-3.5 rounded-full text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Moods
            </p>
            <div className="flex flex-wrap gap-2">
              {MOOD_OPTIONS.map((m) => {
                const selected = interests.moods.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleInterestItem('moods', m)}
                    className={`min-h-[40px] px-3.5 rounded-full text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Languages
            </p>
            <div className="flex flex-wrap gap-2">
              {LANGUAGE_OPTIONS.map((l) => {
                const selected = interests.languages.includes(l);
                return (
                  <button
                    key={l}
                    type="button"
                    onClick={() => toggleInterestItem('languages', l)}
                    className={`min-h-[40px] px-3.5 rounded-full text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {l}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Data & Cache Controls */}
      <section className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-4 sm:p-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void resetRecommendationSignals()}
          className="min-h-[44px] px-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-high)] flex items-center gap-2"
        >
          <RotateCcw className="w-4 h-4 text-[var(--amber)]" />
          Reset Recommendation Signals
        </button>

        <button
          type="button"
          onClick={() => {
            void clearRecentSearches();
            void clearDiscoveryCacheAndCooldown();
            showToast('Search history and discovery cache cleared', 'success');
          }}
          className="min-h-[44px] px-4 rounded-xl bg-[var(--rose)]/15 text-[var(--rose)] text-sm font-semibold hover:bg-[var(--rose)]/25 flex items-center gap-2"
        >
          <Trash2 className="w-4 h-4" />
          Clear Search History & Cache
        </button>
      </section>
    </div>
  );
}
