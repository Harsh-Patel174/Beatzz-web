import type { AudioSource, PlaylistModel, Song } from '../types/music.ts';
import { supabaseCatalogProvider } from '../providers/supabaseProvider.ts';
import { persistence } from '../storage/db.ts';

export interface UserPlaylistRow {
  id: string;
  user_id: string;
  title: string;
  subtitle: string;
  artwork_url: string;
  created_at: string;
  updated_at: string;
}

export interface UserPlaylistSongRow {
  user_id: string;
  playlist_id: string;
  song_id: string;
  title: string;
  artist: string;
  album: string;
  duration_sec: number;
  artwork_url: string;
  source: string;
  added_at: string;
}

export interface UserFavoriteRow {
  user_id: string;
  song_id: string;
  title: string;
  artist: string;
  artist_id: string;
  album: string;
  duration_sec: number;
  year: number | null;
  language: string;
  artwork_url: string;
  source: string;
  added_at: string;
}

const VALID_WEB_SOURCES = new Set<string>([
  'LOCAL',
  'ONLINE_JIOSAAVN',
  'ONLINE_AUDIUS',
  'ONLINE_HEARTHIS',
  'ONLINE_CCMIXTER',
  'ONLINE_RADIO',
  'ONLINE_OPENVERSE',
  'ONLINE_SUPABASE',
  'ONLINE_YTMUSIC',
  'ONLINE_MUSICBRAINZ',
]);

const UPSERT_CHUNK_SIZE = 100;

export function formatFriendlySyncError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message || '')
        : String(err || '');
  // Strip any bearer tokens, JWTs, URLs, or header-like fragments
  const sanitized = raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, '[token]')
    .replace(/eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*/g, '[token]')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = sanitized.toLowerCase();

  if (!sanitized) return 'Unable to sync right now. Please try again.';
  if (lower.includes('jwt') || lower.includes('401') || lower.includes('unauthorized') || lower.includes('expired')) {
    return 'Session expired. Please sign in with Google again.';
  }
  if (
    lower.includes('403') ||
    lower.includes('42501') ||
    lower.includes('row-level security') ||
    lower.includes('rls') ||
    lower.includes('permission')
  ) {
    return 'Sync blocked by account permissions. Please sign out and sign in with Google again.';
  }
  if (lower.includes('23502') || lower.includes('null value in column')) {
    return `Sync data missing a required field (${sanitized.slice(0, 90)}).`;
  }
  if (lower.includes('21000') || lower.includes('cannot affect row a second time')) {
    return 'Sync encountered duplicate track entries. Please tap Sync now to retry.';
  }
  if (lower.includes('42p10') || lower.includes('on conflict') || lower.includes('pgrst')) {
    return `Sync schema mismatch: ${sanitized.slice(0, 90)}`;
  }
  if (lower.includes('fetch') || lower.includes('network') || lower.includes('timeout')) {
    return 'Network error while syncing. Check your connection and retry.';
  }
  return sanitized.length > 110 ? `${sanitized.slice(0, 107)}...` : sanitized;
}

function dedupeByKey<T>(items: T[], getKey: (item: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    map.set(getKey(item), item);
  }
  return Array.from(map.values());
}

async function upsertInChunks<T>(
  rows: T[],
  runChunk: (chunk: T[]) => PromiseLike<{ error: { code?: string; message?: string; details?: string } | null }>
): Promise<void> {
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + UPSERT_CHUNK_SIZE);
    const { error } = await runChunk(chunk);
    if (error) {
      const codePrefix = error.code ? `[${error.code}] ` : '';
      throw new Error(`${codePrefix}${error.message || 'Cloud sync write failed'}`);
    }
  }
}

function normalizeRemoteSource(rawSource?: string | null, songId?: string): AudioSource {
  if (songId?.startsWith('supa_') || rawSource === 'ONLINE_SUPABASE') {
    return 'ONLINE_SUPABASE';
  }
  if (rawSource === 'ONLINE_YT_MUSIC' || rawSource === 'ONLINE_YTMUSIC') {
    return 'ONLINE_YTMUSIC';
  }
  if (rawSource && VALID_WEB_SOURCES.has(rawSource)) {
    return rawSource as AudioSource;
  }
  return 'ONLINE_YTMUSIC';
}

function parseIsoMs(iso?: string | null, fallback = Date.now()): number {
  if (!iso) return fallback;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : fallback;
}

