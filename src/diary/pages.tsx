import { useMemo, useRef, useState } from 'react'
import type { DiaryEntry, DiaryMemo, DiaryPage, MemoColor } from '../lib/types'
import { Icon } from '../components/Icons'
import {
  forgotten,
  milestones,
  monthLabel,
  monthMatrix,
  niceDate,
  onThisDay,
  posterUrl,
  shiftMonth,
  shortDate,
} from './model'

export function RatingStars({ rating, onRate }: { rating: number | null; onRate?: (value: number | null) => void }) {
  const value = rating ?? 0
  return (
    <div className="diary-stars" role={onRate ? 'radiogroup' : 'img'} aria-label={rating ? `${rating} out of 10` : 'Not rated'}>
      {Array.from({ length: 10 }, (_, index) => {
        const star = index + 1
        return (
          <button
            key={star}
            type="button"
            className={`diary-star ${star <= value ? 'is-on' : ''}`}
            aria-label={`${star} out of 10`}
            aria-pressed={star === value}
            disabled={!onRate}
            onClick={(event) => {
              event.stopPropagation()
              onRate?.(value === star ? null : star)
            }}
          >
            <Icon name="star" size={15} />
          </button>
        )
      })}
      <span className="diary-stars-value">{rating ? `${rating}/10` : '—'}</span>
    </div>
  )
}

function PageHead({ kicker, title, aside }: { kicker: string; title: string; aside?: React.ReactNode }) {
  return (
    <header className="paper-head">
      <div>
        <p className="paper-kicker">{kicker}</p>
        <h2 className="hand-title">{title}</h2>
      </div>
      {aside}
    </header>
  )
}

/* ------------------------------------------------------------------ index --- */

interface CalendarPageProps {
  entries: DiaryEntry[]
  month: string
  selected: string
  onMonth: (ym: string) => void
  onSelect: (iso: string) => void
  onOpenEntry: (entry: DiaryEntry) => void
}

