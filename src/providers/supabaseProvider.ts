import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AlbumSummary, ArtistSummary, PreferredQuality, Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';

interface DbSongRow {
  id: string;
  title?: string;
  name?: string;
  artist?: string;
  artist_name?: string;
  album?: string;
  album_title?: string;
  duration_ms?: number;
  duration?: number;
  artwork_url?: string;
  cover_url?: string;
  storage_key?: string;
  storage_bucket?: string;
  language?: string;
  year?: string | number;
  genre?: string;
  is_lossless?: boolean;
  mime_type?: string;
}

interface DbArtistRow {
  id: string;
  name?: string;
  image_url?: string;
  avatar_url?: string;
}

interface DbAlbumRow {
  id: string;
  title?: string;
  name?: string;
  artist?: string;
  artwork_url?: string;
  cover_url?: string;
  year?: string | number;
}

const AUDIO_EXT_RE = /\.(mp3|m4a|flac|wav|ogg|aac|opus|webm)$/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp)$/i;

function stripExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '');
}

function parseFilenameMetadata(filename: string): { title: string; artist: string } {
  const base = stripExtension(filename.split('/').pop() || filename).replace(/_/g, ' ');
  const parts = base.split(' - ');
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim() || 'Unknown Artist',
      title: parts.slice(1).join(' - ').trim() || base,
    };
  }
  return { title: base.trim(), artist: 'Catalog Artist' };
}

export class SupabaseCatalogProvider implements MusicProvider {
  readonly id = 'ONLINE_SUPABASE' as const;
  readonly displayName = 'Catalog';

  private client: SupabaseClient | null = null;
  private supabaseUrl = '';
  private initPromise: Promise<boolean> | null = null;
  private accessToken: string | null = null;
  private catalogSongs: Song[] = [];
  private catalogArtists: ArtistSummary[] = [];
  private catalogAlbums: AlbumSummary[] = [];
  private catalogLoaded = false;

  async init(): Promise<boolean> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<boolean> {
    try {
      const cfgRes = await fetch('/api/config', { signal: AbortSignal.timeout(4000) });
      if (!cfgRes.ok) return false;
      const cfg = (await cfgRes.json()) as {
        supabaseUrl?: string;
        supabasePublishableKey?: string;
      };
      if (!cfg.supabaseUrl || !cfg.supabasePublishableKey) {
        return false;
      }

      this.supabaseUrl = cfg.supabaseUrl;
      this.client = createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      });

      const { data: sessionData } = await this.client.auth.getSession();
      if (sessionData.session?.access_token) {
        this.accessToken = sessionData.session.access_token;
      } else {
        const { data: anonData } = await this.client.auth.signInAnonymously();
        this.accessToken = anonData.session?.access_token ?? null;
      }

      this.client.auth.onAuthStateChange((_event, session) => {
        this.accessToken = session?.access_token ?? null;
      });

