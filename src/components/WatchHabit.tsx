import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import type { HabitPayload } from '../lib/types'

const WEEKS = 53

function shiftDay(key: string, days: number) {
  const date = new Date(key + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function dateLabel(key: string) {
  return new Date(key + 'T00:00:00Z').toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function monthLabel(key: string) {
  return new Date(key + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' })
}

function level(count: number) {
  if (count <= 0) return 0
  return Math.min(4, count)
}

export function WatchHabit() {
  const [data, setData] = useState<HabitPayload | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    api
      .habits()
      .then((next) => {
        if (alive) setData(next)
      })
      .catch(() => {
        if (alive) setError(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const weeks = useMemo(() => {
    if (!data) return []
    return Array.from({ length: WEEKS }, (_, week) =>
      Array.from({ length: 7 }, (_, day) => shiftDay(data.from, week * 7 + day)),
    )
  }, [data])

  const counts = useMemo(() => new Map((data?.days ?? []).map((day) => [day.date, day.count])), [data])

  const months = useMemo(() => {
    const labels: { key: string; label: string; column: number }[] = []
    weeks.forEach((week, column) => {
      const first = week.find((day) => day.endsWith('-01'))
      if (first) labels.push({ key: first, label: monthLabel(first), column: column + 1 })
    })
    return labels
  }, [weeks])

  const activeWeeks = useMemo(
    () => weeks.filter((week) => week.some((day) => (counts.get(day) ?? 0) > 0)).length,
    [weeks, counts],
  )

  if (error) {
    return (
      <section className="panel habit-panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Your cinema habit</p>
            <h2 className="section-title">The last 12 months</h2>
          </div>
        </div>
        <p className="panel-note">The habit graph could not load right now. Reload the page to try again.</p>
      </section>
    )
  }

  if (!data) {
    return (
      <section className="panel habit-panel" aria-busy="true">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Your cinema habit</p>
            <h2 className="section-title">The last 12 months</h2>
          </div>
        </div>
        <p className="habit-loading"><span className="spinner spinner-inline" /> Counting the nights in the dark…</p>
      </section>
    )
  }

  return (
    <section className="panel habit-panel">
      <div className="habit-head">
        <div>
          <p className="eyebrow">Your cinema habit</p>
          <h2 className="section-title">The last 12 months</h2>
          <p className="habit-sub">Every square is a night one of your clubs watched a film.</p>
        </div>
        <div className="habit-total">
          <strong>{data.total}</strong>
          <span>movie night{data.total === 1 ? '' : 's'}</span>
        </div>
      </div>

      <div className="habit-stats">
        <div>
          <strong>{data.current_streak}</strong>
          <span>night streak</span>
        </div>
        <div>
          <strong>{data.longest_streak}</strong>
          <span>best streak</span>
        </div>
        <div>
          <strong>{data.active_days}</strong>
          <span>active nights</span>
        </div>
        <div>
          <strong>{activeWeeks}</strong>
          <span>active weeks</span>
        </div>
      </div>

      <div className="habit-calendar">
        <div className="habit-months" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${WEEKS}, 11px)` }}>
          {months.map((month) => (
            <span key={month.key} style={{ gridColumn: month.column }}>{month.label}</span>
          ))}
        </div>
        <div
          className="habit-weeks"
          role="img"
          aria-label={`${data.total} movie nights across ${data.active_days} active nights in the last 12 months`}
        >
          {weeks.map((week) => (
            <div className="habit-week" key={week[0]}>
              {week.map((day) => {
                const count = counts.get(day) ?? 0
                const future = day > data.today
                return (
                  <span
                    key={day}
                    className={`habit-cell level-${level(count)}${future ? ' is-future' : ''}`}
                    title={future ? undefined : `${dateLabel(day)} · ${count} movie night${count === 1 ? '' : 's'}`}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="habit-foot">
        <span>{data.total ? 'Keep the projector warm.' : 'Your first watched night will start the graph.'}</span>
        <span className="habit-legend" aria-label="Activity scale">
          Less
          {[0, 1, 2, 3, 4].map((value) => <i key={value} className={`habit-cell level-${value}`} />)}
          More
        </span>
      </div>
    </section>
  )
}
