import { useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import {
  addMonths,
  formatDay,
  formatLongDate,
  formatTime,
  monthLabel,
  monthStats,
  reactionScore,
  runtimeLabel,
  sortByDate,
  todayISO,
  ymOf,
} from '../lib/utils'
import { PageHeader } from '../components/Shell'
import { Avatar, EmptyState, Poster, Segmented, Spinner, Stars } from '../components/ui'
import { Icon } from '../components/Icons'

type WatchedRange = 'month' | 'all'

export function WatchedView() {
  const { entries, members, loading, openEntry, navigate } = useApp()
  const [ym, setYm] = useState(() => ymOf(todayISO()))
  const [range, setRange] = useState<WatchedRange>('month')

  const watchedAll = useMemo(() => sortByDate(entries.filter((entry) => entry.status === 'watched'), 'desc'), [entries])
  const stats = monthStats(entries, ym)
  const monthWatched = watchedAll.filter((entry) => entry.date.startsWith(ym))
  const visibleWatched = range === 'all' ? watchedAll : monthWatched
  const watchedGroups = useMemo(() => {
    const groups = new Map<string, typeof watchedAll>()
    for (const entry of visibleWatched) {
      const key = entry.date.slice(0, 7)
      const bucket = groups.get(key)
      if (bucket) bucket.push(entry)
      else groups.set(key, [entry])
    }
    return [...groups.entries()]
  }, [visibleWatched])
  const ratedAll = watchedAll.flatMap((entry) => entry.reactions.filter((reaction) => reaction.rating !== null))
  const averageAll = ratedAll.length
    ? Math.round((ratedAll.reduce((total, reaction) => total + (reaction.rating ?? 0), 0) / ratedAll.length) * 10) / 10
    : null
  const allMinutes = watchedAll.reduce((total, entry) => total + (entry.runtime ?? 0), 0)

  const memberCounts = new Map<string, number>()
  for (const entry of watchedAll) if (entry.added_by) memberCounts.set(entry.added_by.name, (memberCounts.get(entry.added_by.name) ?? 0) + 1)
  const topMember = [...memberCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

  if (loading && entries.length === 0) return <Spinner label="Opening the memory book…" />

  return (
    <div className="view">
      <PageHeader
        eyebrow="The memory book"
        title="Watched"
        subtitle="Every film that made it past the credits, with the reactions you left each other."
        actions={
          <>
            <Segmented
              value={range}
              onChange={setRange}
              options={[
                { value: 'month', label: 'By month' },
                { value: 'all', label: 'All time' },
              ]}
            />
            {range === 'month' && (
              <div className="calendar-nav">
                <button type="button" className="icon-button" onClick={() => setYm(addMonths(ym, -1))} aria-label="Previous month">
                  <Icon name="left" size={16} />
                </button>
                <span className="watching-month">{monthLabel(ym)}</span>
                <button type="button" className="icon-button" onClick={() => setYm(addMonths(ym, 1))} aria-label="Next month">
                  <Icon name="right" size={16} />
                </button>
              </div>
            )}
          </>
        }
      />

      <section className="alltime-strip">
        <div className="stat">
          <span className="stat-label">Films watched</span>
          <strong>{watchedAll.length}</strong>
          <small>all time</small>
        </div>
        <div className="stat">
          <span className="stat-label">Hours together</span>
          <strong>{Math.round(allMinutes / 60)}</strong>
          <small>{allMinutes ? runtimeLabel(allMinutes) : 'nothing yet'}</small>
        </div>
        <div className="stat">
          <span className="stat-label">Average reaction</span>
          <strong>{averageAll ?? '—'}</strong>
          <small>out of 5 stars</small>
        </div>
        <div className="stat">
          <span className="stat-label">Most generous planner</span>
          <strong className="stat-name">{topMember ?? '—'}</strong>
          <small>{topMember ? `${memberCounts.get(topMember)} films added` : 'no films yet'}</small>
        </div>
      </section>

      {range === 'month' && (
        <section className="recap-card">
          <div className="recap-card-head">
            <div>
              <p className="eyebrow">Monthly recap</p>
              <h2>{monthLabel(ym)}</h2>
            </div>
            <span className="recap-stamp">{stats.watched === 0 ? 'A quiet month' : `${stats.watched} film${stats.watched === 1 ? '' : 's'} in the dark`}</span>
          </div>
          <div className="recap-numbers">
            <div>
              <strong>{stats.watched}</strong>
              <span>watched</span>
            </div>
            <div>
              <strong>{stats.scheduled}</strong>
              <span>planned</span>
            </div>
            <div>
              <strong>{stats.avgRating ?? '—'}</strong>
              <span>avg stars</span>
            </div>
            <div>
              <strong>{Math.round(stats.minutes / 60) || 0}</strong>
              <span>hours</span>
            </div>
            <div>
              <strong>{stats.nights}</strong>
              <span>movie nights</span>
            </div>
          </div>
          <p className="recap-line">
            {stats.topGenre ? (
              <>The month leaned <strong>{stats.topGenre.toLowerCase()}</strong>. </>
            ) : (
              <>No genre has claimed the month yet. </>
            )}
            {stats.upcoming > 0 ? `${stats.upcoming} film${stats.upcoming === 1 ? '' : 's'} still waiting on the calendar.` : 'Nothing left on this month’s calendar.'}
          </p>
          <div className="recap-members">
            {members.map((member) => (
              <span key={member.id} className="recap-member">
                <Avatar user={member} size={20} /> {member.name}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="watched-list">
        <div className="result-head">
          <h2 className="rail-title">{range === 'all' ? 'Every film we’ve seen' : `Seen in ${monthLabel(ym)}`}</h2>
          <span className="muted small">{visibleWatched.length} film{visibleWatched.length === 1 ? '' : 's'}</span>
        </div>

        {visibleWatched.length === 0 ? (
          <EmptyState
            icon={<Icon name="eye" size={26} />}
            title={range === 'all' ? 'No films watched yet' : 'No films watched this month'}
            body={
              range === 'all'
                ? 'Once a movie night is over, mark the film as watched and it will land here with your reactions.'
                : watchedAll.length > 0
                  ? 'Nothing in this month — switch to All time to see every film the club has watched.'
                  : 'Once a movie night is over, mark the film as watched and it will land here with your reactions.'
            }
            action={
              range === 'month' && watchedAll.length > 0 ? (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setRange('all')}>
                  <Icon name="eye" size={14} /> Show all time
                </button>
              ) : (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => navigate('/calendar')}>
                  <Icon name="calendar" size={14} /> Open the calendar
                </button>
              )
            }
          />
        ) : (
          <div className="watched-groups">
            {watchedGroups.map(([groupYm, rows]) => (
              <section key={groupYm} className="watched-group">
                {range === 'all' && (
                  <div className="watched-group-head">
                    <h3>{monthLabel(groupYm)}</h3>
                    <span className="muted small">{rows.length} film{rows.length === 1 ? '' : 's'}</span>
                  </div>
                )}
                <ul className="watched-rows">
                  {rows.map((entry) => (
                    <li key={entry.id}>
                      <button type="button" className="watched-row" onClick={() => openEntry(entry.id)}>
                        <span className="watched-poster">
                          <Poster movie={entry} size="w185" />
                        </span>
                        <span className="watched-copy">
                          <span className="watched-top">
                            <strong>{entry.title}</strong>
                            <span className="muted small">{formatLongDate(entry.date)}{entry.time ? ` · ${formatTime(entry.time)}` : ''}</span>
                          </span>
                          <span className="watched-meta">
                            {entry.year ?? 'TBA'}
                            {entry.runtime ? ` · ${runtimeLabel(entry.runtime)}` : ''}
                            {entry.genres[0] ? ` · ${entry.genres[0]}` : ''}
                            {reactionScore(entry.reactions) !== null ? ` · ★ ${reactionScore(entry.reactions)}/5` : ''}
                          </span>
                          {entry.notes && <span className="watched-note">“{entry.notes}”</span>}
                          {entry.reactions.some((reaction) => reaction.note) && (
                            <span className="watched-reactions">
                              {entry.reactions
                                .filter((reaction) => reaction.note)
                                .map((reaction) => (
                                  <span key={reaction.user_id} className="watched-reaction">
                                    <Avatar user={reaction.user} size={18} />
                                    {reaction.note}
                                    {reaction.rating ? <Stars value={reaction.rating} readOnly size={10} /> : null}
                                  </span>
                                ))}
                            </span>
                          )}
                        </span>
                        <span className="watched-date">{formatDay(entry.date, { weekday: false, year: true })}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