      await this.loadCatalog();
      return true;
    } catch {
      return false;
    }
  }

  private async ensureAccessToken(): Promise<string | null> {
    if (!this.client) return null;
    if (this.accessToken) return this.accessToken;
    const { data } = await this.client.auth.getSession();
    if (data.session?.access_token) {
      this.accessToken = data.session.access_token;
      return this.accessToken;
    }
    const { data: anon } = await this.client.auth.signInAnonymously();
    this.accessToken = anon.session?.access_token ?? null;
    return this.accessToken;
  }

  private async loadCatalog(): Promise<void> {
    if (!this.client || this.catalogLoaded) return;
    try {
      const [songsRes, artistsRes, albumsRes] = await Promise.all([
        this.client.from('songs').select('*').limit(300),
        this.client.from('artists').select('*').limit(100),
        this.client.from('albums').select('*').limit(100),
      ]);

      const dbSongs: Song[] = [];
      const knownStorageKeys = new Set<string>();

      if (Array.isArray(songsRes.data)) {
        for (const row of songsRes.data as DbSongRow[]) {
          const title = (row.title || row.name || '').trim();
          if (!title) continue;
          if (row.storage_key) {
            knownStorageKeys.add(row.storage_key);
          }
          const durationMs =
            typeof row.duration_ms === 'number'
              ? row.duration_ms
              : typeof row.duration === 'number'
                ? row.duration * 1000
                : 0;
          const isFlac =
            Boolean(row.is_lossless) ||
            (row.storage_key?.toLowerCase().endsWith('.flac') ?? false) ||
            (row.mime_type?.toLowerCase().includes('flac') ?? false);

          dbSongs.push({
            id: `cat_db_${row.id}`,
            externalId: String(row.id),
            title,
            artist: (row.artist || row.artist_name || 'Unknown Artist').trim(),
            album: row.album || row.album_title,
            durationMs,
            artworkUrl: row.artwork_url || row.cover_url,
            source: 'ONLINE_SUPABASE',
            language: row.language,
            year: row.year ? String(row.year) : undefined,
            genre: row.genre,
            isLossless: isFlac,
            storageKey: row.storage_key,
            storageBucket: row.storage_bucket || 'music',
            isStorageOnly: false,
            needsResolution: true,
          });
        }
      }

      if (Array.isArray(artistsRes.data)) {
        this.catalogArtists = (artistsRes.data as DbArtistRow[])
          .filter((a) => a.id && a.name)
          .map((a) => ({
            id: `cat_artist_${a.id}`,
            name: a.name!.trim(),
            imageUrl: a.image_url || a.avatar_url,
            source: 'ONLINE_SUPABASE' as const,
          }));
      }

      if (Array.isArray(albumsRes.data)) {
        this.catalogAlbums = (albumsRes.data as DbAlbumRow[])
          .filter((a) => a.id && (a.title || a.name))
          .map((a) => ({
            id: `cat_album_${a.id}`,
            title: (a.title || a.name || '').trim(),
            artist: a.artist || 'Various Artists',
            artworkUrl: a.artwork_url || a.cover_url,
            year: a.year ? String(a.year) : undefined,
            source: 'ONLINE_SUPABASE' as const,
          }));
      }

      // Scan storage buckets: "music" (folder "music" and root) & "song" (root and shallow subfolders)
      const storageSongs = await this.scanStorageBuckets(knownStorageKeys);
      this.catalogSongs = [...dbSongs, ...storageSongs];
      this.catalogLoaded = true;
    } catch {
      this.catalogLoaded = true;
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

        // Collect companion artwork files in this folder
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

          // Subfolder detection (item.id === null in Supabase Storage list for folders)
          if (!item.id && depth < 1) {
            await scanFolder(bucket, fullKey, depth + 1);
            continue;
          }

          if (!AUDIO_EXT_RE.test(item.name)) continue;
          if (knownStorageKeys.has(fullKey) || knownStorageKeys.has(item.name)) {
            continue; // DB metadata wins
          }

          const { title, artist } = parseFilenameMetadata(item.name);
          const baseLower = stripExtension(item.name).toLowerCase();
          const artworkUrl = imageMap.get(baseLower) || folderCover;

          discovered.push({
            id: `cat_st_${bucket}_${fullKey}`,
            externalId: fullKey,
            title,
            artist,
            durationMs: 0,
            artworkUrl,
            source: 'ONLINE_SUPABASE',
            isLossless: item.name.toLowerCase().endsWith('.flac'),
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

  async getAllCatalogSongs(): Promise<Song[]> {
    await this.init();
    return this.catalogSongs;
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

    const q = query.trim().toLowerCase();
    const matched = q
      ? this.catalogSongs.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.artist.toLowerCase().includes(q) ||
            (s.album?.toLowerCase().includes(q) ?? false) ||
            (s.genre?.toLowerCase().includes(q) ?? false)
        )
      : this.catalogSongs;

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
    if (!forceRefresh && song.streamUrl) return song.streamUrl;

    // Database track: resolve via Edge Function "get-song-url" authenticated with anonymous JWT
    if (!song.isStorageOnly && song.externalId) {
      try {
        const token = await this.ensureAccessToken();
        if (token && this.supabaseUrl) {
          const fnUrl = `${this.supabaseUrl.replace(/\/$/, '')}/functions/v1/get-song-url`;
          const res = await fetch(fnUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              songId: song.externalId,
              storageKey: song.storageKey,
              bucket: song.storageBucket || 'music',
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (res.ok) {
            const json = (await res.json()) as { url?: string; signedUrl?: string };
            const resolved = json.url || json.signedUrl;
            if (resolved) {
              song.streamUrl = resolved;
              return resolved;
            }
          }
        }
      } catch {
        // Fallback to direct storage signed URL below if storageKey exists
      }
    }

    // Storage track or fallback: createSignedUrl -> publicUrl fallback
    if (song.storageKey) {
      const bucket = song.storageBucket || 'music';
      try {
        const { data } = await this.client.storage
          .from(bucket)
          .createSignedUrl(song.storageKey, 3600);
        if (data?.signedUrl) {
          song.streamUrl = data.signedUrl;
          return data.signedUrl;
        }
      } catch {
        // Fall through to public URL
      }
      const { data: pub } = this.client.storage.from(bucket).getPublicUrl(song.storageKey);
      if (pub?.publicUrl) {
        song.streamUrl = pub.publicUrl;
        return pub.publicUrl;
      }
    }

    return undefined;
  }
}

export const supabaseCatalogProvider = new SupabaseCatalogProvider();
