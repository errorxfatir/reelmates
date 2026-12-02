import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import type { Movie, WatchStatus } from '../lib/types'
import { formatDay, runtimeLabel, todayISO } from '../lib/utils'
import { Icon } from './Icons'
import { Modal, Poster, RatingBadge, Segmented } from './ui'

export function AddMovieModal({
  state,
  onClose,
}: {
  state: { date?: string; movie?: Movie; watchId?: string } | null
  onClose: () => void
}) {
  const { clubInfo, entries, watchlist, applyPayload, toast, features } = useApp()
  const open = Boolean(state)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Movie[]>([])
  const [suggestions, setSuggestions] = useState<Movie[]>([])
  const [searching, setSearching] = useState(false)
  const [live, setLive] = useState(features.tmdb)
  const [selected, setSelected] = useState<Movie | null>(null)
  const [date, setDate] = useState(todayISO())
  const [time, setTime] = useState('')
  const [notes, setNotes] = useState('')
  const [status, setStatus] = useState<WatchStatus>('upcoming')
  const [busy, setBusy] = useState<'schedule' | 'watchlist' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!state) return
    setSelected(state.movie ?? null)
    setDate(state.date ?? todayISO())
    setTime('')
    setNotes('')
    setStatus('upcoming')
    setError(null)
    setQuery('')
    setResults([])
    setBusy(null)
    if (state.movie) {
      void enrich(state.movie)
    } else {
      api
        .discover()
        .then((data) => setSuggestions(data.rows.flatMap((row) => row.items).slice(0, 6)))
        .catch(() => setSuggestions([]))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  async function enrich(movie: Movie) {
    if (!movie.movie_id) return
    setLoadingDetail(true)
    try {
      const detail = await api.movie(movie.movie_id, movie.media_type)
      setSelected((current) =>
        current &&
        current.movie_id === movie.movie_id &&
        (current.media_type ?? 'movie') === (movie.media_type ?? 'movie')
          ? { ...current, ...detail.movie }
          : current,
      )
    } catch {
      /* the search result already carries enough to schedule */
    } finally {
      setLoadingDetail(false)
    }
  }

  useEffect(() => {
    if (!open || selected) return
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
        setLive(data.live)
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
  }, [query, open, selected])

  function pick(movie: Movie) {
    setSelected(movie)
    setError(null)
    void enrich(movie)
  }

  const alreadyWatchlisted = Boolean(
    selected &&
      watchlist.some((item) =>
        selected.movie_id
          ? item.movie_id === selected.movie_id && (item.media_type ?? 'movie') === (selected.media_type ?? 'movie')
          : item.title.toLowerCase() === selected.title.toLowerCase(),
      ),
  )

  const duplicate = Boolean(
    selected &&
      entries.some(
        (entry) =>
          entry.date === date &&
          (selected.movie_id
            ? entry.movie_id === selected.movie_id && (entry.media_type ?? 'movie') === (selected.media_type ?? 'movie')
            : entry.title.toLowerCase() === selected.title.toLowerCase()),
      ),
  )

  async function schedule() {
    if (!selected || !clubInfo) return
    setBusy('schedule')
    setError(null)
    try {
      const payload = state?.watchId
        ? await api.scheduleWatch(state.watchId, { date, time: time || null, notes, status })
        : await api.addEntry(clubInfo.id, { movie: selected, date, time: time || null, notes, status })
      applyPayload(payload)
      toast(`${selected.title} is on the calendar.`, 'success')
      onClose()
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Could not schedule that title.')
    } finally {
      setBusy(null)
    }
  }

  async function saveWatchlist() {
    if (!selected || !clubInfo) return
    setBusy('watchlist')
    setError(null)
    try {
      const payload = await api.addWatch(clubInfo.id, selected)
      applyPayload(payload)
      toast(`${selected.title} saved to the watchlist.`, 'success')
      onClose()
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Could not save that title.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={860}
      title={selected ? 'Plan the movie night' : 'Add a movie or series'}
      subtitle={
        selected
          ? `${selected.title}${selected.year ? ` · ${selected.year}` : ''}`
          : 'Search films, series or anime — poster, year, rating and runtime fill in automatically.'
      }
    >
      {selected ? (
        <div className="add-details">
          <aside className="add-poster">
            <Poster movie={selected} size="w342" />
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setSelected(null)}>
              <Icon name="search" size={14} /> Pick another
            </button>
            {loadingDetail && <span className="muted small">Loading title details…</span>}
          </aside>

          <div className="add-form">
            <div className="add-movie-head">
              <h2 className="add-movie-title">{selected.title}</h2>
              <div className="add-meta">
                {selected.media_type === 'tv' && <span className="chip chip-plain">Series</span>}
                {selected.year && <span>{selected.year}</span>}
                {selected.runtime ? (
                  <>
                    <span className="dot" />
                    <span>{runtimeLabel(selected.runtime)}</span>
                  </>
                ) : null}
                {selected.rating ? (
                  <>
                    <span className="dot" />
                    <RatingBadge value={selected.rating} />
                    <span className="muted small">TMDB</span>
                  </>
                ) : null}
              </div>
              {selected.genres.length > 0 && (
                <div className="genre-row">
                  {selected.genres.slice(0, 4).map((genre) => (
                    <span className="chip chip-plain" key={genre}>
                      {genre}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {selected.overview && <p className="add-overview">{selected.overview}</p>}

            <div className="field-row">
              <label className="field">
                <span className="field-label">Movie night</span>
                <input type="date" className="input" value={date} onChange={(event) => setDate(event.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Time (optional)</span>
                <input type="time" className="input" value={time} onChange={(event) => setTime(event.target.value)} />
              </label>
            </div>

            <div className="field">
              <span className="field-label">Status</span>
              <Segmented
                value={status}
                onChange={setStatus}
                options={[
                  { value: 'upcoming', label: 'Upcoming' },
                  { value: 'watching', label: 'Now watching' },
                  { value: 'watched', label: 'Watched' },
                ]}
              />
            </div>

            <label className="field">
              <span className="field-label">Notes (optional)</span>
              <textarea
                className="input textarea"
                rows={3}
                value={notes}
                maxLength={1200}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Snacks, who is bringing what, the rules of the double feature…"
              />
            </label>

            {duplicate && <p className="form-hint">That title is already pencilled in for {formatDay(date)}.</p>}
            {error && <p className="form-error">{error}</p>}

            <div className="add-actions">
              <button type="button" className="btn btn-primary" onClick={schedule} disabled={busy !== null}>
                {busy === 'schedule' ? 'Scheduling…' : `Schedule for ${formatDay(date)}`}
              </button>
              {!alreadyWatchlisted && (
                <button type="button" className="btn btn-ghost" onClick={saveWatchlist} disabled={busy !== null}>
                  {busy === 'watchlist' ? 'Saving…' : 'Save to watchlist'}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="add-search">
          <div className="search-field">
            <Icon name="search" size={18} />
            <input
              ref={searchRef}
              autoFocus
              className="search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search a film, series or anime…"
            />
            {searching && <span className="spinner spinner-inline" />}
          </div>
          <p className="search-source">
            {live ? (
              <>
                <Icon name="bolt" size={13} /> Live results from TMDB
              </>
            ) : (
              <>
                <Icon name="film" size={13} /> Curated catalogue — add a TMDB key for full search
              </>
            )}
          </p>

          {query.trim().length < 2 ? (
            <div className="suggestions">
              <p className="search-section-label">Ideas for tonight</p>
              {suggestions.length === 0 ? (
                <p className="search-empty">Start typing to search the whole catalogue.</p>
              ) : (
                <div className="suggestion-grid">
                  {suggestions.map((movie) => (
                    <button type="button" className="suggestion" key={`${movie.media_type ?? 'movie'}-${movie.movie_id}-${movie.title}`} onClick={() => pick(movie)}>
                      <span className="suggestion-poster">
                        <Poster movie={movie} size="w185" />
                      </span>
                      <strong>{movie.title}</strong>
                      <small>{movie.media_type === 'tv' ? `Series · ${movie.year ?? 'TBA'}` : movie.year ?? 'TBA'}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : results.length === 0 && !searching ? (
            <p className="search-empty">Nothing found for “{query}”. Try another title.</p>
          ) : (
            <ul className="search-results">
              {results.map((movie) => (
                <li key={`${movie.media_type ?? 'movie'}-${movie.movie_id}-${movie.title}`}>
                  <button type="button" className="search-result" onClick={() => pick(movie)}>
                    <span className="search-result-poster">
                      <Poster movie={movie} size="w185" />
                    </span>
                    <span className="search-result-copy">
                      <strong>{movie.title}</strong>
                      <span className="search-result-meta">
                        {movie.media_type === 'tv' && <span className="media-kind">Series</span>}
                        {movie.year ?? 'TBA'}
                        {movie.rating ? ` · ★ ${movie.rating.toFixed(1)}` : ''}
                        {movie.genres.length ? ` · ${movie.genres.slice(0, 2).join(', ')}` : ''}
                      </span>
                      {movie.overview && <span className="search-result-overview">{movie.overview}</span>}
                    </span>
                    <Icon name="plus" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}
