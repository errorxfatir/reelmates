import { useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import type { WatchItem } from '../lib/types'
import { PosterCard } from '../components/MovieCard'
import { MoviePreview } from '../components/MoviePreview'
import { PageHeader } from '../components/Shell'
import { Icon } from '../components/Icons'
import { EmptyState, Modal, Poster, RatingBadge } from '../components/ui'

export function WatchlistView() {
  const { watchlist, clubInfo, applyPayload, toast, openAddMovie, loading } = useApp()
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState<WatchItem | null>(null)
  const [randomOpen, setRandomOpen] = useState(false)
  const [randomPick, setRandomPick] = useState<WatchItem | null>(null)
  const [spinning, setSpinning] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return watchlist
    return watchlist.filter((item) => item.title.toLowerCase().includes(term) || item.genres.some((genre) => genre.toLowerCase().includes(term)))
  }, [watchlist, query])

  useEffect(() => {
    if (!randomOpen || watchlist.length === 0) {
      setRandomPick(null)
      return
    }
    setSpinning(true)
    const pool = watchlist
    const shuffle = window.setInterval(() => {
      setRandomPick(pool[Math.floor(Math.random() * pool.length)])
    }, 90)
    const settle = window.setTimeout(() => {
      window.clearInterval(shuffle)
      setRandomPick(pool[Math.floor(Math.random() * pool.length)])
      setSpinning(false)
    }, 1350)
    return () => {
      window.clearInterval(shuffle)
      window.clearTimeout(settle)
    }
  }, [randomOpen, watchlist.length])

  async function remove(item: WatchItem) {
    setRemoving(item.id)
    try {
      const payload = await api.removeWatch(item.id)
      applyPayload(payload)
      toast(`${item.title} removed from the watchlist.`, 'info')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not remove that movie.', 'error')
    } finally {
      setRemoving(null)
    }
  }

  return (
    <div className="view">
      <PageHeader
        eyebrow="Saved for later"
        title="Our watchlist"
        subtitle={
          watchlist.length
            ? `${watchlist.length} film${watchlist.length === 1 ? '' : 's'} waiting for the right night.`
            : 'A place for everything you keep saying “we should watch that”.'
        }
        actions={
          <>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setRandomOpen(true)} disabled={watchlist.length === 0}>
              <Icon name="shuffle" size={15} /> Pick for us
            </button>
            <button type="button" className="btn btn-primary btn-small" onClick={() => openAddMovie({})}>
              <Icon name="plus" size={15} /> Add movie
            </button>
          </>
        }
      />

      {watchlist.length > 3 && (
        <div className="filter-bar">
          <div className="search-field search-field-small">
            <Icon name="search" size={16} />
            <input className="search-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter the watchlist…" />
          </div>
          <span className="muted small">
            {filtered.length} of {watchlist.length}
          </span>
        </div>
      )}

      {watchlist.length === 0 ? (
        !loading && (
          <EmptyState
            icon={<Icon name="bookmark" size={26} />}
            title="The watchlist is a blank page"
            body="Add the films you both want to see. Then use “Pick for us” when nobody can decide."
            action={
              <button type="button" className="btn btn-primary btn-small" onClick={() => openAddMovie({})}>
                <Icon name="plus" size={14} /> Add the first movie
              </button>
            }
          />
        )
      ) : (
        <div className="poster-grid">
          {filtered.map((item) => (
            <PosterCard
              key={item.id}
              movie={item}
              onClick={() => setPreview(item)}
              meta={
                item.added_by ? (
                  <span className="meta-with-avatar">
                    <Icon name="user" size={11} /> {item.added_by.name}
                  </span>
                ) : (
                  <span>{item.year ?? 'TBA'}</span>
                )
              }
              actions={
                <>
                  <button
                    type="button"
                    className="round-action"
                    title="Schedule this movie"
                    aria-label={`Schedule ${item.title}`}
                    onClick={() => openAddMovie({ movie: item, watchId: item.id })}
                  >
                    <Icon name="calendar" size={15} />
                  </button>
                  <button
                    type="button"
                    className="round-action round-action-danger"
                    title="Remove from watchlist"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => void remove(item)}
                    disabled={removing === item.id}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </>
              }
            />
          ))}
        </div>
      )}

      {filtered.length === 0 && watchlist.length > 0 && (
        <p className="panel-empty">Nothing matches “{query}”.</p>
      )}

      <MoviePreview movie={preview} onClose={() => setPreview(null)} />

      <Modal
        open={randomOpen}
        onClose={() => setRandomOpen(false)}
        title="Tonight’s pick"
        subtitle={spinning ? 'Consulting the movie gods…' : 'Fate has excellent taste.'}
        width={560}
      >
        {randomPick && (
          <div className="random-pick">
            <div className={`random-poster ${spinning ? 'is-spinning' : ''}`}>
              <Poster movie={randomPick} size="w342" />
            </div>
            <h2 className="random-title">{randomPick.title}</h2>
            <div className="drawer-meta">
              {randomPick.year && <span>{randomPick.year}</span>}
              {randomPick.rating ? (
                <>
                  <span className="dot" />
                  <RatingBadge value={randomPick.rating} />
                </>
              ) : null}
              {randomPick.runtime ? (
                <>
                  <span className="dot" />
                  <span>{randomPick.runtime} min</span>
                </>
              ) : null}
            </div>
            <p className="random-overview">{randomPick.overview}</p>
            <div className="add-actions">
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={spinning}
                onClick={() => {
                  setRandomOpen(false)
                  openAddMovie({ movie: randomPick, watchId: randomPick.id })
                }}
              >
                <Icon name="calendar" size={15} /> Schedule it
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={spinning}
                onClick={() => {
                  setSpinning(true)
                  const pool = watchlist
                  const shuffle = window.setInterval(() => {
                    setRandomPick(pool[Math.floor(Math.random() * pool.length)])
                  }, 90)
                  window.setTimeout(() => {
                    window.clearInterval(shuffle)
                    setRandomPick(pool[Math.floor(Math.random() * pool.length)])
                    setSpinning(false)
                  }, 1000)
                }}
              >
                <Icon name="shuffle" size={15} /> Spin again
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
