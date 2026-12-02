import { api } from '../lib/api'
import { useApp } from '../lib/app-context'
import type { Movie } from '../lib/types'
import { backdropUrl, runtimeLabel } from '../lib/utils'
import { Icon } from './Icons'
import { Modal, Poster, RatingBadge } from './ui'

export function MoviePreview({ movie, onClose }: { movie: Movie | null; onClose: () => void }) {
  const { openAddMovie, clubInfo, watchlist, applyPayload, toast } = useApp()
  if (!movie) return <Modal open={false} onClose={onClose}>{null}</Modal>

  const inWatchlist = movie.movie_id
    ? watchlist.some(
        (item) => item.movie_id === movie.movie_id && (item.media_type ?? 'movie') === (movie.media_type ?? 'movie'),
      )
    : watchlist.some((item) => item.title.toLowerCase() === movie.title.toLowerCase())

  async function save() {
    if (!movie || !clubInfo) return
    try {
      const payload = await api.addWatch(clubInfo.id, movie)
      applyPayload(payload)
      toast(`${movie.title} saved to the watchlist.`, 'success')
    } catch (problem) {
      toast(problem instanceof Error ? problem.message : 'Could not save that title.', 'error')
    }
  }

  return (
    <Modal open={Boolean(movie)} onClose={onClose} width={780}>
      <div className="preview">
        <div className="preview-art">
          {backdropUrl(movie.backdrop) && <img src={backdropUrl(movie.backdrop) ?? ''} alt="" aria-hidden="true" />}
          <div className="preview-art-fade" />
          <button type="button" className="icon-button preview-close" onClick={onClose} aria-label="Close">
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="preview-body">
          <div className="preview-poster">
            <Poster movie={movie} size="w342" />
          </div>
          <div className="preview-copy">
            <h2>{movie.title}</h2>
            <div className="drawer-meta">
              {movie.media_type === 'tv' && <span className="chip chip-plain">Series</span>}
              {movie.year && <span>{movie.year}</span>}
              {movie.runtime ? (
                <>
                  <span className="dot" />
                  <span>{runtimeLabel(movie.runtime)}</span>
                </>
              ) : null}
              {movie.rating ? (
                <>
                  <span className="dot" />
                  <RatingBadge value={movie.rating} />
                </>
              ) : null}
            </div>
            {movie.genres.length > 0 && (
              <div className="genre-row">
                {movie.genres.slice(0, 4).map((genre) => (
                  <span className="chip chip-plain" key={genre}>
                    {genre}
                  </span>
                ))}
              </div>
            )}
            <p className="drawer-overview">{movie.overview || 'No synopsis for this one yet.'}</p>
            <div className="add-actions">
              <button
                type="button"
                className="btn btn-primary btn-small"
                onClick={() => {
                  openAddMovie({ movie })
                  onClose()
                }}
              >
                <Icon name="calendar" size={15} /> Schedule it
              </button>
              {!inWatchlist && (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => void save()}>
                  <Icon name="bookmark" size={15} /> Add to watchlist
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  )
}
