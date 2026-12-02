import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import type { Entry, WatchStatus } from '../lib/types'
import { formatLongDate, formatTime, reactionScore, runtimeLabel, STATUS_LABEL } from '../lib/utils'
import { Icon } from './Icons'
import { Avatar, Backdrop, Poster, RatingBadge, Stars } from './ui'
import { Modal } from './ui'

export function MovieDrawer({ entry, onClose }: { entry: Entry | null; onClose: () => void }) {
  const { payload, clubInfo, picks, members, me, applyPayload, toast, route } = useApp()
  const current = payload?.entries.find((item) => item.id === entry?.id) ?? entry

  const [date, setDate] = useState(current?.date ?? '')
  const [time, setTime] = useState(current?.time ?? '')
  const [notes, setNotes] = useState(current?.notes ?? '')
  const [status, setStatus] = useState<WatchStatus>(current?.status ?? 'upcoming')
  const [saving, setSaving] = useState(false)
  const [reacting, setReacting] = useState(false)
  const [rating, setRating] = useState<number | null>(null)
  const [reactionNote, setReactionNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const reactionsRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!current) return
    setDate(current.date)
    setTime(current.time ?? '')
    setNotes(current.notes)
    setStatus(current.status)
    const mine = current.reactions.find((reaction) => reaction.user_id === me.id)
    setRating(mine?.rating ?? null)
    setReactionNote(mine?.note ?? '')
    setConfirming(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, current?.updated_at])

  useEffect(() => {
    if (!current || route.section !== 'reactions') return
    const timer = window.setTimeout(() => {
      reactionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 180)
    return () => window.clearTimeout(timer)
  }, [current?.id, route.section])

  if (!current) return <Modal open={false} onClose={onClose}>{null}</Modal>

  const dirty = date !== current.date || (time || '') !== (current.time ?? '') || notes !== current.notes || status !== current.status
  const picked = picks.find((pick) => pick.ym === current.date.slice(0, 7))
  const isPickOfMonth = picked?.entry_id === current.id
  const average = reactionScore(current.reactions)

  async function save() {
    if (!current) return
    setSaving(true)
    try {
      const next = await api.updateEntry(current.id, { date, time: time || null, notes, status })
      applyPayload(next)
      toast('Movie night updated.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not update the movie night.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function quickWatched() {
    if (!current) return
    setSaving(true)
    try {
      const next = await api.updateEntry(current.id, { status: 'watched' })
      applyPayload(next)
      setStatus('watched')
      toast('Marked as watched. Grab the popcorn.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not update the status.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function postReaction() {
    if (!current) return
    setReacting(true)
    try {
      const next = await api.react(current.id, { rating, note: reactionNote })
      applyPayload(next)
      toast('Reaction saved.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not save your reaction.', 'error')
    } finally {
      setReacting(false)
    }
  }

  async function togglePick() {
    if (!current || !clubInfo) return
    try {
      const ym = current.date.slice(0, 7)
      const next = isPickOfMonth ? await api.clearPick(clubInfo.id, ym) : await api.setPick(clubInfo.id, ym, current.id)
      applyPayload(next)
      toast(isPickOfMonth ? 'Movie of the month cleared.' : 'Chosen as movie of the month.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not update the pick.', 'error')
    }
  }

  async function remove() {
    if (!current) return
    setDeleting(true)
    try {
      const next = await api.deleteEntry(current.id)
      applyPayload(next)
      toast(`${current.title} was removed from the calendar.`, 'info')
      onClose()
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not remove the movie.', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Modal open={Boolean(current)} onClose={onClose} variant="drawer">
      <div className="drawer-hero">
        <Backdrop movie={current} />
        <button type="button" className="icon-button drawer-close" onClick={onClose} aria-label="Close movie details">
          <Icon name="x" size={18} />
        </button>
        {isPickOfMonth && (
          <span className="pick-ribbon">
            <Icon name="crown" size={13} /> Movie of the month
          </span>
        )}
      </div>

      <div className="drawer-body">
        <div className="drawer-top">
          <div className="drawer-poster">
            <Poster movie={current} size="w342" />
          </div>
          <div className="drawer-headline">
            <h2>{current.title}</h2>
            <div className="drawer-meta">
              {current.year && <span>{current.year}</span>}
              {current.runtime ? (
                <>
                  <span className="dot" />
                  <span>{runtimeLabel(current.runtime)}</span>
                </>
              ) : null}
              {current.rating ? (
                <>
                  <span className="dot" />
                  <RatingBadge value={current.rating} />
                  <span className="muted small">TMDB</span>
                </>
              ) : null}
            </div>
            {current.genres.length > 0 && (
              <div className="genre-row">
                {current.genres.slice(0, 4).map((genre) => (
                  <span className="chip chip-plain" key={genre}>
                    {genre}
                  </span>
                ))}
              </div>
            )}
            <p className="drawer-scheduled">
              <Icon name="calendar" size={14} /> {formatLongDate(current.date)}
              {current.time && <> · {formatTime(current.time)}</>}
            </p>
            <span className={`status-pill status-${current.status}`}>
              <i /> {STATUS_LABEL[current.status]}
            </span>
          </div>
        </div>

        <p className="drawer-overview">{current.overview || 'No synopsis for this one yet.'}</p>

        <section className="drawer-section">
          <div className="drawer-section-head">
            <h3>Your plan</h3>
            {average !== null && (
              <span className="drawer-score">
                <Icon name="star" size={12} filled /> {average}/5 average
              </span>
            )}
          </div>
          <div className="field-row">
            <label className="field">
              <span className="field-label">Date</span>
              <input type="date" className="input" value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Time</span>
              <input type="time" className="input" value={time} onChange={(event) => setTime(event.target.value)} />
            </label>
          </div>
          <div className="status-row">
            {(['upcoming', 'watching', 'watched'] as WatchStatus[]).map((option) => (
              <button
                key={option}
                type="button"
                className={`status-choice ${status === option ? `is-active status-${option}` : ''}`}
                onClick={() => setStatus(option)}
              >
                <i /> {STATUS_LABEL[option]}
              </button>
            ))}
          </div>
          <label className="field">
            <span className="field-label">Notes for the two of you</span>
            <textarea
              className="input textarea"
              rows={3}
              value={notes}
              maxLength={1200}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Snacks, seating, the sacred rule about phones…"
            />
          </label>
          <div className="drawer-actions">
            <button type="button" className="btn btn-primary btn-small" onClick={() => void save()} disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {current.status !== 'watched' && (
              <button type="button" className="btn btn-ghost btn-small" onClick={() => void quickWatched()} disabled={saving}>
                <Icon name="check" size={14} /> Mark as watched
              </button>
            )}
          </div>
        </section>

        <section className={`drawer-section ${route.section === 'reactions' ? 'is-deep-linked' : ''}`} ref={reactionsRef}>
          <div className="drawer-section-head">
            <h3>Reactions</h3>
            <span className="muted small">
              {current.reactions.length}/{members.length} shared
            </span>
          </div>
          {current.reactions.length === 0 ? (
            <p className="drawer-empty">No reactions yet. After the credits, leave a rating or a line.</p>
          ) : (
            <ul className="reaction-list">
              {current.reactions.map((reaction) => (
                <li key={reaction.user_id} className="reaction-item">
                  <Avatar user={reaction.user} size={28} />
                  <div className="reaction-copy">
                    <div className="reaction-head">
                      <strong>{reaction.user.name}</strong>
                      {reaction.rating ? <Stars value={reaction.rating} readOnly size={12} /> : null}
                    </div>
                    {reaction.note && <p>{reaction.note}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="reaction-editor">
            <div className="reaction-editor-head">
              <span className="muted small">Your rating</span>
              <Stars value={rating} onChange={setRating} size={18} />
            </div>
            <div className="reaction-editor-row">
              <input
                className="input"
                value={reactionNote}
                maxLength={280}
                onChange={(event) => setReactionNote(event.target.value)}
                placeholder="One line for the memory book…"
              />
              <button type="button" className="btn btn-ghost btn-small" onClick={() => void postReaction()} disabled={reacting}>
                {reacting ? '…' : 'Post'}
              </button>
            </div>
          </div>
        </section>

        <footer className="drawer-foot">
          <div className="drawer-owner">
            {current.added_by && (
              <>
                <Avatar user={current.added_by} size={26} />
                <span>
                  Added by <strong>{current.added_by.name}</strong>
                </span>
              </>
            )}
          </div>
          <div className="drawer-foot-actions">
            <button type="button" className="btn btn-quiet btn-small" onClick={() => void togglePick()}>
              <Icon name="crown" size={14} /> {isPickOfMonth ? 'Clear pick' : 'Movie of the month'}
            </button>
            {confirming ? (
              <span className="confirm-row">
                <button type="button" className="btn btn-danger btn-small" onClick={() => void remove()} disabled={deleting}>
                  {deleting ? 'Removing…' : 'Remove'}
                </button>
                <button type="button" className="btn btn-quiet btn-small" onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className="icon-button" onClick={() => setConfirming(true)} aria-label="Remove movie night">
                <Icon name="trash" size={16} />
              </button>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  )
}
