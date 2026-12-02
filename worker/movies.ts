import type { Env } from './env'
import catalogData from './catalog.json'

export type MediaType = 'movie' | 'tv'

export interface Movie {
  movie_id: number | null
  media_type?: MediaType
  title: string
  year: number | null
  poster: string | null
  backdrop: string | null
  overview: string
  runtime: number | null
  genres: string[]
  rating: number | null
  popularity?: number | null
  release_date: string | null
}

export interface MovieCategory {
  key: string
  label: string
  genreName: string
  genre: number
  tvGenre?: number
}

interface BrowseSort {
  key: string
  tmdb: string
  extra?: Record<string, string>
}

const MOVIE_CATEGORIES: MovieCategory[] = [
  { key: 'action', label: 'Action', genreName: 'Action', genre: 28, tvGenre: 10759 },
  { key: 'adventure', label: 'Adventure', genreName: 'Adventure', genre: 12, tvGenre: 10759 },
  { key: 'animation', label: 'Animation', genreName: 'Animation', genre: 16, tvGenre: 16 },
  { key: 'comedy', label: 'Comedy', genreName: 'Comedy', genre: 35, tvGenre: 35 },
  { key: 'crime', label: 'Crime', genreName: 'Crime', genre: 80, tvGenre: 80 },
  { key: 'documentary', label: 'Documentary', genreName: 'Documentary', genre: 99, tvGenre: 99 },
  { key: 'drama', label: 'Drama', genreName: 'Drama', genre: 18, tvGenre: 18 },
  { key: 'family', label: 'Family', genreName: 'Family', genre: 10751, tvGenre: 10751 },
  { key: 'fantasy', label: 'Fantasy', genreName: 'Fantasy', genre: 14, tvGenre: 10765 },
  { key: 'horror', label: 'Horror', genreName: 'Horror', genre: 27 },
  { key: 'mystery', label: 'Mystery', genreName: 'Mystery', genre: 9648, tvGenre: 9648 },
  { key: 'romance', label: 'Romance', genreName: 'Romance', genre: 10749 },
  { key: 'scifi', label: 'Sci-Fi', genreName: 'Science Fiction', genre: 878, tvGenre: 10765 },
  { key: 'thriller', label: 'Thriller', genreName: 'Thriller', genre: 53 },
]

const BROWSE_SORTS: BrowseSort[] = [
  { key: 'popular', tmdb: 'popularity.desc' },
  { key: 'rating', tmdb: 'vote_average.desc', extra: { 'vote_count.gte': '200' } },
  { key: 'newest', tmdb: 'primary_release_date.desc', extra: { 'vote_count.gte': '20' } },
  { key: 'az', tmdb: 'title.asc' },
]

const TV_SORTS: Record<string, string> = {
  popular: 'popularity.desc',
  rating: 'vote_average.desc',
  newest: 'first_air_date.desc',
  az: 'name.asc',
}

/**
 * The bundled catalogue keeps REELMATES fully usable before a TMDB key is
 * configured: real poster artwork, search, and the Discover rows. When a key
 * is present, TMDB supplies live results and artwork instead.
 */
const CATALOG = catalogData.movies as Movie[]
const FALLBACK_ROWS = catalogData.rows