function parseNullableYear(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.match(/\d{4}/);
  if (!match) return null;
  const parsed = Number.parseInt(match[0], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function safeDurationSec(durationMs?: number): number {
  const num = Number(durationMs);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num / 1000);
}

export function songToPlaylistSongRow(
  userId: string,
  playlistId: string,
  song: Song,
  addedAtIso = new Date().toISOString()
): UserPlaylistSongRow {
  return {
    user_id: userId,
    playlist_id: playlistId,
    song_id: song.id,
    title: song.title?.trim() || 'Untitled Song',
    artist: song.artist?.trim() || '',
    album: song.album?.trim() || '',
    duration_sec: safeDurationSec(song.durationMs),
    artwork_url: song.artworkUrl?.trim() || '',
    source: song.source || 'ONLINE_JIOSAAVN',
    added_at: addedAtIso,
  };
}

export function playlistSongRowToSong(row: UserPlaylistSongRow): Song {
  const source = normalizeRemoteSource(row.source, row.song_id);
  const rawSupaId = row.song_id.startsWith('supa_') ? row.song_id.slice(5) : undefined;
  return {
    id: row.song_id,
    externalId: rawSupaId,
    title: row.title || 'Untitled Song',
    artist: row.artist || 'Unknown Artist',
    album: row.album || undefined,
    durationMs: (row.duration_sec || 0) * 1000,
    artworkUrl: row.artwork_url || undefined,
    streamUrl: undefined,
    source,
    needsResolution: source === 'ONLINE_SUPABASE' || source === 'ONLINE_YTMUSIC',
  };
}

export function songToFavoriteRow(
  userId: string,
  song: Song,
  addedAtIso = new Date().toISOString()
): UserFavoriteRow {
  return {
    user_id: userId,
    song_id: song.id,
    title: song.title?.trim() || 'Untitled Song',
    artist: song.artist?.trim() || '',
    artist_id: song.artistId?.trim() || '',
    album: song.album?.trim() || '',
    duration_sec: safeDurationSec(song.durationMs),
    year: parseNullableYear(song.year),
    language: song.language?.trim() || '',
    artwork_url: song.artworkUrl?.trim() || '',
    source: song.source || 'ONLINE_JIOSAAVN',
    added_at: addedAtIso,
  };
}

export function favoriteRowToSong(row: UserFavoriteRow): Song {
  const source = normalizeRemoteSource(row.source, row.song_id);
  const rawSupaId = row.song_id.startsWith('supa_') ? row.song_id.slice(5) : undefined;
  return {
    id: row.song_id,
    externalId: rawSupaId,
    title: row.title || 'Untitled Song',
    artist: row.artist || 'Unknown Artist',
    artistId: row.artist_id || undefined,
    album: row.album || undefined,
    durationMs: (row.duration_sec || 0) * 1000,
    year: row.year != null ? String(row.year) : undefined,
    language: row.language || undefined,
    artworkUrl: row.artwork_url || undefined,
    streamUrl: undefined,
    source,
    needsResolution: source === 'ONLINE_SUPABASE' || source === 'ONLINE_YTMUSIC',
  };
}

export function playlistToRow(userId: string, playlist: PlaylistModel): UserPlaylistRow {
  return {
    user_id: userId,
    id: playlist.id,
    title: playlist.name?.trim() || 'Untitled Playlist',
    subtitle:
      playlist.description?.trim() || playlist.importedFrom?.trim() || 'Custom Playlist',
    artwork_url:
      playlist.artworkUrl?.trim() ||
      playlist.songs.find((s) => s.artworkUrl)?.artworkUrl?.trim() ||
      '',
    created_at: new Date(playlist.createdAt || Date.now()).toISOString(),
    updated_at: new Date(playlist.updatedAt || Date.now()).toISOString(),
  };
}

export function mergePlaylistsForSync(
  userId: string,
  localPlaylists: PlaylistModel[],
  remotePlaylists: UserPlaylistRow[],
  remoteSongs: UserPlaylistSongRow[]
): {
  mergedPlaylists: PlaylistModel[];
  playlistRowsToUpsert: UserPlaylistRow[];
  playlistSongRowsToUpsert: UserPlaylistSongRow[];
} {
  const remoteSongsByPlaylist = new Map<string, UserPlaylistSongRow[]>();
  for (const row of remoteSongs) {
    const list = remoteSongsByPlaylist.get(row.playlist_id) || [];
    list.push(row);
    remoteSongsByPlaylist.set(row.playlist_id, list);
  }

  const remoteById = new Map<string, UserPlaylistRow>();
  for (const rp of remotePlaylists) {
    remoteById.set(rp.id, rp);
  }

  const localById = new Map<string, PlaylistModel>();
  for (const lp of localPlaylists) {
    localById.set(lp.id, lp);
  }

  const playlistRowsToUpsert: UserPlaylistRow[] = [];
  const playlistSongRowsToUpsert: UserPlaylistSongRow[] = [];
  const mergedPlaylists: PlaylistModel[] = [];

  const allIds = new Set<string>([...remoteById.keys(), ...localById.keys()]);
  for (const id of allIds) {
    const local = localById.get(id);
    const remote = remoteById.get(id);
    const remoteSongRows = remoteSongsByPlaylist.get(id) || [];
    const remoteMappedSongs = remoteSongRows.map(playlistSongRowToSong);

    if (local && !remote) {
      playlistRowsToUpsert.push(playlistToRow(userId, local));
      const baseTime = local.createdAt || Date.now();
      local.songs.forEach((song, idx) => {
        if (song.source === 'LOCAL' || song.isLocal) return;
        playlistSongRowsToUpsert.push(
          songToPlaylistSongRow(userId, local.id, song, new Date(baseTime + idx).toISOString())
        );
      });
      mergedPlaylists.push(local);
      continue;
    }

    if (remote && !local) {
      mergedPlaylists.push({
        id: remote.id,
        name: remote.title || 'Untitled Playlist',
        description:
          remote.subtitle && remote.subtitle !== 'Custom Playlist' ? remote.subtitle : undefined,
        artworkUrl: remote.artwork_url || remoteMappedSongs[0]?.artworkUrl,
        songs: remoteMappedSongs,
        createdAt: parseIsoMs(remote.created_at),
        updatedAt: parseIsoMs(remote.updated_at),
      });
      continue;
    }

    if (local && remote) {
      const remoteSongIds = new Set(remoteMappedSongs.map((s) => s.id));
      const localOnlySongs = local.songs.filter(
        (s) => !remoteSongIds.has(s.id) && s.source !== 'LOCAL' && !s.isLocal
      );
      const localKeepIds = new Set(remoteMappedSongs.map((s) => s.id));
      const localExtras = local.songs.filter((s) => !localKeepIds.has(s.id));
      const combinedSongs = [...remoteMappedSongs, ...localExtras];

      const nowIso = new Date().toISOString();
      localOnlySongs.forEach((song, idx) => {
        playlistSongRowsToUpsert.push(
          songToPlaylistSongRow(userId, remote.id, song, new Date(Date.now() + idx).toISOString())
        );
      });

      const remoteUpdated = parseIsoMs(remote.updated_at, 0);
      const localUpdated = local.updatedAt || 0;
      const preferLocalMeta = localUpdated > remoteUpdated;
      const merged: PlaylistModel = {
        id: remote.id,
        name: preferLocalMeta ? local.name : remote.title || local.name,
        description: preferLocalMeta
          ? local.description
          : remote.subtitle && remote.subtitle !== 'Custom Playlist'
            ? remote.subtitle
            : local.description,
        artworkUrl:
          (preferLocalMeta ? local.artworkUrl : remote.artwork_url) ||
          combinedSongs[0]?.artworkUrl,
        songs: combinedSongs,
        createdAt: Math.min(local.createdAt || Date.now(), parseIsoMs(remote.created_at)),
        updatedAt: Math.max(localUpdated, remoteUpdated),
        importedFrom: local.importedFrom,
      };
      if (preferLocalMeta || localOnlySongs.length > 0) {
        playlistRowsToUpsert.push({
          ...playlistToRow(userId, merged),
          updated_at: nowIso,
        });
      }
      mergedPlaylists.push(merged);
    }
  }

  mergedPlaylists.sort((a, b) => b.updatedAt - a.updatedAt);
  return {
    mergedPlaylists,
    playlistRowsToUpsert: dedupeByKey(playlistRowsToUpsert, (r) => r.id),
    playlistSongRowsToUpsert: dedupeByKey(
      playlistSongRowsToUpsert,
      (r) => `${r.playlist_id}::${r.song_id}`
    ),
  };
}

export function mergeFavoritesForSync(
  userId: string,
  localFavorites: Song[],
  remoteFavorites: UserFavoriteRow[]
): {
  mergedFavorites: Song[];
  favoriteRowsToUpsert: UserFavoriteRow[];
} {
  const remoteMapped = remoteFavorites.map(favoriteRowToSong);
  const remoteIds = new Set(remoteMapped.map((s) => s.id));
  const localOnly = dedupeByKey(
    localFavorites.filter(
      (s) => !remoteIds.has(s.id) && s.source !== 'LOCAL' && !s.isLocal
    ),
    (s) => s.id
  );
  const localLocalTracks = dedupeByKey(
    localFavorites.filter(
      (s) => !remoteIds.has(s.id) && (s.source === 'LOCAL' || s.isLocal)
    ),
    (s) => s.id
  );

  const now = Date.now();
  const favoriteRowsToUpsert = dedupeByKey(
    localOnly.map((song, idx) =>
      songToFavoriteRow(userId, song, new Date(now + idx).toISOString())
    ),
    (r) => r.song_id
  );

  const mergedFavorites = dedupeByKey(
    [...localOnly, ...remoteMapped, ...localLocalTracks],
    (s) => s.id
  );
  return { mergedFavorites, favoriteRowsToUpsert };
}

export const cloudSyncRepository = {
  async syncAll(
    userId: string,
    localPlaylists: PlaylistModel[],
    localFavorites: Song[]
  ): Promise<{ playlists: PlaylistModel[]; favorites: Song[] }> {
    const user = await supabaseCatalogProvider.getAuthenticatedUser();
    if (!user || user.id !== userId) {
      throw new Error('Sign in with Google to sync your library.');
    }
    const client = await supabaseCatalogProvider.getClient();
    if (!client) throw new Error('Cloud sync is unavailable right now.');

    // Refresh Google session proactively if token is expired or near expiry
    const { data: sessionRes } = await client.auth.getSession();
    const expSec = sessionRes.session?.expires_at;
    if (expSec && expSec * 1000 < Date.now() + 30_000) {
      await client.auth.refreshSession().catch(() => {});
    }

    const [plRes, plSongsRes, favRes] = await Promise.all([
      client
        .from('user_playlists')
        .select('id,user_id,title,subtitle,artwork_url,created_at,updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false }),
      client
        .from('user_playlist_songs')
        .select(
          'user_id,playlist_id,song_id,title,artist,album,duration_sec,artwork_url,source,added_at'
        )
        .eq('user_id', userId)
        .order('added_at', { ascending: true }),
      client
        .from('user_favorites')
        .select(
          'user_id,song_id,title,artist,artist_id,album,duration_sec,year,language,artwork_url,source,added_at'
        )
        .eq('user_id', userId)
        .order('added_at', { ascending: false }),
    ]);

    if (plRes.error) {
      console.error('[CloudSync] user_playlists select failed:', plRes.error);
      throw new Error(`[${plRes.error.code || 'select'}] ${plRes.error.message}`);
    }
    if (plSongsRes.error) {
      console.error('[CloudSync] user_playlist_songs select failed:', plSongsRes.error);
      throw new Error(`[${plSongsRes.error.code || 'select'}] ${plSongsRes.error.message}`);
    }
    if (favRes.error) {
      console.error('[CloudSync] user_favorites select failed:', favRes.error);
      throw new Error(`[${favRes.error.code || 'select'}] ${favRes.error.message}`);
    }

    const { mergedPlaylists, playlistRowsToUpsert, playlistSongRowsToUpsert } =
      mergePlaylistsForSync(
        userId,
        localPlaylists,
        (plRes.data || []) as UserPlaylistRow[],
        (plSongsRes.data || []) as UserPlaylistSongRow[]
      );

    const { mergedFavorites, favoriteRowsToUpsert } = mergeFavoritesForSync(
      userId,
      localFavorites,
      (favRes.data || []) as UserFavoriteRow[]
    );

    if (playlistRowsToUpsert.length > 0) {
      await upsertInChunks(playlistRowsToUpsert, (chunk) =>
        client.from('user_playlists').upsert(chunk, { onConflict: 'user_id,id' })
      );
    }

    if (playlistSongRowsToUpsert.length > 0) {
      await upsertInChunks(playlistSongRowsToUpsert, (chunk) =>
        client.from('user_playlist_songs').upsert(chunk, { onConflict: 'user_id,playlist_id,song_id' })
      );
    }

    if (favoriteRowsToUpsert.length > 0) {
      await upsertInChunks(favoriteRowsToUpsert, (chunk) =>
        client.from('user_favorites').upsert(chunk, { onConflict: 'user_id,song_id' })
      );
    }

    await Promise.all([
      ...mergedPlaylists.map((pl) => persistence.savePlaylist(pl)),
      ...mergedFavorites.map((fav) => persistence.saveFavorite(fav)),
    ]);

    return {
      playlists: mergedPlaylists,
      favorites: mergedFavorites,
    };
  },

  async upsertPlaylist(userId: string, playlist: PlaylistModel): Promise<void> {
    const user = await supabaseCatalogProvider.getAuthenticatedUser();
    if (!user || user.id !== userId) return;
    const client = await supabaseCatalogProvider.getClient();
    if (!client) return;

    const { error: plErr } = await client
      .from('user_playlists')
      .upsert(playlistToRow(userId, playlist), { onConflict: 'user_id,id' });
    if (plErr) throw new Error(plErr.message);

    const songRows = dedupeByKey(
      playlist.songs
        .filter((s) => s.source !== 'LOCAL' && !s.isLocal)
        .map((song, idx) =>
          songToPlaylistSongRow(
            userId,
            playlist.id,
            song,
            new Date((playlist.createdAt || Date.now()) + idx).toISOString()
          )
        ),
      (r) => `${r.playlist_id}::${r.song_id}`
    );

    if (songRows.length > 0) {
      await upsertInChunks(songRows, (chunk) =>
        client.from('user_playlist_songs').upsert(chunk, { onConflict: 'user_id,playlist_id,song_id' })
      );
    }
  },

  async updatePlaylistMetadata(userId: string, playlist: PlaylistModel): Promise<void> {
    const user = await supabaseCatalogProvider.getAuthenticatedUser();
    if (!user || user.id !== userId) return;
    const client = await supabaseCatalogProvider.getClient();
    if (!client) return;

    const { error } = await client
      .from('user_playlists')
      .upsert(playlistToRow(userId, playlist), { onConflict: 'user_id,id' });
    if (error) throw new Error(error.message);
  },

  async deletePlaylist(userId: string, playlistId: string): Promise<void> {
    const user = await supabaseCatalogProvider.getAuthenticatedUser();
    if (!user || user.id !== userId) return;
    const client = await supabaseCatalogProvider.getClient();
    if (!client) return;

    await client
      .from('user_playlist_songs')
      .delete()
      .eq('user_id', userId)
      .eq('playlist_id', playlistId);

    const { error } = await client
      .from('user_playlists')
      .delete()
      .eq('user_id', userId)
      .eq('id', playlistId);
    if (error) throw new Error(error.message);
  },

  async addSongToPlaylist(userId: string, playlist: PlaylistModel, song: Song): Promise<void> {
    const user = await supabaseCatalogProvider.getAuthenticatedUser();
    if (!user || user.id !== userId) return;
    const client = await supabaseCatalogProvider.getClient();
    if (!client) return;

    await this.updatePlaylistMetadata(userId, playlist);
    if (song.source === 'LOCAL' || song.isLocal) return;

    const { error } = await client
      .from('user_playlist_songs')
      .upsert(songToPlaylistSongRow(userId, playlist.id, song), {
        onConflict: 'user_id,playlist_id,song_id',
      });
    if (error) throw new Error(error.message);
  },

  async removeSongFromPlaylist(
    userId: string,
    playlist: PlaylistModel,
    songId: string
  ): Promise<void> {
    const user = await supabaseCatalogProvider.getAuthenticatedUser();
    if (!user || user.id !== userId) return;
    const client = await supabaseCatalogProvider.getClient();
    if (!client) return;

    const { error } = await client
      .from('user_playlist_songs')
      .delete()
      .eq('user_id', userId)
      .eq('playlist_id', playlist.id)
      .eq('song_id', songId);
    if (error) throw new Error(error.message);

    await this.updatePlaylistMetadata(userId, playlist);
  },

  async toggleFavorite(userId: string, song: Song, isNowFavorite: boolean): Promise<void> {
    const user = await supabaseCatalogProvider.getAuthenticatedUser();
    if (!user || user.id !== userId) return;
    const client = await supabaseCatalogProvider.getClient();
    if (!client || song.source === 'LOCAL' || song.isLocal) return;

    if (isNowFavorite) {
      const { error } = await client
        .from('user_favorites')
        .upsert(songToFavoriteRow(userId, song), { onConflict: 'user_id,song_id' });
      if (error) throw new Error(error.message);
    } else {
      const { error } = await client
        .from('user_favorites')
        .delete()
        .eq('user_id', userId)
        .eq('song_id', song.id);
      if (error) throw new Error(error.message);
    }
  },
};
