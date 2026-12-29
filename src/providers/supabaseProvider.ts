import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type {
  AlbumSummary,
  ArtistSummary,
  AuthUserProfile,
  PreferredQuality,
  Song,
} from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';
import { isBeatzzPlaylistLink } from '../utils/beatzzShareLink.ts';

export interface BlompArtistRow {
  id: string;
  name?: string | null;
  bio?: string | null;
  image_url?: string | null;
  created_at?: string | null;
}

export interface BlompAlbumRow {
  id: string;
  title?: string | null;
  artist_id?: string | null;
  cover_url?: string | null;
  release_date?: string | null;
  created_at?: string | null;
  artists?: BlompArtistRow | BlompArtistRow[] | null;
}

export interface BlompSongRow {
  id: string;
  title?: string | null;
  artist_id?: string | null;
  album_id?: string | null;
  storage_key?: string | null;
  duration_seconds?: number | null;
  cover_url?: string | null;
  genre?: string | null;
  release_date?: string | null;
  created_at?: string | null;
  artists?: BlompArtistRow | BlompArtistRow[] | null;
  albums?: BlompAlbumRow | BlompAlbumRow[] | null;
}

export interface BlompLibraryResult {
  songs: Song[];
  error?: string;
  configured: boolean;
}

export const BLOMP_SONG_SELECT_COLUMNS =
  'id,title,artist_id,album_id,storage_key,duration_seconds,cover_url,genre,release_date,created_at,' +
  'artists(id,name,bio,image_url,created_at),' +
  'albums(id,title,artist_id,cover_url,release_date,created_at,artists(id,name,image_url))';

const AUDIO_EXT_RE = /\.(mp3|m4a|flac|wav|ogg|aac|opus|webm)$/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp)$/i;

function unwrapRelation<T>(val: T | T[] | null | undefined): T | undefined {
  if (!val) return undefined;
  return Array.isArray(val) ? val[0] : val;
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '');
}

export function inferAudioMimeFromKey(storageKey?: string | null): string | undefined {
  if (!storageKey) return undefined;
  const lower = storageKey.toLowerCase();
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.opus')) return 'audio/opus';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.webm')) return 'audio/webm';
  return undefined;
}

function parseFilenameMetadata(filename: string): { title: string; artist: string } {
  const base = stripExtension(filename.split('/').pop() || filename).replace(/_/g, ' ');
  const parts = base.split(' - ');
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim() || 'Beatzz Library',
      title: parts.slice(1).join(' - ').trim() || base,
    };
  }
  return { title: base.trim() || 'Untitled Song', artist: 'Beatzz Library' };
}

export function stripSupaPrefix(idOrUuid: string): string {
  return idOrUuid.startsWith('supa_') ? idOrUuid.slice(5) : idOrUuid;
}

/**
 * Normalizes storage/media URLs:
 * - Encodes raw spaces (%20)
 * - Prepends /storage/v1 for /object/... or /render/image/... paths
 * - Upgrades http:// to https:// for the Supabase host
 */
export function normalizeSupabaseUrl(
  rawUrl?: string | null,
  supabaseBaseUrl?: string
): string | undefined {
  if (!rawUrl) return undefined;
  let cleaned = rawUrl.trim().replace(/ /g, '%20');
  if (!cleaned) return undefined;

  const base = supabaseBaseUrl?.trim().replace(/\/+$/, '') || '';
  let baseHost = '';
  if (base) {
    try {
      baseHost = new URL(base).hostname.toLowerCase();
    } catch {
      baseHost = '';
    }
  }

  // Relative storage path missing /storage/v1 and/or origin
  if (cleaned.startsWith('/object/') || cleaned.startsWith('/render/image/')) {
    cleaned = base ? `${base}/storage/v1${cleaned}` : `/storage/v1${cleaned}`;
  } else if (cleaned.startsWith('/storage/v1/') && base) {
    cleaned = `${base}${cleaned}`;
  }

  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    try {
      const parsed = new URL(cleaned);
      const hostLower = parsed.hostname.toLowerCase();
      if (
        parsed.pathname.startsWith('/object/') ||
        parsed.pathname.startsWith('/render/image/')
      ) {
        parsed.pathname = `/storage/v1${parsed.pathname}`;
      }
      if (
        parsed.protocol === 'http:' &&
        ((baseHost && hostLower === baseHost) || hostLower.endsWith('.supabase.co'))
      ) {
        parsed.protocol = 'https:';
      }
      return parsed.toString();
    } catch {
      return cleaned;
    }
  }

  return cleaned;
}

