import { useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import type { Movie, MovieCategory, MovieRow } from '../lib/types'
import { PosterCard, Rail } from '../components/MovieCard'
import { MoviePreview } from '../components/MoviePreview'
import { PageHeader } from '../components/Shell'
import { EmptyState, Spinner } from '../components/ui'
import { Icon } from '../components/Icons'

const BROWSE_SORTS = [
  { key: 'popular', label: 'Most popular' },
  { key: 'rating', label: 'Top rated' },
  { key: 'newest', label: 'Newest' },
  { key: 'az', label: 'A–Z' },
]

const SEARCH_SORTS = [{ key: 'relevance', label: 'Best match' }, ...BROWSE_SORTS]

function keyOf(movie: Movie) {
  return movie.movie_id
    ? `${movie.media_type ?? 'movie'}:${movie.movie_id}`
    : `title:${movie.title.toLowerCase()}`
}

function sortResults(items: Movie[], sort: string): Movie[] {
  if (sort === 'relevance') return items
  const list = [...items]
  switch (sort) {
    case 'rating':
      return list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    case 'newest':
      return list.sort((a, b) => (b.release_date ?? '').localeCompare(a.release_date ?? ''))
    case 'az':
      return list.sort((a, b) => a.title.localeCompare(b.title))
    default:
      return list.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
  }
}

function SortControl({ value, options, onChange }: { value: string; options: { key: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <label className="sort-field">
      <span>Sort</span>
      <select className="sort-select" value={value} onChange={(event) => onChange(event.target.value)} aria-label="Sort movies">
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function MovieGrid({
  items,
  savedKeys,
  adding,
  onPreview,
  onAdd,
  onSchedule,
}: {
  items: Movie[]
  savedKeys: Set<string>
  adding: string | null
  onPreview: (movie: Movie) => void
  onAdd: (movie: Movie) => void
  onSchedule: (movie: Movie) => void
}) {
  return (
    <div className="poster-grid">
      {items.map((movie) => {
        const key = keyOf(movie)
        const saved = savedKeys.has(key)
        return (
          <PosterCard
            key={key}
            movie={movie}
            onClick={() => onPreview(movie)}
            badge={movie.media_type === 'tv' ? 'Series' : undefined}
            actions={
              <>
                <button
                  type="button"
                  className={`round-action ${saved ? 'is-saved' : ''}`}
                  title={saved ? 'Already on the watchlist' : 'Add to watchlist'}
                  aria-label={saved ? `${movie.title} is already on the watchlist` : `Add ${movie.title} to the watchlist`}
                  disabled={saved || adding === key}
                  onClick={() => onAdd(movie)}
                >
                  <Icon name={saved ? 'check' : 'plus'} size={15} />
                </button>
                <button type="button" className="round-action" title="Schedule this movie" aria-label={`Schedule ${movie.title}`} onClick={() => onSchedule(movie)}>
                  <Icon name="calendar" size={15} />
                </button>
              </>
            }
          />
        )
      })}
    </div>
  )
}

export function DiscoverView() {
  const { clubInfo, watchlist, applyPayload, toast, openAddMovie, features } = useApp()
  const [rows, setRows] = useState<MovieRow[]>([])
  const [categories, setCategories] = useState<MovieCategory[]>([])
  const [category, setCategory] = useState('all')
  const [sort, setSort] = useState('popular')
  const [browse, setBrowse] = useState<Movie[]>([])
  const [browseLive, setBrowseLive] = useState(features.tmdb)
  const [browseLoading, setBrowseLoading] = useState(false)
  const [liveTmdb, setLiveTmdb] = useState(features.tmdb)
  const [loadingRows, setLoadingRows] = useState(true)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Movie[]>([])
  const [searchSort, setSearchSort] = useState('relevance')
  const [searching, setSearching] = useState(false)
  const [preview, setPreview] = useState<Movie | null>(null)
  const [adding, setAdding] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .discover()
      .then((data) => {
        if (cancelled) return
        setRows(data.rows)
        setCategories(data.categories ?? [])
        setLiveTmdb(data.live)
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingRows(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (category === 'all') {
      setBrowse([])
      setBrowseLoading(false)
      return
    }
    let cancelled = false
    setBrowseLoading(true)
    api
      .browseMovies(category, sort)
      .then((data) => {
        if (cancelled) return
        setBrowse(data.items)
        setBrowseLive(data.live)
        setLiveTmdb(data.live)
      })
      .catch(() => {
        if (!cancelled) setBrowse([])
      })
      .finally(() => {
        if (!cancelled) setBrowseLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [category, sort])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setResults([])
      return
    }
    let cancelled = false
    setSearching(true)
    const timer = window.setTimeout(async () => {
      try {
        const data = await api.searchMovies(trimmed)
        if (cancelled) return
        setResults(data.items)
        setLiveTmdb(data.live)
      } catch {
        if (!cancelled) setResults([])
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 260)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query])

  const savedKeys = new Set(watchlist.map(keyOf))
  const sortedResults = useMemo(() => sortResults(results, searchSort), [results, searchSort])
  const activeCategory = categories.find((item) => item.key === category) ?? null

  async function add(movie: Movie) {
    if (!clubInfo) return
    setAdding(keyOf(movie))
    try {
      const payload = await api.addWatch(clubInfo.id, movie)
      applyPayload(payload)
      toast(`${movie.title} added to the watchlist.`, 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not add that movie.', 'error')
    } finally {
      setAdding(null)
    }
  }

  const searchingMode = query.trim().length >= 2

  return (
    <div className="view">
      <PageHeader
        eyebrow="Find the next one"
        title="Discover"
        subtitle="Browse films, series and anime by genre, flip the sort, then save what catches your eye. Every title is one tap from the calendar."
      />

      <div className="discover-search">
        <div className="search-field search-field-large">
          <Icon name="search" size={19} />
          <input
            className="search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search films, series or anime — a title, a feeling, a classic…"
          />
          {searching && <span className="spinner spinner-inline" />}
          {query && (
            <button type="button" className="icon-button" onClick={() => setQuery('')} aria-label="Clear search">
              <Icon name="x" size={15} />
            </button>
          )}
        </div>
        <span className={`source-tag ${liveTmdb ? 'is-live' : ''}`}>
          {liveTmdb ? <><Icon name="bolt" size={12} /> TMDB</> : <><Icon name="film" size={12} /> Curated</>}
        </span>
      </div>

      {!features.tmdb && (
        <div className="notice">
          <Icon name="sparkles" size={16} />
          <div>
            <strong>Live TMDB search is off</strong>
            <p>
              REELMATES is running on its curated catalogue. Add a <code>TMDB_API_KEY</code> secret to the
              site to unlock the full database, posters and backdrops.
            </p>
          </div>
        </div>
      )}

      {!searchingMode && (
        <div className="discover-controls">
          <div className="discover-categories" aria-label="Genres">
            <button type="button" className={category === 'all' ? 'category-chip is-active' : 'category-chip'} aria-pressed={category === 'all'} onClick={() => setCategory('all')}>
              All
            </button>
            {categories.map((item) => (
              <button
                key={item.key}
                type="button"
                className={category === item.key ? 'category-chip is-active' : 'category-chip'}
                aria-pressed={category === item.key}
                onClick={() => setCategory(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {category !== 'all' && <SortControl value={sort} options={BROWSE_SORTS} onChange={setSort} />}
        </div>
      )}

      {searchingMode ? (
        <section className="discover-results">
          <div className="result-head">
            <h2 className="rail-title">Results for “{query.trim()}”</h2>
            <div className="result-tools">
              <span className="muted small">{sortedResults.length} found</span>
              <SortControl value={searchSort} options={SEARCH_SORTS} onChange={setSearchSort} />
            </div>
          </div>
          {sortedResults.length === 0 && !searching ? (
            <EmptyState
              icon={<Icon name="search" size={26} />}
              title="Nothing in the archive"
              body="Try a shorter title, or the name of the director's most famous film."
            />
          ) : (
            <MovieGrid
              items={sortedResults}
              savedKeys={savedKeys}
              adding={adding}
              onPreview={setPreview}
              onAdd={(movie) => void add(movie)}
              onSchedule={(movie) => openAddMovie({ movie })}
            />
          )}
        </section>
      ) : category !== 'all' ? (
        <section className="discover-results">
          <div className="result-head">
            <div>
              <h2 className="rail-title">{activeCategory?.label ?? 'Movies'}</h2>
              <p className="rail-hint">
                {browseLoading
                  ? 'Pulling the shelf…'
                  : `${browse.length} title${browse.length === 1 ? '' : 's'}${browseLive ? ' live from TMDB' : ' from the curated catalogue'}`}
              </p>
            </div>
          </div>
          {browseLoading ? (
            <Spinner label="Pulling the shelf…" />
          ) : browse.length > 0 ? (
            <MovieGrid
              items={browse}
              savedKeys={savedKeys}
              adding={adding}
              onPreview={setPreview}
              onAdd={(movie) => void add(movie)}
              onSchedule={(movie) => openAddMovie({ movie })}
            />
          ) : (
            <EmptyState
              icon={<Icon name="film" size={26} />}
              title={`No ${activeCategory?.label ?? ''} titles here yet`}
              body="Try another genre or switch the sort. The whole catalogue is still one tap away."
              action={
                <button type="button" className="btn btn-quiet btn-small" onClick={() => setCategory('all')}>
                  Browse everything
                </button>
              }
            />
          )}
        </section>
      ) : loadingRows ? (
        <Spinner label="Pulling the good ones…" />
      ) : (
        rows.map((row) => (
          <Rail key={row.title} title={row.title} hint={`${row.items.length} picks for the club`}>
            {row.items.map((movie) => {
              const key = keyOf(movie)
              const saved = savedKeys.has(key)
              return (
                <PosterCard
                  key={key}
                  movie={movie}
                  onClick={() => setPreview(movie)}
                  className="rail-card"
                  badge={movie.media_type === 'tv' ? 'Series' : undefined}
                  actions={
                    <button
                      type="button"
                      className="round-action"
                      title={saved ? 'Already saved' : 'Add to watchlist'}
                      aria-label={`Add ${movie.title} to the watchlist`}
                      disabled={saved || adding === key}
                      onClick={() => void add(movie)}
                    >
                      <Icon name={saved ? 'check' : 'plus'} size={15} />
                    </button>
                  }
                />
              )
            })}
          </Rail>
        ))
      )}

      <MoviePreview movie={preview} onClose={() => setPreview(null)} />
    </div>
  )
}
