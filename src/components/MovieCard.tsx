import { useRef, useState, type ReactNode } from 'react'
import type { Entry, Movie, User } from '../lib/types'
import { formatDay, formatTime, posterUrl, reactionScore, runtimeLabel, STATUS_LABEL } from '../lib/utils'
import { Avatar, Poster, RatingBadge } from './ui'
import { Icon } from './Icons'

export function PosterCard({
  movie,
  onClick,
  badge,
  meta,
  actions,
  className = '',
}: {
  movie: Pick<Movie, 'title' | 'year' | 'poster' | 'genres' | 'rating'>
  onClick?: () => void
  badge?: ReactNode
  meta?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <article className={`poster-card ${className}`}>
      <button type="button" className="poster-card-art" onClick={onClick} aria-label={`View ${movie.title}`}>
        <Poster movie={movie} size="w342" />
        <span className="poster-card-edge" />
        {badge && <span className="poster-card-badge">{badge}</span>}
      </button>
      {actions && <div className="poster-card-actions">{actions}</div>}
      <div className="poster-card-info">
        <h3 title={movie.title}>{movie.title}</h3>
        <div className="poster-card-meta">
          {meta ?? (
            <>
              <span>{movie.year ?? 'TBA'}</span>
              {movie.rating ? (
                <>
                  <span className="dot" />
                  <RatingBadge value={movie.rating} />
                </>
              ) : null}
            </>
          )}
        </div>
      </div>
    </article>
  )
}

export function Rail({
  title,
  hint,
  action,
  children,
  className = '',
}: {
  title: string
  hint?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  const track = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)

  const scroll = (direction: number) => {
    const node = track.current
    if (!node) return
    node.scrollBy({ left: direction * Math.max(280, node.clientWidth * 0.8), behavior: 'smooth' })
  }

  return (
    <section className={`rail ${className}`}>
      <div className="rail-head">
        <div>
          <h2 className="rail-title">{title}</h2>
          {hint && <p className="rail-hint">{hint}</p>}
        </div>
        <div className="rail-tools">
          {action}
          <button type="button" className="rail-arrow" onClick={() => scroll(-1)} aria-label={`Scroll ${title} left`} disabled={offset <= 4}>
            <Icon name="left" size={16} />
          </button>
          <button type="button" className="rail-arrow" onClick={() => scroll(1)} aria-label={`Scroll ${title} right`}>
            <Icon name="right" size={16} />
          </button>
        </div>
      </div>
      <div
        className="rail-track"
        ref={track}
        onScroll={(event) => setOffset(event.currentTarget.scrollLeft)}
      >
        {children}
      </div>
    </section>
  )
}

export function StatusDot({ status }: { status: Entry['status'] }) {
  return <span className={`status-dot status-${status}`} title={STATUS_LABEL[status]} />
}

export function EntryCard({
  entry,
  onOpen,
  action,
  dense = false,
}: {
  entry: Entry
  onOpen?: () => void
  action?: ReactNode
  dense?: boolean
}) {
  const poster = posterUrl(entry.poster, 'w185')
  return (
    <article className={`entry-card ${dense ? 'entry-card-dense' : ''}`} onClick={onOpen} role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined}
      onKeyDown={(event) => {
        if (onOpen && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          onOpen()
        }
      }}>
      <div className="entry-card-date">
        <span className="entry-card-weekday">{formatDay(entry.date).split(' ')[0]}</span>
        <span className="entry-card-day">{Number(entry.date.slice(8, 10))}</span>
        <span className="entry-card-month">{formatDay(entry.date).split(' ')[1]}</span>
      </div>
      <div className="entry-card-poster">
        <Poster movie={entry} size="w185" />
      </div>
      <div className="entry-card-body">
        <div className="entry-card-top">
          <StatusDot status={entry.status} />
          <span className="entry-card-status">{STATUS_LABEL[entry.status]}</span>
          {entry.time && (
            <span className="entry-card-time">
              <Icon name="clock" size={12} /> {formatTime(entry.time)}
            </span>
          )}
        </div>
        <h3>{entry.title}</h3>
        <div className="entry-card-meta">
          {entry.year && <span>{entry.year}</span>}
          {entry.runtime && <span className="dot" />}
          {entry.runtime && <span>{runtimeLabel(entry.runtime)}</span>}
          {reactionScore(entry.reactions) !== null && (
            <>
              <span className="dot" />
              <span className="entry-card-score">
                <Icon name="star" size={11} filled /> {reactionScore(entry.reactions)}/5
              </span>
            </>
          )}
        </div>
        {entry.added_by && (
          <div className="entry-card-owner">
            <Avatar user={entry.added_by} size={18} />
            <span>{entry.added_by.name}</span>
          </div>
        )}
      </div>
      {action && <div className="entry-card-action">{action}</div>}
    </article>
  )
}

export function MemberPill({ user, label }: { user: User | null; label: string }) {
  if (!user) return null
  return (
    <span className="member-pill">
      <Avatar user={user} size={18} /> {label}
    </span>
  )
}