export interface ParsedEdgeSongUrl {
  url?: string;
  expiresInSec?: number;
  errorDetail?: string;
}

/**
 * Parses alternate get-song-url response fields:
 * url, signedUrl, signed_url, audioUrl, audio_url, data.url, nullable success,
 * and error details from diagnostic / stage / message.
 */
export function parseEdgeSongUrlPayload(
  raw: unknown,
  supabaseBaseUrl?: string
): ParsedEdgeSongUrl {
  if (!raw) return {};

  let payload: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('/object/') ||
      trimmed.startsWith('/render/image/') ||
      trimmed.startsWith('/storage/v1/')
    ) {
      return { url: normalizeSupabaseUrl(trimmed, supabaseBaseUrl) };
    }
    try {
      payload = JSON.parse(trimmed);
    } catch {
      return { errorDetail: trimmed };
    }
  }

  if (typeof payload !== 'object' || payload === null) return {};
  const obj = payload as Record<string, unknown>;
  const nested =
    typeof obj.data === 'object' && obj.data !== null
      ? (obj.data as Record<string, unknown>)
      : undefined;

  const pickStr = (src: Record<string, unknown> | undefined, keys: string[]): string | undefined => {
    if (!src) return undefined;
    for (const k of keys) {
      const val = src[k];
      if (typeof val === 'string' && val.trim()) return val.trim();
    }
    return undefined;
  };

  const urlKeys = ['url', 'signedUrl', 'signed_url', 'audioUrl', 'audio_url', 'streamUrl'];
  const rawCandidate = pickStr(obj, urlKeys) || pickStr(nested, urlKeys);
  const normalizedUrl = normalizeSupabaseUrl(rawCandidate, supabaseBaseUrl);

  const rawExpires = obj.expiresIn ?? obj.expires_in ?? nested?.expiresIn ?? nested?.expires_in;
  const expiresInSec =
    typeof rawExpires === 'number' && Number.isFinite(rawExpires) ? rawExpires : undefined;

  const parts = [
    pickStr(obj, ['diagnostic']) || pickStr(nested, ['diagnostic']),
    pickStr(obj, ['stage']) || pickStr(nested, ['stage']),
    pickStr(obj, ['message', 'error']) || pickStr(nested, ['message', 'error']),
  ].filter(Boolean);
  const errorDetail = parts.length > 0 ? parts.join(' · ') : undefined;

  // Nullable `success`: only treat explicit `success === false` as failure if no URL
  if (obj.success === false && !normalizedUrl) {
    return { errorDetail: errorDetail || 'Playback URL rejected by catalog service' };
  }

  return {
    url: normalizedUrl,
    expiresInSec,
    errorDetail,
  };
}