export function CalendarPage({ entries, month, selected, onMonth, onSelect, onOpenEntry }: CalendarPageProps) {
  const cells = useMemo(() => monthMatrix(month), [month])
  const counts = useMemo(() => {
    const map = new Map<string, DiaryEntry[]>()
    for (const entry of entries) {
      const list = map.get(entry.date) ?? []
      list.push(entry)
      map.set(entry.date, list)
    }
    return map
  }, [entries])
  const selectedEntries = counts.get(selected) ?? []

  return (
    <div className="paper-body calendar-page">
      <PageHead
        kicker="The calendar"
        title={monthLabel(month)}
        aside={
          <div className="calendar-nav" data-no-swipe>
            <button type="button" aria-label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}>
              <Icon name="left" size={15} />
            </button>
            <button type="button" aria-label="Next month" onClick={() => onMonth(shiftMonth(month, 1))}>
              <Icon name="right" size={15} />
            </button>
          </div>
        }
      />
      <div className="calendar-weekdays" aria-hidden="true">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => (
          <span key={`${day}-${index}`}>{day}</span>
        ))}
      </div>
      <div className="calendar-grid" role="grid" aria-label={`${monthLabel(month)} diary calendar`}>
        {cells.map((cell) => {
          const watched = counts.get(cell.iso) ?? []
          return (
            <button
              key={cell.iso}
              type="button"
              role="gridcell"
              aria-selected={cell.iso === selected}
              aria-label={`${niceDate(cell.iso)}${watched.length ? `, ${watched.length} ${watched.length === 1 ? 'memory' : 'memories'}` : ''}`}
              className={`calendar-day ${cell.inMonth ? '' : 'is-outside'} ${cell.iso === selected ? 'is-selected' : ''} ${watched.length ? 'has-entry' : ''}`}
              onClick={() => onSelect(cell.iso)}
            >
              <span>{cell.day}</span>
              {watched.length > 0 && (
                <i className="calendar-mark" aria-hidden="true">
                  {watched.length > 1 ? watched.length : '•'}
                </i>
              )}
            </button>
          )
        })}
      </div>
      <div className="calendar-foot">
        <span className="ink-note">{entries.length} memories pressed between these pages</span>
      </div>
      {selectedEntries.length > 0 && (
        <div className="calendar-selected">
          {selectedEntries.slice(0, 2).map((entry) => (
            <button key={entry.id} type="button" className="calendar-entry" onClick={() => onOpenEntry(entry)}>
              <span className="calendar-entry-title">{entry.title}</span>
              <span className="calendar-entry-meta">
                {entry.year ?? ''} {entry.rating ? `· ${entry.rating}/10` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface IndexPageProps {
  entries: DiaryEntry[]
  pages: DiaryPage[]
  memos: DiaryMemo[]
  selected: string
  onJumpEntry: (entry: DiaryEntry) => void
  onNewEntry: () => void
  onNewPage: () => void
  onRandom: () => void
  onLooseNotes: () => void
}

export function IndexPage({ entries, pages, memos, selected, onJumpEntry, onNewEntry, onNewPage, onRandom, onLooseNotes }: IndexPageProps) {
  const selectedEntries = entries.filter((entry) => entry.date === selected)
  const today = onThisDay(entries)
  const dusty = forgotten(entries)
  const stamps = milestones(entries)
  const loose = memos.filter((memo) => !memo.entry_id && !memo.page_id)
  const earned = stamps.filter((stamp) => stamp.earned)

  return (
    <div className="paper-body index-page">
      <PageHead kicker={niceDate(selected)} title={selectedEntries.length ? 'That day' : 'A page for today'} />
      {selectedEntries.length > 0 ? (
        <ul className="day-list">
          {selectedEntries.map((entry) => (
            <li key={entry.id}>
              <button type="button" className="day-entry" onClick={() => onJumpEntry(entry)}>
                {posterUrl(entry.poster, 'w200') ? (
                  <img src={posterUrl(entry.poster, 'w200') ?? ''} alt="" loading="lazy" />
                ) : (
                  <span className="day-entry-blank">
                    <Icon name="film" size={14} />
                  </span>
                )}
                <span>
                  <strong>{entry.title}</strong>
                  <small>
                    {entry.year ?? ''} · {entry.rating ? `${entry.rating}/10` : 'unrated'}
                    {entry.mood ? ` · ${entry.mood}` : ''}
                  </small>
                </span>
                <Icon name="right" size={13} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hand-copy index-invite">
          Nothing written for this day yet. Pick a date on the calendar, or press a memory into these pages.
        </p>
      )}

      {today.length > 0 && (
        <section className="index-note">
          <p className="paper-kicker">On this day</p>
          {today.map((entry) => (
            <button key={entry.id} type="button" className="index-note-line" onClick={() => onJumpEntry(entry)}>
              <span className="hand-copy">
                {new Date(`${entry.date}T12:00:00`).getFullYear()} — {entry.title}
              </span>
              <Icon name="right" size={12} />
            </button>
          ))}
        </section>
      )}

      {dusty.length > 0 && (
        <section className="index-note">
          <p className="paper-kicker">Pages gone quiet</p>
          {dusty.map((entry) => (
            <button key={entry.id} type="button" className="index-note-line" onClick={() => onJumpEntry(entry)}>
              <span className="hand-copy">{entry.title}</span>
              <span className="index-note-date">{shortDate(entry.date)}</span>
            </button>
          ))}
        </section>
      )}

      <section className="index-stamps" aria-label="Diary milestones">
        {stamps.map((stamp) => (
          <span key={stamp.key} className={`milestone-stamp ${stamp.earned ? 'is-earned' : ''}`} title={stamp.label}>
            {stamp.label}
          </span>
        ))}
      </section>

      <footer className="index-actions">
        <button type="button" className="ink-button is-primary" onClick={onNewEntry}>
          <Icon name="plus" size={14} /> Press in a memory
        </button>
        <button type="button" className="ink-button" onClick={onNewPage}>
          <Icon name="pencil" size={13} /> Write a page
        </button>
        <button type="button" className="ink-button" onClick={onRandom} disabled={entries.length === 0}>
          <Icon name="shuffle" size={13} /> Random memory
        </button>
        {loose.length > 0 && (
          <button type="button" className="ink-button" onClick={onLooseNotes}>
            <Icon name="pin" size={13} /> {loose.length} loose note{loose.length === 1 ? '' : 's'}
          </button>
        )}
        <span className="index-count">
          {entries.length} film{entries.length === 1 ? '' : 's'} · {pages.length} page{pages.length === 1 ? '' : 's'}
          {earned.length > 0 ? ` · ${earned.length} stamp${earned.length === 1 ? '' : 's'}` : ''}
        </span>
      </footer>
    </div>
  )
}

/* ------------------------------------------------------------------ entry --- */

function Tape({ className = '' }: { className?: string }) {
  return <span className={`tape ${className}`} aria-hidden="true" />
}

export function EntryLeft({ entry }: { entry: DiaryEntry }) {
  const image = posterUrl(entry.poster, 'w500')
  return (
    <div className="paper-body entry-left">
      <div className="polaroid" style={{ transform: `rotate(${entry.poster_rot || 0}deg)` }}>
        <Tape className="tape-top" />
        <div className="polaroid-photo">
          {image ? <img src={image} alt={`${entry.title} poster`} loading="lazy" /> : <div className="polaroid-empty"><Icon name="film" size={30} /></div>}
        </div>
        <p className="polaroid-caption">{entry.title}</p>
        <p className="polaroid-date">{shortDate(entry.date)}</p>
      </div>

      <div className="entry-meta">
        <p className="paper-kicker">Watched {entry.year ?? ''}</p>
        <h2 className="hand-title entry-title">{entry.title}</h2>
        <RatingStars rating={entry.rating} />
        {entry.mood && <span className="mood-tag">{entry.mood}</span>}
        <div className="entry-genres">
          {entry.genres.slice(0, 3).map((genre) => (
            <span key={genre}>{genre}</span>
          ))}
          {entry.runtime ? <span>{entry.runtime} min</span> : null}
        </div>
        {entry.tags.length > 0 && (
          <p className="entry-tags">
            {entry.tags.map((tag) => (
              <span key={tag}>#{tag}</span>
            ))}
          </p>
        )}
      </div>
    </div>
  )
}

export interface MemoLayerProps {
  memos: DiaryMemo[]
  onBody: (id: string, body: string) => void
  onMove: (id: string, x: number, y: number) => void
  onColor: (id: string, color: MemoColor) => void
  onPin: (id: string, pinned: boolean) => void
  onDelete: (id: string) => void
  onPaint: (id: string) => void
}

export function MemoLayer({ memos, onBody, onMove, onColor, onPin, onDelete, onPaint }: MemoLayerProps) {
  if (memos.length === 0) return null
  return (
    <div className="memo-layer">
      {memos.map((memo) => (
        <StickyNote
          key={memo.id}
          memo={memo}
          onBody={onBody}
          onMove={onMove}
          onColor={onColor}
          onPin={onPin}
          onDelete={onDelete}
          onPaint={onPaint}
        />
      ))}
    </div>
  )
}

function StickyNote({
  memo,
  onBody,
  onMove,
  onColor,
  onPin,
  onDelete,
  onPaint,
}: {
  memo: DiaryMemo
  onBody: (id: string, body: string) => void
  onMove: (id: string, x: number, y: number) => void
  onColor: (id: string, color: MemoColor) => void
  onPin: (id: string, pinned: boolean) => void
  onDelete: (id: string) => void
  onPaint: (id: string) => void
}) {
  const [active, setActive] = useState(false)
  const drag = useRef<{ startX: number; startY: number; x: number; y: number; moved: boolean } | null>(null)
  const tilt = useMemo(() => (memo.id.charCodeAt(memo.id.length - 1) % 7) - 3, [memo.id])
  const colors: MemoColor[] = ['cream', 'yellow', 'pink', 'green']

  const down = (event: React.PointerEvent<HTMLDivElement>) => {
    if (memo.pinned) return
    const target = event.target as HTMLElement
    if (target.closest('textarea, button')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startX: event.clientX, startY: event.clientY, x: memo.x, y: memo.y, moved: false }
    setActive(true)
  }

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current
    if (!state) return
    const layer = event.currentTarget.closest('.memo-layer') as HTMLElement | null
    const rect = layer?.getBoundingClientRect()
    if (!rect) return
    const dx = ((event.clientX - state.startX) / rect.width) * 100
    const dy = ((event.clientY - state.startY) / rect.height) * 100
    if (Math.abs(dx) + Math.abs(dy) > 0.6) state.moved = true
    onMove(memo.id, Math.max(0, Math.min(78, state.x + dx)), Math.max(0, Math.min(72, state.y + dy)))
  }

  const up = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.moved) onPaint(memo.id)
    drag.current = null
    setActive(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return (
    <div
      className={`sticky-note memo-${memo.color} ${active ? 'is-active' : ''} ${memo.pinned ? 'is-pinned' : ''}`}
      style={{
        left: `${memo.x}%`,
        top: `${memo.y}%`,
        transform: active ? 'rotate(0deg) scale(1.04)' : `rotate(${memo.pinned ? 0 : tilt}deg)`,
      }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      data-no-swipe
    >
      <span className="memo-pin" aria-hidden="true" />
      <textarea
        value={memo.body}
        placeholder="A thought to keep…"
        aria-label="Sticky note"
        rows={3}
        onFocus={() => setActive(true)}
        onBlur={(event) => {
          setActive(false)
          if (event.currentTarget.value !== memo.body) onBody(memo.id, event.currentTarget.value)
        }}
        onChange={(event) => onBody(memo.id, event.currentTarget.value)}
      />
      <div className="memo-tools">
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            className={`memo-swatch memo-${color} ${memo.color === color ? 'is-current' : ''}`}
            aria-label={`Make note ${color}`}
            onClick={() => onColor(memo.id, color)}
          />
        ))}
        <button type="button" aria-label={memo.pinned ? 'Unpin note' : 'Pin note'} onClick={() => onPin(memo.id, !memo.pinned)}>
          <Icon name="pin" size={11} />
        </button>
        <button type="button" aria-label="Delete note" onClick={() => onDelete(memo.id)}>
          <Icon name="trash" size={11} />
        </button>
      </div>
    </div>
  )
}

export function EntryRight({
  entry,
  memos,
  onEdit,
  onAddMemo,
  memo,
}: {
  entry: DiaryEntry
  memos: DiaryMemo[]
  onEdit: () => void
  onAddMemo: () => void
  memo: Omit<MemoLayerProps, 'memos'>
}) {
  return (
    <div className="paper-body entry-right">
      <PageHead
        kicker={niceDate(entry.date)}
        title="What it left behind"
        aside={
          <button type="button" className="paper-icon-button" onClick={onEdit} aria-label="Edit this memory" data-no-swipe>
            <Icon name="pencil" size={14} />
          </button>
        }
      />
      <div className="ruled-writing entry-thoughts">
        {entry.thoughts ? <p>{entry.thoughts}</p> : <p className="ink-empty">Nothing written yet. The page is waiting.</p>}
      </div>
      {entry.quote && (
        <blockquote className="entry-quote">
          <Icon name="quote" size={13} />
          <p>{entry.quote}</p>
        </blockquote>
      )}
      {entry.memory && (
        <div className="entry-memory">
          <p className="paper-kicker">Movie night</p>
          <p className="hand-copy">{entry.memory}</p>
        </div>
      )}
      <div className="memo-zone">
        <MemoLayer memos={memos} {...memo} />
      </div>
      <div className="page-actions">
        <button type="button" className="ink-button" onClick={onAddMemo} data-no-swipe>
          <Icon name="plus" size={12} /> Tuck in a note
        </button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------- page --- */

export function FreePageLeft({ page }: { page: DiaryPage }) {
  const image = posterUrl(page.image, 'w500')
  return (
    <div className="paper-body free-left">
      {image ? (
        <div className="polaroid is-square">
          <Tape />
          <div className="polaroid-photo">
            <img src={image} alt="" loading="lazy" />
          </div>
          <p className="polaroid-caption">{page.title}</p>
        </div>
      ) : (
        <div className="free-decoration" aria-hidden="true">
          <span className="free-reel">
            <Icon name="film" size={40} />
          </span>
          <span className="free-scribble">a page of my own</span>
        </div>
      )}
      <div className="free-meta">
        <p className="paper-kicker">{shortDate(page.date)}</p>
        <h2 className="hand-title free-title">{page.title}</h2>
        {page.tags.length > 0 && (
          <p className="entry-tags">
            {page.tags.map((tag) => (
              <span key={tag}>#{tag}</span>
            ))}
          </p>
        )}
      </div>
    </div>
  )
}

export function FreePageRight({
  page,
  memos,
  onEdit,
  onAddMemo,
  memo,
}: {
  page: DiaryPage
  memos: DiaryMemo[]
  onEdit: () => void
  onAddMemo: () => void
  memo: Omit<MemoLayerProps, 'memos'>
}) {
  return (
    <div className="paper-body free-right">
      <PageHead
        kicker="From my own hand"
        title={page.title}
        aside={
          <button type="button" className="paper-icon-button" onClick={onEdit} aria-label="Edit this page" data-no-swipe>
            <Icon name="pencil" size={14} />
          </button>
        }
      />
      <div className="ruled-writing free-body">
        {page.body ? <p>{page.body}</p> : <p className="ink-empty">A blank page. Tap the pencil to write.</p>}
      </div>
      <div className="memo-zone">
        <MemoLayer memos={memos} {...memo} />
      </div>
      <div className="page-actions">
        <button type="button" className="ink-button" onClick={onAddMemo} data-no-swipe>
          <Icon name="plus" size={12} /> Tuck in a note
        </button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ notes --- */

export function LooseNotesPage({
  memos,
  onAdd,
  memo,
}: {
  memos: DiaryMemo[]
  onAdd: () => void
  memo: Omit<MemoLayerProps, 'memos'>
}) {
  return (
    <div className="paper-body loose-notes-page">
      <PageHead
        kicker="Loose papers"
        title="Notes I didn't want to lose"
        aside={
          <button type="button" className="paper-icon-button" onClick={onAdd} aria-label="Add a loose note" data-no-swipe>
            <Icon name="plus" size={14} />
          </button>
        }
      />
      {memos.length === 0 ? (
        <p className="hand-copy ink-empty">Nothing tucked in here yet.</p>
      ) : (
        <div className="loose-grid">
          {memos.map((memo) => (
            <div key={memo.id} className={`loose-note memo-${memo.color}`}>
              <Icon name="pin" size={11} />
              <p className="hand-copy">{memo.body || 'An empty scrap of paper.'}</p>
            </div>
          ))}
        </div>
      )}
      <p className="ink-note loose-hint">Little thoughts that don't belong to any one film.</p>
    </div>
  )
}
