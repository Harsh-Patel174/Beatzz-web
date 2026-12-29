export type AudioSource =
  | 'LOCAL'
  | 'ONLINE_JIOSAAVN'
  | 'ONLINE_AUDIUS'
  | 'ONLINE_HEARTHIS'
  | 'ONLINE_CCMIXTER'
  | 'ONLINE_RADIO'
  | 'ONLINE_OPENVERSE'
  | 'ONLINE_SUPABASE'
  | 'ONLINE_YTMUSIC'
  | 'ONLINE_MUSICBRAINZ';

export type PreferredQuality = 'MAX' | 'HIGH_320' | 'MEDIUM_160' | 'LOW_96';

export interface AudioQualityOption {
  id: PreferredQuality;
  label: string;
  bitrateLabel: string;
  description: string;
}

export const AUDIO_QUALITY_OPTIONS: AudioQualityOption[] = [
  {
    id: 'MAX',
    label: 'Lossless / Max',
    bitrateLabel: 'MAX',
    description: 'Highest available stream (FLAC / 320 kbps)',
  },
  {
    id: 'HIGH_320',
    label: 'High (320 kbps)',
    bitrateLabel: '320 kbps',
    description: 'Rich high-definition audio',
  },
  {
    id: 'MEDIUM_160',
    label: 'Balanced (160 kbps)',
    bitrateLabel: '160 kbps',
    description: 'Good quality with moderate data usage',
  },
  {
    id: 'LOW_96',
    label: 'Data Saver (96 kbps)',
    bitrateLabel: '96 kbps',
    description: 'Fast loading and minimal bandwidth',
  },
];

export interface Song {
  id: string;
  title: string;
  artist: string;
  album?: string;
  albumId?: string;
  artistId?: string;
  durationMs: number;
  artworkUrl?: string;
  streamUrl?: string;
  streamUrlsByQuality?: Partial<Record<PreferredQuality, string>>;
  source: AudioSource;
  externalId?: string;
  language?: string;
  year?: string;
  license?: string;
  isLossless?: boolean;
  isLocal?: boolean;
  isOfflineSaved?: boolean;
  storageKey?: string;
  storageBucket?: string;
  isStorageOnly?: boolean;
  needsResolution?: boolean;
  mimeType?: string;
  genre?: string;
}

export interface ArtistSummary {
  id: string;
  name: string;
  imageUrl?: string;
  role?: string;
  region?: 'India & South Asia' | 'International';
  source: AudioSource;
  followerCount?: number;
}

export interface AlbumSummary {
  id: string;
  title: string;
  artist: string;
  artworkUrl?: string;
  year?: string;
  language?: string;
  songCount?: number;
  source: AudioSource;
}

export interface FeaturedPlaylistSummary {
  id: string;
  title: string;
  subtitle?: string;
  artworkUrl?: string;
  songCount?: number;
  source: AudioSource;
}

export interface PlaylistModel {
  id: string;
  name: string;
  description?: string;
  artworkUrl?: string;
  songs: Song[];
  createdAt: number;
  updatedAt: number;
  importedFrom?: string;
}

export interface LyricsLine {
  timeMs: number;
  text: string;
}

export interface LyricsState {
  status: 'idle' | 'loading' | 'loaded' | 'empty' | 'error';
  trackKey: string;
  syncedLines: LyricsLine[];
  plainLyrics?: string;
  instrumental?: boolean;
  source?: string;
  error?: string;
}

export interface RecentSearchItem {
  id: string;
  query: string;
  artworkUrl?: string;
  subtitle?: string;
  timestamp: number;
}

export interface ListeningHistoryEntry {
  song: Song;
  playedAt: number;
  playCount: number;
}

export interface EqualizerBand {
  frequency: number;
  label: string;
  gainDb: number;
}

export interface EqualizerSettings {
  enabled: boolean;
  preset: string;
  bands: EqualizerBand[];
  bassBoost: number; // 0 to 12 dB
  loudnessCompressor: boolean;
}

export interface SleepTimerState {
  active: boolean;
  mode: 'duration' | 'end_of_track';
  endTimeMs: number | null;
  remainingMs: number;
}

export interface UserInterests {
  genres: string[];
  moods: string[];
  languages: string[];
}

export interface AuthUserProfile {
  id: string;
  email?: string;
  fullName?: string;
  avatarUrl?: string;
}

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export type SearchSourceFilter =
  | 'ALL'
  | 'JIOSAAVN'
  | 'AUDIUS'
  | 'HEARTHIS'
  | 'CCMIXTER'
  | 'RADIO'
  | 'OPENVERSE'
  | 'YTMUSIC'
  | 'MUSICBRAINZ';

export type ThemeMode = 'dark' | 'light';

export type RepeatMode = 'off' | 'all' | 'one';

export type NavTab = 'home' | 'search' | 'library' | 'profile';

export type DetailView =
  | { type: 'playlist'; id: string; isUserPlaylist?: boolean; summary?: FeaturedPlaylistSummary }
  | { type: 'album'; id: string; summary?: AlbumSummary }
  | { type: 'artist'; id: string; summary?: ArtistSummary }
  | { type: 'all_artists' }
  | { type: 'blomp_library' }
  | {
      type: 'collection';
      title: string;
      query: string;
      subtitle?: string;
      imageUrl?: string;
      gradient?: string;
    };

export interface BeatzzExportFile {
  format: 'beatzz-playlist-v1';
  exportedAt: string;
  playlist: {
    name: string;
    description?: string;
    songs: Song[];
  };
}