export function mapBlompSongRow(
  row: BlompSongRow,
  supabaseBaseUrl?: string
): {
  song: Song;
  artist?: ArtistSummary;
  album?: AlbumSummary;
  storageKey?: string;
} {
  const artistObj = unwrapRelation(row.artists);
  const albumObj = unwrapRelation(row.albums);
  const albumArtistObj = unwrapRelation(albumObj?.artists);

  const artistName =
    artistObj?.name?.trim() || albumArtistObj?.name?.trim() || 'Beatzz Library';
  const albumTitle = albumObj?.title?.trim() || '';
  const rawArt = row.cover_url?.trim() || albumObj?.cover_url?.trim() || '';
  const artworkUrl = normalizeSupabaseUrl(rawArt, supabaseBaseUrl) || '';
  const durationSeconds = typeof row.duration_seconds === 'number' ? row.duration_seconds : 0;
  const durationMs = durationSeconds > 0 ? Math.round(durationSeconds * 1000) : 0;
  const storageKey = row.storage_key?.trim() || undefined;
  const mimeType = inferAudioMimeFromKey(storageKey);
  const isLossless = Boolean(
    storageKey && (storageKey.toLowerCase().endsWith('.flac') || storageKey.toLowerCase().endsWith('.wav'))
  );

  const song: Song = {
    id: `supa_${row.id}`,
    externalId: String(row.id),
    title: row.title?.trim() || 'Untitled Song',
    artist: artistName,
    album: albumTitle,
    artistId: artistObj?.id || row.artist_id || undefined,
    albumId: albumObj?.id || row.album_id || undefined,
    durationMs,
    artworkUrl,
    // Leave streamUrl empty initially — always resolve a temporary signed URL right before playback
    streamUrl: undefined,
    source: 'ONLINE_SUPABASE',
    language: undefined,
    year: row.release_date ? String(row.release_date).slice(0, 4) : undefined,
    genre: row.genre?.trim() || undefined,
    isLossless,
    mimeType,
    isStorageOnly: false,
    needsResolution: true,
  };

  const artist: ArtistSummary | undefined =
    artistObj?.id && artistObj.name
      ? {
          id: `supa_artist_${artistObj.id}`,
          name: artistObj.name.trim(),
          imageUrl: normalizeSupabaseUrl(artistObj.image_url, supabaseBaseUrl),
          source: 'ONLINE_SUPABASE',
        }
      : undefined;

  const album: AlbumSummary | undefined =
    albumObj?.id && albumObj.title
      ? {
          id: `supa_album_${albumObj.id}`,
          title: albumObj.title.trim(),
          artist: albumArtistObj?.name?.trim() || artistName,
          artworkUrl: normalizeSupabaseUrl(albumObj.cover_url, supabaseBaseUrl),
          year: albumObj.release_date ? String(albumObj.release_date).slice(0, 4) : undefined,
          source: 'ONLINE_SUPABASE',
        }
      : undefined;

  return { song, artist, album, storageKey };
}

function extractErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const obj = err as {
    status?: number;
    code?: string;
    message?: string;
    context?: { status?: number };
  };
  if (typeof obj.context?.status === 'number') return obj.context.status;
  if (typeof obj.status === 'number') return obj.status;
  if (obj.code === 'PGRST301') return 401;
  const match = obj.message?.match(/\b(400|401|403)\b/);
  return match ? Number(match[1]) : undefined;
}

function isRetryableAuthError(err: unknown): boolean {
  const status = extractErrorStatus(err);
  if (status === 400 || status === 401 || status === 403) return true;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message || '').toLowerCase();
    return (
      msg.includes('jwt') ||
      msg.includes('unauthorized') ||
      msg.includes('forbidden') ||
      msg.includes('invalid token') ||
      msg.includes('session')
    );
  }
  return false;
}

export function mapSupabaseAuthUser(user: User | null | undefined): AuthUserProfile | null {
  if (!user || user.is_anonymous || !user.email?.trim()) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const fullName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    undefined;
  const avatarUrl =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    undefined;
  return {
    id: user.id,
    email: user.email || undefined,
    fullName,
    avatarUrl,
  };
}

export class SupabaseCatalogProvider implements MusicProvider {
  readonly id = 'ONLINE_SUPABASE' as const;
  readonly displayName = 'Beatzz Library';