function normalise(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function searchCatalog(query: string, limit = 12): Movie[] {
  const q = normalise(query)
  if (!q) return CATALOG.slice(0, limit)
  const terms = q.split(' ')
  return CATALOG.map((movie) => {
    const title = normalise(movie.title)
    let score = title.startsWith(q) ? 3 : title.includes(q) ? 2 : 0
    if (!score) score = terms.every((term) => title.includes(term)) ? 1 : 0
    if (!score && movie.genres.some((genre) => normalise(genre) === q)) score = 1
    return { movie, score }
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || (a.movie.title < b.movie.title ? -1 : 1))
    .slice(0, limit)
    .map((entry) => entry.movie)
}

export function catalogMovie(id: number): Movie | null {
  return CATALOG.find((movie) => movie.movie_id === id) ?? null
}

export function catalogRows() {
  return FALLBACK_ROWS.map((row) => ({
    title: row.title,
    items: row.ids
      .map((id) => catalogMovie(id))
      .filter((movie): movie is Movie => Boolean(movie)),
  })).filter((row) => row.items.length > 0)
}

/** Two distinct text keys are supported: a v3 API key or a v4 read access token. */
function tmdbKey(env: Env) {
  const raw = (env.TMDB_API_KEY ?? '').trim()
  if (!raw) return null
  return { value: raw, bearer: raw.startsWith('eyJ') || raw.length > 60 }
}

async function tmdb(env: Env, path: string, params: Record<string, string> = {}) {
  const key = tmdbKey(env)
  if (!key) throw new Error('TMDB is not configured')
  const url = new URL('https://api.themoviedb.org/3' + path)
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (key.bearer) headers.Authorization = 'Bearer ' + key.value
  else url.searchParams.set('api_key', key.value)
  const response = await fetch(url.toString(), { headers })
  if (!response.ok) throw new Error('TMDB request failed (' + response.status + ')')
  return (await response.json()) as Record<string, any>
}

function mapMovie(raw: Record<string, any>, fallbackType?: MediaType): Movie {
  const date = raw.release_date || raw.first_air_date || null
  const media_type: MediaType = raw.media_type === 'tv' || fallbackType === 'tv' ? 'tv' : 'movie'
  const runtime =
    typeof raw.runtime === 'number'
      ? raw.runtime
      : Array.isArray(raw.episode_run_time) && typeof raw.episode_run_time[0] === 'number'
        ? raw.episode_run_time[0]
        : null
  return {
    movie_id: typeof raw.id === 'number' ? raw.id : null,
    media_type,
    title: raw.title || raw.name || 'Untitled',
    year: date ? Number(String(date).slice(0, 4)) || null : null,
    poster: raw.poster_path || null,
    backdrop: raw.backdrop_path || null,
    overview: raw.overview || '',
    runtime,
    genres: Array.isArray(raw.genres) ? raw.genres.map((genre: any) => String(genre.name)) : [],
    rating: typeof raw.vote_average === 'number' && raw.vote_average > 0 ? Math.round(raw.vote_average * 10) / 10 : null,
    popularity: typeof raw.popularity === 'number' ? Math.round(raw.popularity * 10) / 10 : null,
    release_date: date,
  }
}

const cache = new Map<string, { at: number; value: unknown }>()
const CACHE_MS = 10 * 60 * 1000

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T
  const value = await load()
  cache.set(key, { at: Date.now(), value })
  if (cache.size > 120) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0]
    if (oldest) cache.delete(oldest[0])
  }
  return value
}

export function tmdbEnabled(env: Env) {
  return Boolean(tmdbKey(env))
}

export async function searchMovies(env: Env, query: string): Promise<{ items: Movie[]; live: boolean }> {
  const trimmed = query.trim()
  if (!trimmed) return { items: [], live: tmdbEnabled(env) }
  if (!tmdbEnabled(env)) return { items: searchCatalog(trimmed), live: false }
  try {
    const data = await cached('search:' + trimmed.toLowerCase(), () =>
      tmdb(env, '/search/multi', { query: trimmed, include_adult: 'false', language: 'en-US' }),
    )
    const items = ((data as any).results ?? [])
      .filter((item: any) => (item.media_type === 'movie' || item.media_type === 'tv') && (item.poster_path || item.backdrop_path))
      .slice(0, 16)
      .map((item: any) => mapMovie(item))
    if (items.length === 0) return { items: searchCatalog(trimmed), live: true }
    return { items, live: true }
  } catch {
    return { items: searchCatalog(trimmed), live: false }
  }
}

export async function movieDetails(env: Env, id: number, mediaType: MediaType = 'movie'): Promise<Movie | null> {
  if (!tmdbEnabled(env)) return mediaType === 'movie' ? catalogMovie(id) : null
  try {
    const data = await cached(`${mediaType}:` + id, () => tmdb(env, `/${mediaType}/` + id, { language: 'en-US' }))
    const movie = mapMovie(data as any, mediaType)
    // Keep bundled artwork when TMDB only has partial metadata.
    const bundled = catalogMovie(id)
    if (bundled && !movie.poster) movie.poster = bundled.poster
    if (bundled && !movie.backdrop) movie.backdrop = bundled.backdrop
    return movie
  } catch {
    return catalogMovie(id)
  }
}

