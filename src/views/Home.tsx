import { useMemo } from 'react'
import { useApp } from '../lib/app-context'
import {
  formatDay,
  formatTime,
  monthLabel,
  monthStats,
  reactionScore,
  relativeDay,
  runtimeLabel,
  sortByDate,
  todayISO,
  ymOf,
} from '../lib/utils'
import { Avatar, AvatarStack, Backdrop, Poster, RatingBadge, SectionTitle, Spinner } from '../components/ui'
import { EntryCard, PosterCard, Rail } from '../components/MovieCard'
import { Icon } from '../components/Icons'

export function HomeView() {
  const { club, entries, watchlist, picks, activity, members, online, live, loading, navigate, openAddMovie, openEntry } = useApp()
  const today = todayISO()
  const ym = ymOf(today)

  const upcoming = useMemo(() => sortByDate(entries.filter((entry) => entry.date >= today), 'asc'), [entries, today])
  const next = upcoming.find((entry) => entry.status !== 'watched') ?? sortByDate(entries, 'desc')[0] ?? null

  const stats = useMemo(() => monthStats(entries, ym), [entries, ym])
  const pick = picks.find((item) => item.ym === ym)
  const pickEntry = entries.find((entry) => entry.id === pick?.entry_id) ?? null
  const favorites = useMemo(
    () =>
      entries
        .map((entry) => ({ entry, score: reactionScore(entry.reactions) }))
        .filter((item) => item.score !== null)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, 8),
    [entries],
  )
  const monthlyRecap = useMemo(() => {
    const watched = entries.filter((entry) => entry.status === 'watched' && entry.date.startsWith(ym))
    const rated = watched.flatMap((entry) => entry.reactions.filter((reaction) => reaction.rating !== null))
    return {
      watched: watched.length,
      avg: rated.length ? Math.round((rated.reduce((total, reaction) => total + (reaction.rating ?? 0), 0) / rated.length) * 10) / 10 : null,
      minutes: watched.reduce((total, entry) => total + (entry.runtime ?? 0), 0),
    }
  }, [entries, ym])

  if (loading && entries.length === 0 && watchlist.length === 0) {
    return <Spinner label="Opening the club…" />
  }

  return (
    <div className="view home-view">
      <section className="hero">
        {next && <Backdrop movie={next} className="hero-backdrop" priority />}
        <div className="hero-shade" />
        <div className="hero-inner">
          <div className="hero-copy">
            <div className="hero-topline">
              <span className="club-pill">
                <span>{club?.emoji}</span> {club?.name}
              </span>
              <AvatarStack users={members} size={22} max={4} onlineIds={online} />
              <span className={`live-tag ${live === 'connected' ? 'is-live' : ''}`}>
                <i /> {live === 'connected' ? 'Live with you' : live === 'disabled' ? 'In sync' : 'Reconnecting'}
              </span>
            </div>

            <p className="eyebrow">{next ? `${relativeDay(next.date)}${next.time ? ` · ${formatTime(next.time)}` : ''}` : 'A brand new calendar'}</p>
            <h1 className="hero-title">{next ? next.title : 'What are we watching first?'}</h1>

            {next ? (
              <div className="hero-meta">
                {next.year && <span>{next.year}</span>}
                {next.rating ? (
                  <>
                    <span className="dot" />
                    <RatingBadge value={next.rating} />
                  </>
                ) : null}
                {next.runtime ? (
                  <>
                    <span className="dot" />
                    <span>{runtimeLabel(next.runtime)}</span>
                  </>
                ) : null}
                {next.genres.slice(0, 2).map((genre) => (
                  <span className="hero-genre" key={genre}>
                    {genre}
                  </span>
                ))}
              </div>
            ) : (
              <p className="hero-body">
                Add your first film to the calendar, or drop a few into the shared watchlist and let chance
                decide your next movie night.
              </p>
            )}

            <div className="hero-actions">
              <button type="button" className="btn btn-primary" onClick={() => navigate('/calendar')}>
                <Icon name="calendar" size={16} /> View calendar
              </button>
              {next && (
                <button type="button" className="btn btn-ghost" onClick={() => openEntry(next.id)}>
                  Movie details
                </button>
              )}
              <button type="button" className="btn btn-quiet" onClick={() => openAddMovie({})}>
                <Icon name="plus" size={16} /> Add a movie
              </button>
            </div>
          </div>

          {next && (
            <button type="button" className="hero-poster" onClick={() => openEntry(next.id)} aria-label={`Open ${next.title}`}>
              <Poster movie={next} size="w342" priority />
              <span className="hero-poster-tag">
                <Icon name="play" size={12} filled /> Next up
              </span>
            </button>
          )}
        </div>
      </section>

      <section className="stat-strip">
        <div className="stat">
          <span className="stat-label">Scheduled in {monthLabel(ym).split(' ')[0]}</span>
          <strong>{stats.scheduled}</strong>
          <small>movie night{stats.scheduled === 1 ? '' : 's'}</small>
        </div>
        <div className="stat">
          <span className="stat-label">Watched together</span>
          <strong>{monthlyRecap.watched}</strong>
          <small>{stats.upcoming} still to come</small>
        </div>
        <div className="stat">
          <span className="stat-label">Average reaction</span>
          <strong>{monthlyRecap.avg ?? '—'}</strong>
          <small>out of 5 stars</small>
        </div>
        <div className="stat">
          <span className="stat-label">Time in the dark</span>
          <strong>{Math.round(((monthlyRecap.minutes || 0) / 60) * 10) / 10}</strong>
          <small>hours this month</small>
        </div>
      </section>

      {pickEntry && (
        <section className="pick-banner">
          <div className="pick-art">
            <Backdrop movie={pickEntry} />
          </div>
          <div className="pick-copy">
            <p className="eyebrow">
              <Icon name="crown" size={13} /> Movie of the month
            </p>
            <h2>{pickEntry.title}</h2>
            <p>
              {formatDay(pickEntry.date, { year: true })}
              {pickEntry.year ? ` · ${pickEntry.year}` : ''}
              {pick?.user ? ` · chosen by ${pick.user.name}` : ''}
            </p>
            <div className="pick-actions">
              <button type="button" className="btn btn-ghost btn-small" onClick={() => openEntry(pickEntry.id)}>
                Open details
              </button>
              <button type="button" className="btn btn-quiet btn-small" onClick={() => navigate('/calendar')}>
                See the month
              </button>
            </div>
          </div>
          {pick?.user && <Avatar user={pick.user} size={34} className="pick-avatar" />}
        </section>
      )}

      {upcoming.length > 0 && (
        <Rail title="Upcoming movie nights" hint="The next few reasons to cancel plans." action={<button type="button" className="rail-link" onClick={() => navigate('/calendar')}>Full calendar <Icon name="arrow" size={14} /></button>}>
          {upcoming.slice(0, 10).map((entry) => (
            <PosterCard
              key={entry.id}
              movie={entry}
              onClick={() => openEntry(entry.id)}
              badge={<span className={`status-badge status-${entry.status}`}>{entry.status === 'watching' ? 'Watching' : entry.status === 'watched' ? 'Watched' : 'Upcoming'}</span>}
              meta={
                <>
                  <span>{formatDay(entry.date)}</span>
                  {entry.time && (
                    <>
                      <span className="dot" />
                      <span>{formatTime(entry.time)}</span>
                    </>
                  )}
                </>
              }
              className="rail-card"
            />
          ))}
        </Rail>
      )}

      <Rail
        title="Our group watchlist"
        hint="Films we keep promising each other."
        action={<button type="button" className="rail-link" onClick={() => navigate('/watchlist')}>Open watchlist <Icon name="arrow" size={14} /></button>}
      >
        {watchlist.length === 0 ? (
          <div className="rail-empty">
            <p>The watchlist is empty. Add something beautiful.</p>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => openAddMovie({})}>
              <Icon name="plus" size={14} /> Add a movie
            </button>
          </div>
        ) : (
          watchlist.slice(0, 10).map((item) => (
            <PosterCard
              key={item.id}
              movie={item}
              onClick={() => navigate('/watchlist')}
              meta={item.added_by ? <span className="meta-with-avatar"><Avatar user={item.added_by} size={16} /> {item.added_by.name}</span> : <span>{item.year}</span>}
              className="rail-card"
            />
          ))
        )}
      </Rail>

      {favorites.length > 0 && (
        <Rail title="Group favourites" hint="The ones that earned the stars.">
          {favorites.map(({ entry, score }) => (
            <PosterCard
              key={entry.id}
              movie={entry}
              onClick={() => openEntry(entry.id)}
              meta={
                <>
                  <span className="meta-with-avatar">
                    <Icon name="star" size={12} filled /> {score}/5
                  </span>
                  <span className="dot" />
                  <span>{entry.reactions.length} reaction{entry.reactions.length === 1 ? '' : 's'}</span>
                </>
              }
              className="rail-card"
            />
          ))}
        </Rail>
      )}

      <div className="home-columns">
        <section className="panel">
          <SectionTitle title="Club activity" hint="Every plan, pick and reaction." />
          {activity.length === 0 ? (
            <p className="panel-empty">Nothing has happened yet. Schedule the first film.</p>
          ) : (
            <ul className="activity-list">
              {activity.slice(0, 9).map((item) => (
                <li key={item.id} className="activity-item">
                  {item.user ? <Avatar user={item.user} size={28} /> : <span className="activity-dot" />}
                  <div>
                    <p>{item.message}</p>
                    <small>{relativeDay(item.created_at.slice(0, 10))} · {formatTime(item.created_at.slice(11, 16))}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel recap-panel">
          <SectionTitle title={`${monthLabel(ym)} recap`} hint="A month measured in films." />
          <div className="recap-grid">
            <div>
              <strong>{monthlyRecap.watched}</strong>
              <span>watched</span>
            </div>
            <div>
              <strong>{monthlyRecap.avg ?? '—'}</strong>
              <span>avg stars</span>
            </div>
            <div>
              <strong>{Math.round((monthlyRecap.minutes || 0) / 60) || 0}</strong>
              <span>hours</span>
            </div>
          </div>
          {stats.topGenre && (
            <p className="recap-note">
              Most of the month tasted like <strong>{stats.topGenre}</strong>.
            </p>
          )}
          <div className="recap-next">
            {upcoming[1] ? (
              <>
                <span className="muted small">Up next</span>
                <div className="recap-next-entry">
                  <EntryCard entry={upcoming[1]} dense onOpen={() => openEntry(upcoming[1].id)} />
                </div>
              </>
            ) : (
              <button type="button" className="btn btn-ghost btn-small" onClick={() => navigate('/watched')}>
                <Icon name="eye" size={14} /> See watched history
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
