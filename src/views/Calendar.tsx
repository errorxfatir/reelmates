import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import type { Entry } from '../lib/types'
import {
  WEEKDAYS,
  addMonths,
  formatDay,
  formatLongDate,
  formatTime,
  groupByDate,
  isWeekend,
  monthCells,
  monthLabel,
  parseISO,
  todayISO,
  weekCells,
  ymOf,
} from '../lib/utils'
import { Avatar, Backdrop, EmptyState, Modal, Poster, Segmented, Spinner } from '../components/ui'
import { EntryCard, StatusDot } from '../components/MovieCard'
import { Icon } from '../components/Icons'
import { PageHeader } from '../components/Shell'

type CalendarMode = 'month' | 'week' | 'posters'

const MODE_STORAGE = 'reelmates:calendar-mode'

/** Posters leads on a first visit; afterwards each account keeps its choice. */
function storedMode(userId: string): CalendarMode {
  try {
    const saved = window.localStorage.getItem(`${MODE_STORAGE}:${userId}`)
    if (saved === 'month' || saved === 'week' || saved === 'posters') return saved
  } catch {
    /* private browsing */
  }
  return 'posters'
}

export function CalendarView() {
  const { club, entries, picks, loading, openAddMovie, openEntry, applyPayload, toast, members, me } = useApp()
  const today = todayISO()
  const [mode, setMode] = useState<CalendarMode>(() => storedMode(me.id))
  const [ym, setYm] = useState(() => ymOf(today))
  const [weekAnchor, setWeekAnchor] = useState(today)
  const [dayOpen, setDayOpen] = useState<string | null>(null)
  const [dragDate, setDragDate] = useState<string | null>(null)
  const [moving, setMoving] = useState<string | null>(null)
  const [peek, setPeek] = useState<{ date: string; top: number; left: number } | null>(null)
  const dragGuard = useRef(0)

  const byDate = useMemo(() => groupByDate(entries), [entries])
  const monthGrid = monthCells(ym)
  // A trailing sixth week that belongs entirely to the next month is dead
  // space on the poster wall, so trim it when the month fits in five rows.
  const posterCells = monthGrid.slice(35).every((date) => !date.startsWith(ym)) ? monthGrid.slice(0, 35) : monthGrid
  const cells = mode === 'week' ? weekCells(weekAnchor) : monthGrid
  const visible = entries.filter((entry) => (mode === 'week' ? cells.includes(entry.date) : entry.date.startsWith(ym)))
  const pick = picks.find((item) => item.ym === ym)
  const pickEntry = pick ? entries.find((entry) => entry.id === pick.entry_id) ?? null : null
  const dayEntries = dayOpen ? byDate.get(dayOpen) ?? [] : []
  const peekEntries = peek ? byDate.get(peek.date) ?? [] : []

  // The preview is anchored to a cell in the viewport, so it has to disappear
  // whenever the page moves underneath it.
  useEffect(() => {
    if (!peek) return
    const clear = () => setPeek(null)
    window.addEventListener('scroll', clear, true)
    window.addEventListener('resize', clear)
    return () => {
      window.removeEventListener('scroll', clear, true)
      window.removeEventListener('resize', clear)
    }
  }, [peek])

  useEffect(() => {
    try {
      window.localStorage.setItem(`${MODE_STORAGE}:${me.id}`, mode)
    } catch {
      /* private browsing */
    }
  }, [me.id, mode])

  function showPeek(event: React.MouseEvent<HTMLDivElement>, date: string) {
    if (dragDate || moving) return
    const list = byDate.get(date)
    if (!list?.length) return
    const rect = event.currentTarget.getBoundingClientRect()
    const width = 286
    const height = Math.min(330, 66 + Math.min(list.length, 4) * 47)
    const spaceRight = window.innerWidth - rect.right
    const left = spaceRight > width + 24 ? Math.min(rect.right + 12, window.innerWidth - width - 12) : Math.max(12, rect.left - width - 12)
    const top = Math.max(12, Math.min(rect.top + rect.height / 2 - height / 2, window.innerHeight - height - 12))
    setPeek({ date, top, left })
  }

  function shift(direction: number) {
    setPeek(null)
    if (mode === 'week') {
      const date = parseISO(weekAnchor)
      date.setDate(date.getDate() + direction * 7)
      setWeekAnchor(date.toISOString().slice(0, 10))
      setYm(ymOf(date))
    } else {
      const next = addMonths(ym, direction)
      setYm(next)
      setWeekAnchor(`${next}-01`)
    }
  }

  function goToday() {
    setPeek(null)
    setYm(ymOf(today))
    setWeekAnchor(today)
  }

  async function move(entryId: string, date: string) {
    const entry = entries.find((item) => item.id === entryId)
    if (!entry || entry.date === date) return
    setMoving(entryId)
    try {
      const payload = await api.updateEntry(entryId, { date })
      applyPayload(payload)
      toast(`${entry.title} moved to ${formatDay(date)}.`, 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not move that movie.', 'error')
    } finally {
      setMoving(null)
    }
  }

  const label = mode === 'week' ? `${formatDay(cells[0], { weekday: false })} – ${formatDay(cells[6], { year: true })}` : monthLabel(ym)
  const scope = mode === 'week' ? 'this week' : 'this month'
  const hint = mode === 'posters' ? 'the first film of each night leads the wall, drag it to move' : 'drag a movie to reschedule'

  return (
    <div className="view calendar-view">
      <PageHeader
        eyebrow={`${club?.emoji ?? '🎬'} ${club?.name ?? ''}`}
        title={label}
        subtitle={`${visible.length} movie${visible.length === 1 ? '' : 's'} ${scope} · ${hint}${club?.timezone ? ` · times in ${club.timezone}` : ''}`}
        actions={
          <>
            <div className="calendar-nav">
              <button type="button" className="icon-button" onClick={() => shift(-1)} aria-label="Previous">
                <Icon name="left" size={16} />
              </button>
              <button type="button" className="btn btn-quiet btn-small" onClick={goToday}>
                Today
              </button>
              <button type="button" className="icon-button" onClick={() => shift(1)} aria-label="Next">
                <Icon name="right" size={16} />
              </button>
            </div>
            <Segmented
              value={mode}
              onChange={(next) => {
                setPeek(null)
                setMode(next)
              }}
              options={[
                { value: 'month', label: 'Month' },
                { value: 'week', label: 'Week' },
                { value: 'posters', label: 'Posters' },
              ]}
            />
            <button type="button" className="btn btn-primary btn-small" onClick={() => openAddMovie({ date: today })}>
              <Icon name="plus" size={15} /> Add movie
            </button>
          </>
        }
      />

      {pickEntry && pick && (
        <section className="pick-banner compact">
          <div className="pick-art">
            <Backdrop movie={pickEntry} />
          </div>
          <div className="pick-copy">
            <p className="eyebrow">
              <Icon name="crown" size={13} /> Movie of the month · {monthLabel(pick.ym)}
            </p>
            <h2>{pickEntry.title}</h2>
            <p>{formatLongDate(pickEntry.date)}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => openEntry(pickEntry.id)}>
            Open
          </button>
        </section>
      )}

      <div className="calendar-legend">
        <span><StatusDot status="upcoming" /> Upcoming</span>
        <span><StatusDot status="watching" /> Now watching</span>
        <span><StatusDot status="watched" /> Watched</span>
        <span className="calendar-legend-hint"><Icon name="arrow" size={13} /> {mode === 'posters' ? 'Click a night to open it, drag a poster to move' : 'Click a day to add, drag a movie to move'}</span>
      </div>

      {loading && entries.length === 0 ? (
        <Spinner label="Loading the calendar…" />
      ) : mode === 'posters' ? (
          <div className="calendar posters">
            <div className="calendar-weekdays">
              {WEEKDAYS.map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="poster-calendar">
              {posterCells.map((date) => {
                const list = byDate.get(date) ?? []
                const lead = list[0]
                const inMonth = date.startsWith(ym)
                const isToday = date === today
                const dayNumber = parseISO(date).getDate()
                const classes = [
                  'poster-day',
                  inMonth ? '' : 'is-outside',
                  isToday ? 'is-today' : '',
                  lead ? 'has-film' : 'is-empty',
                  !lead && isWeekend(date) ? 'is-weekend' : '',
                  dragDate === date ? 'is-drag' : '',
                ]
                  .filter(Boolean)
                  .join(' ')
                const films = list.map((entry) => entry.title).join(', ')
                return (
                  <button
                    key={date}
                    type="button"
                    draggable={Boolean(lead)}
                    className={classes}
                    onClick={() => {
                      if (Date.now() - dragGuard.current < 300) return
                      setPeek(null)
                      if (lead) setDayOpen(date)
                      else openAddMovie({ date })
                    }}
                    onDragStart={(event) => {
                      if (!lead) return
                      event.dataTransfer.setData('text/plain', lead.id)
                      event.dataTransfer.effectAllowed = 'move'
                      setPeek(null)
                    }}
                    onDragEnd={() => {
                      dragGuard.current = Date.now()
                      setDragDate(null)
                    }}
                    onDragOver={(event) => {
                      event.preventDefault()
                      setDragDate(date)
                    }}
                    onDragLeave={() => setDragDate((current) => (current === date ? null : current))}
                    onDrop={(event) => {
                      event.preventDefault()
                      const id = event.dataTransfer.getData('text/plain')
                      dragGuard.current = Date.now()
                      setDragDate(null)
                      if (id) void move(id, date)
                    }}
                    title={lead ? `${formatLongDate(date)} · ${films} — drag to move ${lead.title}` : `Add a movie on ${formatLongDate(date)}`}
                    aria-label={lead ? `${formatLongDate(date)}: ${films}` : `Add a movie on ${formatLongDate(date)}`}
                  >
                    {lead ? (
                      <>
                        <span className="poster-day-art">
                          <Poster movie={lead} size="w342" />
                        </span>
                        <span className="poster-day-veil" aria-hidden="true" />
                        <span className="poster-day-date">{dayNumber}</span>
                        {list.length > 1 && <span className="poster-day-count">{list.length}</span>}
                        <span className="poster-day-note">
                          <strong>{lead.title}</strong>
                          <small>
                            {lead.time ? formatTime(lead.time) : lead.year ?? 'No time set'}
                            {list.length > 1 ? ` · +${list.length - 1} more` : ''}
                          </small>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="poster-day-date is-plain">{dayNumber}</span>
                        <span className="poster-day-add">
                          <Icon name="plus" size={12} /> Add film
                        </span>
                      </>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
        <div className={mode === 'month' ? 'calendar month' : 'calendar week'}>
          <div className="calendar-weekdays">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="calendar-grid">
            {cells.map((date) => {
              const list = byDate.get(date) ?? []
              const inMonth = date.startsWith(ym)
              const isToday = date === today
              return (
                <div
                  key={date}
                  className={[
                    'day-cell',
                    inMonth ? '' : 'is-outside',
                    isToday ? 'is-today' : '',
                    dragDate === date ? 'is-drag' : '',
                    isWeekend(date) ? 'is-weekend' : '',
                  ].join(' ')}
                  onMouseEnter={(event) => showPeek(event, date)}
                  onMouseLeave={() => setPeek((current) => (current?.date === date ? null : current))}
                  onClick={() => {
                    setPeek(null)
                    openAddMovie({ date })
                  }}
                  onDragOver={(event) => {
                    event.preventDefault()
                    setDragDate(date)
                  }}
                  onDragLeave={() => setDragDate((current) => (current === date ? null : current))}
                  onDrop={(event) => {
                    event.preventDefault()
                    const id = event.dataTransfer.getData('text/plain')
                    setDragDate(null)
                    if (id) void move(id, date)
                  }}
                >
                  <div className="day-head">
                    <span className="day-number">{parseISO(date).getDate()}</span>
                    {isToday && <span className="day-today">Today</span>}
                    {list.length > 0 && <span className="day-count">{list.length}</span>}
                  </div>

                  <div className="day-entries">
                    {list.slice(0, mode === 'month' ? 3 : 8).map((entry) => (
                      <CalendarChip
                        key={entry.id}
                        entry={entry}
                        compact={mode === 'month'}
                        moving={moving === entry.id}
                        onOpen={() => openEntry(entry.id)}
                      />
                    ))}
                    {mode === 'month' && list.length > 3 && (
                      <button
                        type="button"
                        className="day-more"
                        onClick={(event) => {
                          event.stopPropagation()
                          setDayOpen(date)
                        }}
                      >
                        +{list.length - 3} more
                      </button>
                    )}
                    {mode === 'week' && (
                      <button
                        type="button"
                        className="week-add"
                        onClick={(event) => {
                          event.stopPropagation()
                          openAddMovie({ date })
                        }}
                      >
                        <Icon name="plus" size={13} /> Add
                      </button>
                    )}
                  </div>
                  <span className="day-hover-add" aria-hidden="true">
                    <Icon name="plus" size={13} />
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <Modal open={Boolean(dayOpen)} onClose={() => setDayOpen(null)} title={dayOpen ? formatLongDate(dayOpen) : ''} subtitle={`${dayEntries.length} movie${dayEntries.length === 1 ? '' : 's'} planned`} width={620}>
        <div className="day-modal">
          {dayEntries.map((entry) => (
            <EntryCard key={entry.id} entry={entry} onOpen={() => { setDayOpen(null); openEntry(entry.id) }} />
          ))}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              const date = dayOpen
              setDayOpen(null)
              if (date) openAddMovie({ date })
            }}
          >
            <Icon name="plus" size={15} /> Add another movie
          </button>
        </div>
      </Modal>

      {visible.length === 0 && !loading && (
        <EmptyState
          icon={<Icon name="calendar" size={26} />}
          title={mode === 'posters' ? 'A bare poster wall' : mode === 'month' ? 'A quiet month' : 'A quiet week'}
          body={mode === 'posters' ? 'Schedule the first film of the month and the wall starts filling in, one night at a time.' : 'Pick the first film of the month and let the rest fill in around it.'}
          action={
            <button type="button" className="btn btn-primary btn-small" onClick={() => openAddMovie({ date: mode === 'week' ? cells[0] : `${ym}-01` })}>
              <Icon name="plus" size={14} /> Plan a movie night
            </button>
          }
        />
      )}

      {peek && peekEntries.length > 0 && createPortal(
        <div className="day-peek" style={{ top: peek.top, left: peek.left }} role="tooltip">
          <div className="day-peek-head">
            <strong>{formatDay(peek.date, { year: true })}</strong>
            <span>{peekEntries.length} movie{peekEntries.length === 1 ? '' : 's'}</span>
          </div>
          <ul className="day-peek-list">
            {peekEntries.slice(0, 4).map((entry) => (
              <li key={entry.id} className="day-peek-item">
                <span className="day-peek-poster">
                  <Poster movie={entry} size="w92" rounded={false} />
                </span>
                <span className="day-peek-copy">
                  <strong>{entry.title}</strong>
                  <small>{entry.time ? formatTime(entry.time) : entry.year ?? 'No time set'}</small>
                </span>
                <StatusDot status={entry.status} />
              </li>
            ))}
          </ul>
          <div className="day-peek-foot">
            {peekEntries.length > 4 ? `+${peekEntries.length - 4} more that night` : 'Click the day to add another'}
          </div>
        </div>,
        document.body,
      )}

      <div className="calendar-footnote">
        <p>
          {members.length > 0 && 'Every member of this club can add, move and react. '}
          {pickEntry ? `Movie of the month: ${pickEntry.title}.` : 'Nobody has picked a movie of the month yet.'}
        </p>
        {pickEntry && (
          <span className="calendar-picker">
            <Avatar user={pick?.user} size={20} /> picked by {pick?.user.name}
          </span>
        )}
      </div>
    </div>
  )
}

function CalendarChip({ entry, compact, moving, onOpen }: { entry: Entry; compact: boolean; moving: boolean; onOpen: () => void }) {
  function startDrag(event: React.DragEvent) {
    event.dataTransfer.setData('text/plain', entry.id)
    event.dataTransfer.effectAllowed = 'move'
  }

  return (
    <button
      type="button"
      className={`day-entry ${moving ? 'is-moving' : ''}`}
      draggable
      onDragStart={startDrag}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
      title={`${entry.title}${entry.time ? ` · ${formatTime(entry.time)}` : ''} — drag to move`}
    >
      <span className="day-entry-poster">
        <Poster movie={entry} size="w92" rounded={false} />
      </span>
      {!compact && (
        <span className="day-entry-copy">
          <strong>{entry.title}</strong>
          <small>{entry.time ? formatTime(entry.time) : entry.year ?? ''}</small>
        </span>
      )}
      <StatusDot status={entry.status} />
    </button>
  )
}