  private client: SupabaseClient | null = null;
  private supabaseUrl = '';
  private initPromise: Promise<boolean> | null = null;
  private catalogSongs: Song[] = [];
  private storageSongs: Song[] = [];
  private catalogArtists: ArtistSummary[] = [];
  private catalogAlbums: AlbumSummary[] = [];
  private storageKeyById = new Map<string, string>();
  private resolvedUrlCache = new Map<string, { url: string; expiresAt: number }>();
  private catalogLoaded = false;
  private configured = false;
  private lastError: string | undefined = undefined;
  private authListeners = new Set<(user: AuthUserProfile | null) => void>();
  private authSubscribed = false;
  private readonly customCredsResolver?: () => Promise<{ url: string; key: string } | null>;

  constructor(customCredsResolver?: () => Promise<{ url: string; key: string } | null>) {
    this.customCredsResolver = customCredsResolver;
  }

  private async resolveCredentials(): Promise<{ url: string; key: string } | null> {
    if (this.customCredsResolver) {
      return this.customCredsResolver();
    }
    const viteEnv =
      typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env
        ? (import.meta as { env: Record<string, string> }).env
        : {};
    const directUrl = (viteEnv.VITE_SUPABASE_URL || '').trim();
    const directKey = (viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
    if (directUrl && directKey) {
      return { url: directUrl, key: directKey };
    }

    try {
      const cfgRes = await fetch('/api/config', { signal: AbortSignal.timeout(4000) });
      if (!cfgRes.ok) return null;
      const cfg = (await cfgRes.json()) as {
        supabaseUrl?: string;
        supabasePublishableKey?: string;
      };
      const url = (cfg.supabaseUrl || '').trim();
      const key = (cfg.supabasePublishableKey || '').trim();
      if (url && key) return { url, key };
    } catch {
      // Missing or unreachable config endpoint
    }
    return null;
  }

  async init(): Promise<boolean> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<boolean> {
    try {
      const creds = await this.resolveCredentials();
      if (!creds) {
        this.configured = false;
        this.lastError =
          'Beatzz Library is not configured yet. Add your catalog environment variables and retry.';
        return false;
      }

      this.configured = true;
      this.supabaseUrl = creds.url.trim().replace(/\/+$/, '');
      this.lastError = undefined;
      if (!this.client) {
        const shouldDetectUrl =
          typeof window !== 'undefined' && !isBeatzzPlaylistLink(window.location.href);
        this.client = createClient(this.supabaseUrl, creds.key, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: shouldDetectUrl,
          },
        });
      }

      if (!this.authSubscribed && this.client) {
        this.authSubscribed = true;
        this.client.auth.onAuthStateChange((_event, session) => {
          const mapped = mapSupabaseAuthUser(session?.user);
          for (const listener of this.authListeners) {
            listener(mapped);
          }
        });
      }

      const authed = await this.ensureAnonymousSession(false);
      if (!authed) {
        this.lastError = 'Unable to establish an anonymous library session.';
        return false;
      }

      const { data: curSession } = await this.client.auth.getSession();
      const mapped = mapSupabaseAuthUser(curSession.session?.user);
      for (const listener of this.authListeners) {
        listener(mapped);
      }

      await this.loadCatalog();
      return true;
    } catch {
      this.lastError = 'Unable to connect to Beatzz Library right now.';
      return false;
    }
  }

  async ensureAnonymousSession(forceReauth = false): Promise<boolean> {
    if (!this.client) return false;
    try {
      const { data: sessionData } = await this.client.auth.getSession();
      if (!forceReauth && sessionData.session?.access_token) {
        return true;
      }

      if (forceReauth && sessionData.session) {
        const { data: refreshed, error: refreshErr } = await this.client.auth.refreshSession();
        if (!refreshErr && refreshed.session?.access_token) {
          return true;
        }
        // Never silently downgrade an authenticated Google user to anonymous
        if (!sessionData.session.user?.is_anonymous) {
          return false;
        }
      }

      const { data: anonData, error: anonErr } = await this.client.auth.signInAnonymously();
      return !anonErr && Boolean(anonData.session?.access_token);
    } catch {
      return false;
    }
  }

  async getClient(): Promise<SupabaseClient | null> {
    await this.init();
    return this.client;
  }

  async getAuthenticatedUser(): Promise<AuthUserProfile | null> {
    const client = await this.getClient();
    if (!client) return null;
    const { data } = await client.auth.getSession();
    return mapSupabaseAuthUser(data.session?.user);
  }

  onAuthChange(listener: (user: AuthUserProfile | null) => void): () => void {
    this.authListeners.add(listener);
    void this.getAuthenticatedUser().then((user) => {
      if (this.authListeners.has(listener)) {
        listener(user);
      }
    });
    return () => {
      this.authListeners.delete(listener);
    };
  }

  async signInWithGoogle(): Promise<{ error?: string }> {
    const client = await this.getClient();
    if (!client) {
      return { error: 'Cloud authentication is not configured right now.' };
    }
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    if (error) {
      return { error: error.message || 'Unable to start Google Sign-In' };
    }
    return {};
  }

  async signOutUser(): Promise<void> {
    const client = await this.getClient();
    if (!client) return;
    await client.auth.signOut();
    // Re-establish anonymous session so Beatzz Library playback continues seamlessly
    await this.ensureAnonymousSession(false);
  }

  private async loadCatalog(): Promise<void> {
    if (!this.client || this.catalogLoaded) return;
    try {
      const querySongs = () =>
        this.client!
          .from('songs')
          .select(BLOMP_SONG_SELECT_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(200);

      let { data, error } = await querySongs();

      if (error && isRetryableAuthError(error)) {
        const reauthed = await this.ensureAnonymousSession(true);
        if (reauthed) {
          const retry = await querySongs();
          data = retry.data;
          error = retry.error;
        }
      }

      if (error) {
        this.lastError = 'Unable to load Beatzz Library catalog right now.';
        this.catalogLoaded = false;
        return;
      }

      const dbSongs: Song[] = [];
      const artistsById = new Map<string, ArtistSummary>();
      const albumsById = new Map<string, AlbumSummary>();
      const knownStorageKeys = new Set<string>();
      this.storageKeyById.clear();

      if (Array.isArray(data)) {
        for (const row of data as unknown as BlompSongRow[]) {
          if (!row?.id) continue;
          const mapped = mapBlompSongRow(row, this.supabaseUrl);
          dbSongs.push(mapped.song);

          if (mapped.storageKey) {
            knownStorageKeys.add(mapped.storageKey);
            this.storageKeyById.set(String(row.id), mapped.storageKey);
          }
          if (mapped.artist && !artistsById.has(mapped.artist.id)) {
            artistsById.set(mapped.artist.id, mapped.artist);
          }
          if (mapped.album && !albumsById.has(mapped.album.id)) {
            albumsById.set(mapped.album.id, mapped.album);
          }
        }
      }

      this.catalogSongs = dbSongs;
      this.catalogArtists = Array.from(artistsById.values());
      this.catalogAlbums = Array.from(albumsById.values());
      this.lastError = undefined;
      this.catalogLoaded = true;

      // Optional non-blocking scan for loose storage tracks when DB is sparse
      if (dbSongs.length === 0) {
        this.storageSongs = await this.scanStorageBuckets(knownStorageKeys);
      } else {
        this.storageSongs = [];
      }
    } catch {
      this.lastError = 'Unable to load Beatzz Library catalog right now.';
      this.catalogLoaded = false;
    }
  }

  private async scanStorageBuckets(knownStorageKeys: Set<string>): Promise<Song[]> {
    if (!this.client) return [];
    const discovered: Song[] = [];

    const scanFolder = async (bucket: string, folder: string, depth: number) => {
      if (!this.client) return;
      try {
        const { data: items } = await this.client.storage.from(bucket).list(folder, {
          limit: 150,
          sortBy: { column: 'name', order: 'asc' },
        });
        if (!Array.isArray(items)) return;

        const imageMap = new Map<string, string>();
        for (const item of items) {
          if (item.name && IMAGE_EXT_RE.test(item.name)) {
            const key = folder ? `${folder}/${item.name}` : item.name;
            const { data: pub } = this.client.storage.from(bucket).getPublicUrl(key);
            if (pub?.publicUrl) {
              imageMap.set(stripExtension(item.name).toLowerCase(), pub.publicUrl);
            }
          }
        }
        const folderCover =
          imageMap.get('cover') || imageMap.get('folder') || imageMap.get('artwork');

        for (const item of items) {
          if (!item.name || item.name === '.emptyFolderPlaceholder') continue;
          const fullKey = folder ? `${folder}/${item.name}` : item.name;

          if (!item.id && depth < 1) {
            await scanFolder(bucket, fullKey, depth + 1);
            continue;
          }

          if (!AUDIO_EXT_RE.test(item.name)) continue;
          if (knownStorageKeys.has(fullKey) || knownStorageKeys.has(item.name)) {
            continue;
          }

          const { title, artist } = parseFilenameMetadata(item.name);
          const baseLower = stripExtension(item.name).toLowerCase();
          const artworkUrl = imageMap.get(baseLower) || folderCover;

          discovered.push({
            id: `supa_st_${bucket}_${fullKey}`,
            externalId: fullKey,
            title,
            artist,
            durationMs: 0,
            artworkUrl,
            source: 'ONLINE_SUPABASE',
            isLossless: item.name.toLowerCase().endsWith('.flac'),
            mimeType: inferAudioMimeFromKey(fullKey),
            storageKey: fullKey,
            storageBucket: bucket,
            isStorageOnly: true,
            needsResolution: true,
          });
        }
      } catch {
        // Bucket may not exist or list may be restricted
      }
    };

    await Promise.all([
      scanFolder('music', 'music', 1),
      scanFolder('music', '', 1),
      scanFolder('song', '', 0),
    ]);

    return discovered;
  }

  async refreshCatalog(): Promise<BlompLibraryResult> {
    this.catalogLoaded = false;
    this.initPromise = null;
    this.lastError = undefined;
    this.resolvedUrlCache.clear();
    await this.init();
    return {
      songs: this.getCombinedSongs(),
      error: this.lastError,
      configured: this.configured,
    };
  }

  private async isUrlReachable(url: string): Promise<boolean> {
    try {
      const headRes = await fetch(url, {
        method: 'HEAD',
        signal: AbortSignal.timeout(4500),
      });
      if (headRes.ok || headRes.status === 206) return true;
      if (headRes.status === 405) {
        const rangeRes = await fetch(url, {
          method: 'GET',
          headers: { Range: 'bytes=0-0' },
          signal: AbortSignal.timeout(4500),
        });
        return rangeRes.ok || rangeRes.status === 206;
      }
      return false;
    } catch {
      return false;
    }
  }

  private getCombinedSongs(): Song[] {
    return this.catalogSongs.length > 0 ? this.catalogSongs : this.storageSongs;
  }

  async getBlompLibrary(forceRefresh = false): Promise<BlompLibraryResult> {
    if (forceRefresh) {
      return this.refreshCatalog();
    }
    await this.init();
    if (this.configured && !this.catalogLoaded && !this.lastError) {
      await this.loadCatalog();
    }
    return {
      songs: this.getCombinedSongs(),
      error: this.lastError,
      configured: this.configured,
    };
  }

  async getAllCatalogSongs(): Promise<Song[]> {
    const res = await this.getBlompLibrary(false);
    return res.songs;
  }

  getCatalogArtists(): ArtistSummary[] {
    return this.catalogArtists;
  }

  getCatalogAlbums(): AlbumSummary[] {
    return this.catalogAlbums;
  }

  async searchSongs(query: string, page = 0, limit = 20): Promise<SearchPageResult> {
    const ok = await this.init();
    if (!ok) return { songs: [], hasMore: false };

    const all = this.getCombinedSongs();
    const q = query.trim().toLowerCase();
    const matched = q
      ? all.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.artist.toLowerCase().includes(q) ||
            (s.album?.toLowerCase().includes(q) ?? false) ||
            (s.genre?.toLowerCase().includes(q) ?? false)
        )
      : all;

    const start = page * limit;
    const slice = matched.slice(start, start + limit);
    return {
      songs: slice,
      hasMore: start + limit < matched.length,
    };
  }

  async resolveStreamUrl(
    song: Song,
    _quality?: PreferredQuality,
    forceRefresh = false
  ): Promise<string | undefined> {
    const ok = await this.init();
    if (!ok || !this.client) return undefined;

    const rawUuid = stripSupaPrefix(song.externalId || song.id);
    const inMemoryStorageKey = this.storageKeyById.get(rawUuid) || song.storageKey;

    if (forceRefresh) {
      this.resolvedUrlCache.delete(rawUuid);
    } else {
      const cached = this.resolvedUrlCache.get(rawUuid);
      if (cached && Date.now() < cached.expiresAt) {
        return cached.url;
      }
      this.resolvedUrlCache.delete(rawUuid);
    }

    // Database track: resolve fresh signed URL via "get-song-url" using session JWT (no duplicate Authorization header)
    if (!song.isStorageOnly && rawUuid) {
      const authed = await this.ensureAnonymousSession(false);
      if (authed) {
        try {
          let { data, error } = await this.client.functions.invoke('get-song-url', {
            body: { songId: rawUuid },
          });

          if (error && isRetryableAuthError(error)) {
            const refreshed = await this.ensureAnonymousSession(true);
            if (refreshed) {
              const retry = await this.client.functions.invoke('get-song-url', {
                body: { songId: rawUuid },
              });
              data = retry.data;
              error = retry.error;
            }
          }

          if (!error && data) {
            const parsed = parseEdgeSongUrlPayload(data, this.supabaseUrl);
            if (parsed.url && (parsed.url.startsWith('http://') || parsed.url.startsWith('https://'))) {
              if (!song.mimeType && inMemoryStorageKey) {
                song.mimeType = inferAudioMimeFromKey(inMemoryStorageKey);
              }
              const ttlMs = Math.max(30, (parsed.expiresInSec ?? 900) - 30) * 1000;
              this.resolvedUrlCache.set(rawUuid, {
                url: parsed.url,
                expiresAt: Date.now() + ttlMs,
              });
              return parsed.url;
            }
            if (parsed.errorDetail) {
              console.warn('Catalog playback lookup detail:', parsed.errorDetail);
            }
          }
        } catch {
          // Optional storage fallback handled below
        }
      }
    }

    // Optional fallback: Storage signed URL -> verified reachable publicUrl
    if (inMemoryStorageKey) {
      const bucketsToTry = Array.from(
        new Set([song.storageBucket || 'music', 'music', 'song'])
      );
      for (const bucket of bucketsToTry) {
        try {
          const { data, error } = await this.client.storage
            .from(bucket)
            .createSignedUrl(inMemoryStorageKey, 3600);
          const signed = normalizeSupabaseUrl(
            !error ? data?.signedUrl : undefined,
            this.supabaseUrl
          );
          if (signed) {
            this.resolvedUrlCache.set(rawUuid, {
              url: signed,
              expiresAt: Date.now() + 55 * 60 * 1000,
            });
            return signed;
          }
        } catch {
          // Continue to next bucket / publicUrl check
        }
      }

      const primaryBucket = song.storageBucket || 'music';
      const { data: pub } = this.client.storage.from(primaryBucket).getPublicUrl(inMemoryStorageKey);
      const normalizedPub = normalizeSupabaseUrl(pub?.publicUrl, this.supabaseUrl);
      if (normalizedPub && (await this.isUrlReachable(normalizedPub))) {
        this.resolvedUrlCache.set(rawUuid, {
          url: normalizedPub,
          expiresAt: Date.now() + 10 * 60 * 1000,
        });
        return normalizedPub;
      }
    }

    return undefined;
  }
}

export const supabaseCatalogProvider = new SupabaseCatalogProvider();