export async function discoverRows(env: Env) {
  if (!tmdbEnabled(env)) return { live: false, rows: catalogRows(), categories: movieCategories() }
  const sections: { title: string; path: string; media: MediaType | 'mixed'; params: Record<string, string> }[] = [
    { title: 'Trending this week', path: '/trending/all/week', media: 'mixed', params: {} },
    { title: 'Popular films', path: '/movie/popular', media: 'movie', params: {} },
    { title: 'Series everyone is watching', path: '/tv/popular', media: 'tv', params: {} },
    {
      title: 'Anime spotlight',
      path: '/discover/tv',
      media: 'tv',
      params: { with_genres: '16', with_original_language: 'ja', sort_by: 'popularity.desc' },
    },
    { title: 'Top rated films', path: '/movie/top_rated', media: 'movie', params: {} },
    { title: 'In cinemas soon', path: '/movie/upcoming', media: 'movie', params: {} },
  ]
  const rows = await Promise.all(
    sections.map(async (section) => {
      try {
        const data = await cached('row:' + section.path, () => tmdb(env, section.path, { ...section.params, language: 'en-US' }))
        return {
          title: section.title,
          items: ((data as any).results ?? [])
            .filter((item: any) => item.poster_path && (section.media !== 'mixed' || item.media_type === 'movie' || item.media_type === 'tv'))
            .slice(0, 14)
            .map((item: any) => mapMovie(item, section.media === 'mixed' ? undefined : section.media)),
        }
      } catch {
        return { title: section.title, items: [] as Movie[] }
      }
    }),
  )
  const usable = rows.filter((row) => row.items.length > 0)
  // A rejected or broken key should degrade to the curated catalogue, not an
  // empty discovery page.
  if (usable.length === 0) return { live: false, rows: catalogRows(), categories: movieCategories() }
  return { live: true, rows: usable, categories: movieCategories() }
}

function sortMovies(items: Movie[], sortKey: string): Movie[] {
  const list = [...items]
  switch (sortKey) {
    case 'rating':
      return list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    case 'newest':
      return list.sort((a, b) => (b.release_date ?? '').localeCompare(a.release_date ?? ''))
    case 'az':
      return list.sort((a, b) => a.title.localeCompare(b.title))
    default:
      return list.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || (b.rating ?? 0) - (a.rating ?? 0))
  }
}

function catalogBrowse(category: MovieCategory, sortKey: string): Movie[] {
  const wanted = normalise(category.genreName)
  const matches = CATALOG.filter((movie) => movie.genres.some((genre) => normalise(genre) === wanted))
  return sortMovies(matches, sortKey).slice(0, 30)
}

export async function browseMovies(env: Env, categoryKey: string, sortKey: string) {
  const category = MOVIE_CATEGORIES.find((item) => item.key === categoryKey) ?? MOVIE_CATEGORIES[0]
  const sort = BROWSE_SORTS.find((item) => item.key === sortKey) ?? BROWSE_SORTS[0]
  const fallback = () => catalogBrowse(category, sort.key)

  if (!tmdbEnabled(env)) return { live: false, category: category.key, sort: sort.key, items: fallback() }

  try {
    const items = await cached(`browse:${category.key}:${sort.key}`, async () => {
      const requests: Promise<{ data: Record<string, any>; type: MediaType }>[] = []
      const base = { include_adult: 'false', language: 'en-US', page: '1', ...sort.extra }
      requests.push(
        tmdb(env, '/discover/movie', {
          ...base,
          with_genres: String(category.genre),
          sort_by: sort.tmdb,
        }).then((data) => ({ data, type: 'movie' as const })),
      )
      if (category.tvGenre) {
        requests.push(
          tmdb(env, '/discover/tv', {
            ...base,
            with_genres: String(category.tvGenre),
            sort_by: TV_SORTS[sort.key] ?? TV_SORTS.popular,
          }).then((data) => ({ data, type: 'tv' as const })),
        )
      }
      const pages = await Promise.all(requests.map((request) => request.catch(() => null)))
      return pages.flatMap((page) =>
        page
          ? ((page.data.results ?? []) as any[])
              .filter((item) => item.poster_path)
              .slice(0, 20)
              .map((item) => mapMovie(item, page.type))
          : [],
      )
    })
    const sorted = sortMovies(items, sort.key).slice(0, 30)
    if (sorted.length === 0) return { live: true, category: category.key, sort: sort.key, items: fallback() }
    return { live: true, category: category.key, sort: sort.key, items: sorted }
  } catch {
    return { live: false, category: category.key, sort: sort.key, items: fallback() }
  }
}

export function movieCategories() {
  return MOVIE_CATEGORIES.map(({ key, label }) => ({ key, label }))
}
