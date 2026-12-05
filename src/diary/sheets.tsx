import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api'
import type { DiaryEntry, DiaryPage, DiarySettings, DiaryLeather, DiaryPaper, DiaryFont, DiaryRibbon, Movie } from '../lib/types'
import { Icon } from '../components/Icons'
import { niceDate, posterUrl, todayISO } from './model'
import { LEATHER, PALETTE_NAMES, PAPER, RIBBON, RIBBON_NAMES, leatherTexture } from './textures'
import { RatingStars } from './pages'

export const MOODS = ['Inspired', 'Happy', 'Sad', 'Mind-blown', 'Nostalgic', 'Cozy', 'Tense', 'Hopeful', 'Melancholy', 'Excited']

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

const saveLabel = (status: SaveStatus) =>
  status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : status === 'error' ? 'Could not save' : ''

/* ------------------------------------------------------------------ entry --- */

export function NewEntryFlow({
  onClose,
  onCreate,
}: {
  onClose: () => void
  onCreate: (input: {
    movie: Movie
    date: string
    rating: number | null
    mood: string
    thoughts: string
    quote: string
    memory: string
    tags: string[]
    poster_rot: number
  }) => Promise<void>
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Movie[]>([])
  const [searching, setSearching] = useState(false)
  const [movie, setMovie] = useState<Movie | null>(null)
  const [date, setDate] = useState(todayISO())
  const [rating, setRating] = useState<number | null>(null)
  const [mood, setMood] = useState('')
  const [thoughts, setThoughts] = useState('')
  const [quote, setQuote] = useState('')
  const [memory, setMemory] = useState('')
  const [tags, setTags] = useState('')
  const [rot, setRot] = useState(-2)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) {
      setResults([])
      return
    }
    setSearching(true)
    const timer = window.setTimeout(() => {
      api
        .searchMovies(term)
        .then((data) => {
          setResults(data.items.filter((item) => item.media_type !== 'tv').slice(0, 12))
          setError('')
        })
        .catch(() => setError('The film index could not be reached. Try again in a moment.'))
        .finally(() => setSearching(false))
    }, 380)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const tagList = useMemo(
    () =>
      tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 6),
    [tags],
  )

  const submit = async () => {
    if (!movie) return
    setBusy(true)
    setError('')
    try {
      await onCreate({
        movie,
        date,
        rating,
        mood,
        thoughts,
        quote,
        memory,
        tags: tagList,
        poster_rot: rot,
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That page refused to be written. Try again.')
      setBusy(false)
    }
  }

  return (
    <div className="diary-sheet-backdrop" role="dialog" aria-modal="true" aria-label="A new memory">
      <div className="diary-sheet new-entry">
        <header className="sheet-head">
          <div>
            <p className="paper-kicker">A new memory</p>
            <h2 className="hand-title">{step === 0 ? 'Which film?' : step === 1 ? 'What did it leave?' : 'Press it into the diary'}</h2>
          </div>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Close">
            <Icon name="x" size={18} />
          </button>
        </header>

        <div className="sheet-steps" aria-hidden="true">
          {['Choose', 'Write', 'Place'].map((label, index) => (
            <span key={label} className={index === step ? 'is-current' : index < step ? 'is-done' : ''}>
              <i>{index < step ? '✓' : index + 1}</i>
              {label}
            </span>
          ))}
        </div>

        {step === 0 && (
          <div className="sheet-scroll">
            <label className="search-line">
              <Icon name="search" size={16} />
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search a film…"
                aria-label="Search a film"
              />
              {searching && <span className="search-spinner" aria-hidden="true" />}
            </label>
            {error && <p className="sheet-error">{error}</p>}
            {results.length === 0 && query.trim().length < 2 && (
              <p className="hand-copy sheet-hint">Every memory starts with a title. Search the film you watched.</p>
            )}
            {results.length === 0 && query.trim().length >= 2 && !searching && !error && (
              <p className="hand-copy sheet-hint">Nothing came back for that. Try another spelling.</p>
            )}
            <div className="poster-results">
              {results.map((item) => (
                <button
                  key={`${item.movie_id}-${item.title}`}
                  type="button"
                  className={`poster-result ${movie?.movie_id === item.movie_id ? 'is-picked' : ''}`}
                  onClick={() => {
                    setMovie(item)
                    setStep(1)
                  }}
                >
                  <span className="poster-result-img">
                    {posterUrl(item.poster, 'w342') ? (
                      <img src={posterUrl(item.poster, 'w342') ?? ''} alt="" loading="lazy" />
                    ) : (
                      <Icon name="film" size={22} />
                    )}
                  </span>
                  <strong>{item.title}</strong>
                  <small>
                    {item.year ?? '—'}
                    {item.genres[0] ? ` · ${item.genres[0]}` : ''}
                  </small>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 1 && movie && (
          <div className="sheet-scroll">
            <div className="sheet-movie">
              {posterUrl(movie.poster, 'w200') && <img src={posterUrl(movie.poster, 'w200') ?? ''} alt="" />}
              <div>
                <strong>{movie.title}</strong>
                <small>
                  {movie.year ?? ''} · {movie.genres.slice(0, 2).join(', ')}
                </small>
                <button type="button" className="text-link" onClick={() => setStep(0)}>
                  change film
                </button>
              </div>
            </div>

            <div className="write-grid">
              <label className="field">
                <span>The day I watched it</span>
                <input type="date" value={date} max={todayISO()} onChange={(event) => setDate(event.target.value)} />
              </label>
              <div className="field">
                <span>How much did it stay with you?</span>
                <RatingStars rating={rating} onRate={setRating} />
              </div>
            </div>

            <div className="field">
              <span>How did it feel?</span>
              <div className="mood-chips">
                {MOODS.map((item) => (
                  <button key={item} type="button" className={mood === item ? 'is-on' : ''} onClick={() => setMood(mood === item ? '' : item)}>
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span>My thoughts</span>
              <textarea
                rows={5}
                value={thoughts}
                onChange={(event) => setThoughts(event.target.value)}
                placeholder="Write it the way you'd tell a friend…"
              />
            </label>

            <div className="write-grid">
              <label className="field">
                <span>A line I keep hearing</span>
                <input value={quote} onChange={(event) => setQuote(event.target.value)} placeholder="Optional quote" />
              </label>
              <label className="field">
                <span>That night</span>
                <input value={memory} onChange={(event) => setMemory(event.target.value)} placeholder="Who was there, the sofa, the rain…" />
              </label>
            </div>

            <label className="field">
              <span>Tags</span>
              <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="comfort film, dad, first watch (comma separated)" />
            </label>
          </div>
        )}

        {step === 2 && movie && (
          <div className="sheet-scroll place-step">
            <div className="place-preview">
              <div className="place-page">
                <div className="place-polaroid" style={{ transform: `rotate(${rot}deg)` }}>
                  {posterUrl(movie.poster, 'w342') ? <img src={posterUrl(movie.poster, 'w342') ?? ''} alt="" /> : <Icon name="film" size={30} />}
                  <span>{movie.title}</span>
                </div>
                <div className="place-writing">
                  <p className="place-date">{niceDate(date)}</p>
                  <RatingStars rating={rating} />
                  {mood && <span className="mood-tag">{mood}</span>}
                  <p>{thoughts || 'Your thoughts will be written here, in your own hand.'}</p>
                </div>
              </div>
            </div>
            <label className="field tilt-field">
              <span>How should the photograph sit?</span>
              <input type="range" min={-8} max={8} value={rot} onChange={(event) => setRot(Number(event.target.value))} />
              <small className="ink-note">A little crooked is how real photographs land.</small>
            </label>
            {error && <p className="sheet-error">{error}</p>}
          </div>
        )}

        <footer className="sheet-foot">
          <button type="button" className="sheet-secondary" onClick={() => (step === 0 ? onClose() : setStep((step - 1) as 0 | 1 | 2))}>
            {step === 0 ? 'Leave it for now' : 'Back'}
          </button>
          {movie && step > 0 && (
            <button type="button" className="sheet-primary" disabled={busy} onClick={() => (step === 1 ? setStep(2) : void submit())}>
              {busy ? 'Pressing it in…' : step === 1 ? 'Place the memory' : 'Save this memory'}
              <Icon name="right" size={15} />
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- writing --- */

export function WritingSheet({
  entry,
  page,
  status,
  onPatchEntry,
  onPatchPage,
  onAddMemo,
  onClose,
  onDelete,
}: {
  entry: DiaryEntry | null
  page: DiaryPage | null
  status: SaveStatus
  onPatchEntry: (patch: Partial<DiaryEntry>) => void
  onPatchPage: (patch: Partial<DiaryPage>) => void
  onAddMemo: () => void
  onClose: () => void
  onDelete: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const timer = window.setTimeout(() => textRef.current?.focus(), 420)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.clearTimeout(timer)
    }
  }, [onClose])

  const title = entry ? entry.title : page?.title ?? 'Untitled page'
  const date = entry ? entry.date : page?.date ?? todayISO()

  return (
    <div className="writing-room" role="dialog" aria-modal="true" aria-label={`Writing ${title}`}>
      <div className="writing-sheet">
        <div className="writing-margin" aria-hidden="true" />
        <header className="writing-head">
          <div>
            <p className="paper-kicker">{entry ? 'A memory' : 'A page of my own'}</p>
            <h2 className="hand-title writing-title">{title}</h2>
            <p className="writing-date">{niceDate(date)}</p>
          </div>
          <div className="writing-tools">
            <span className={`save-status is-${status}`}>{saveLabel(status)}</span>
            <button type="button" className="ink-button" onClick={onAddMemo} data-no-swipe>
              <Icon name="plus" size={12} /> Note
            </button>
            <button type="button" className="ink-button is-primary" onClick={onClose}>
              <Icon name="check" size={13} /> Done
            </button>
          </div>
        </header>

        <div className="writing-fields">
          <label className="writing-field">
            <span>The date</span>
            <input
              type="date"
              value={date}
              onChange={(event) => {
                if (entry) onPatchEntry({ date: event.target.value })
                else if (page) onPatchPage({ date: event.target.value })
              }}
            />
          </label>
          {entry ? (
            <>
              <div className="writing-field">
                <span>Rating</span>
                <RatingStars rating={entry.rating} onRate={(rating) => onPatchEntry({ rating })} />
              </div>
              <label className="writing-field">
                <span>Mood</span>
                <select value={entry.mood} onChange={(event) => onPatchEntry({ mood: event.target.value })}>
                  <option value="">—</option>
                  {MOODS.map((mood) => (
                    <option key={mood} value={mood}>
                      {mood}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <label className="writing-field writing-field-wide">
              <span>Title</span>
              <input
                value={page?.title ?? ''}
                placeholder="Give this page a name"
                onChange={(event) => onPatchPage({ title: event.target.value })}
              />
            </label>
          )}
        </div>

        <textarea
          ref={textRef}
          className="writing-paper"
          value={entry ? entry.thoughts : page?.body ?? ''}
          placeholder={entry ? 'What did this film leave behind?' : 'Write freely…'}
          onChange={(event) => {
            if (entry) onPatchEntry({ thoughts: event.target.value })
            else onPatchPage({ body: event.target.value })
          }}
        />

        {entry ? (
          <div className="writing-extra">
            <label className="writing-field">
              <span>A line I keep hearing</span>
              <input value={entry.quote} onChange={(event) => onPatchEntry({ quote: event.target.value })} placeholder="A quote from the film" />
            </label>
            <label className="writing-field">
              <span>That night</span>
              <input value={entry.memory} onChange={(event) => onPatchEntry({ memory: event.target.value })} placeholder="The room, the people, the feeling" />
            </label>
            <label className="writing-field">
              <span>Tags</span>
              <input
                value={entry.tags.join(', ')}
                onChange={(event) =>
                  onPatchEntry({
                    tags: event.target.value
                      .split(',')
                      .map((tag) => tag.trim().replace(/^#/, ''))
                      .filter(Boolean)
                      .slice(0, 8),
                  })
                }
                placeholder="comfort film, first watch"
              />
            </label>
          </div>
        ) : (
          <div className="writing-extra">
            <label className="writing-field">
              <span>A photograph (URL or TMDB poster path)</span>
              <input value={page?.image ?? ''} onChange={(event) => onPatchPage({ image: event.target.value || null })} placeholder="https://…" />
            </label>
            <label className="writing-field">
              <span>Tags</span>
              <input
                value={page?.tags.join(', ') ?? ''}
                onChange={(event) =>
                  onPatchPage({
                    tags: event.target.value
                      .split(',')
                      .map((tag) => tag.trim().replace(/^#/, ''))
                      .filter(Boolean)
                      .slice(0, 8),
                  })
                }
                placeholder="movie night, letter to myself"
              />
            </label>
          </div>
        )}

        <footer className="writing-foot">
          <div className="writing-delete">
            {confirming ? (
              <>
                <span>Tear this page out?</span>
                <button type="button" className="text-link is-danger" onClick={onDelete}>
                  Tear it out
                </button>
                <button type="button" className="text-link" onClick={() => setConfirming(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <button type="button" className="text-link" onClick={() => setConfirming(true)}>
                {entry ? 'Remove this memory' : 'Tear out this page'}
              </button>
            )}
          </div>
          <span className="ink-note">Written in your own hand · saved as you go</span>
        </footer>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- settings --- */

const LEATHERS: DiaryLeather[] = ['brown', 'black', 'burgundy', 'green']
const RIBBONS: DiaryRibbon[] = ['crimson', 'gold', 'emerald', 'navy']
const PAPERS: DiaryPaper[] = ['cream', 'ivory', 'aged']
const FONTS: DiaryFont[] = ['caveat', 'kalam']

export function SettingsSheet({
  settings,
  status,
  calm,
  onCalm,
  onPatch,
  onClose,
}: {
  settings: DiarySettings
  status: SaveStatus
  calm: boolean
  onCalm: (value: boolean) => void
  onPatch: (patch: Partial<DiarySettings>) => void
  onClose: () => void
}) {
  return (
    <div className="diary-sheet-backdrop settings-backdrop" role="dialog" aria-modal="true" aria-label="Journal settings">
      <div className="diary-sheet settings-sheet">
        <header className="sheet-head">
          <div>
            <p className="paper-kicker">Your journal</p>
            <h2 className="hand-title">Make it yours</h2>
          </div>
          <div className="sheet-head-right">
            <span className={`save-status is-${status}`}>{saveLabel(status)}</span>
            <button type="button" className="sheet-close" onClick={onClose} aria-label="Close settings">
              <Icon name="x" size={18} />
            </button>
          </div>
        </header>

        <div className="sheet-scroll">
          <div className="settings-block">
            <label className="field">
              <span>Cover title</span>
              <input maxLength={48} value={settings.coverTitle} onChange={(event) => onPatch({ coverTitle: event.target.value })} />
            </label>
            <label className="field">
              <span>Inscription</span>
              <input
                maxLength={80}
                value={settings.inscription}
                onChange={(event) => onPatch({ inscription: event.target.value })}
                placeholder="Memories worth keeping."
              />
            </label>
          </div>

          <div className="settings-block">
            <p className="field-label">Leather</p>
            <div className="swatch-row">
              {LEATHERS.map((leather) => (
                <button
                  key={leather}
                  type="button"
                  className={`leather-swatch ${settings.leather === leather ? 'is-on' : ''}`}
                  onClick={() => onPatch({ leather })}
                  title={PALETTE_NAMES[leather]}
                  aria-label={PALETTE_NAMES[leather]}
                >
                  <span style={{ backgroundImage: `url(${(leatherTexture(leather).image as HTMLCanvasElement).toDataURL()})` }} />
                  {PALETTE_NAMES[leather]}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-block">
            <p className="field-label">Ribbon</p>
            <div className="swatch-row is-small">
              {RIBBONS.map((ribbon) => (
                <button
                  key={ribbon}
                  type="button"
                  className={`color-swatch ${settings.ribbon === ribbon ? 'is-on' : ''}`}
                  style={{ background: RIBBON_NAMES[ribbon] ? RIBBON[ribbon] : '#8f1d24' }}
                  onClick={() => onPatch({ ribbon })}
                  aria-label={RIBBON_NAMES[ribbon]}
                  title={RIBBON_NAMES[ribbon]}
                />
              ))}
            </div>
          </div>

          <div className="settings-block">
            <p className="field-label">Paper</p>
            <div className="swatch-row">
              {PAPERS.map((paper) => (
                <button
                  key={paper}
                  type="button"
                  className={`paper-swatch ${settings.paper === paper ? 'is-on' : ''}`}
                  onClick={() => onPatch({ paper })}
                  style={{ background: PAPER[paper].base }}
                >
                  {paper}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-block">
            <p className="field-label">Handwriting</p>
            <div className="swatch-row">
              {FONTS.map((font) => (
                <button
                  key={font}
                  type="button"
                  className={`font-swatch font-${font} ${settings.font === font ? 'is-on' : ''}`}
                  onClick={() => onPatch({ font })}
                >
                  {font === 'caveat' ? 'Caveat' : 'Kalam'}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-block">
            <div className="settings-toggle">
              <div>
                <p className="field-label">Sound</p>
                <small className="ink-note">Paper, leather and a pencil. Never anything loud.</small>
              </div>
              <button
                type="button"
                className={`diary-switch ${settings.sound ? 'is-on' : ''}`}
                role="switch"
                aria-checked={settings.sound}
                onClick={() => onPatch({ sound: !settings.sound })}
              >
                <span />
              </button>
            </div>
            <label className="field volume-field">
              <span>Volume</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.volume}
                onChange={(event) => onPatch({ volume: Number(event.target.value) })}
              />
            </label>
            <div className="settings-toggle">
              <div>
                <p className="field-label">Calm motion</p>
                <small className="ink-note">Turns off the page sweep and parallax. The book stays still.</small>
              </div>
              <button
                type="button"
                className={`diary-switch ${calm ? 'is-on' : ''}`}
                role="switch"
                aria-checked={calm}
                onClick={() => onCalm(!calm)}
              >
                <span />
              </button>
            </div>
          </div>

          <div className="settings-block">
            <p className="paper-kicker">A note on privacy</p>
            <p className="ink-note">
              Every page here belongs only to you. Club members never see your diary unless you choose to share a page.
            </p>
          </div>

          <div className="settings-preview" aria-hidden="true">
            <div className="settings-preview-cover" style={{ background: LEATHER[settings.leather].base }}>
              <span>{settings.coverTitle}</span>
              <i style={{ background: RIBBON[settings.ribbon] }} />
            </div>
            <div className="settings-preview-page" style={{ background: PAPER[settings.paper].base }}>
              <span className={`font-${settings.font}`}>Tonight I watched…</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

