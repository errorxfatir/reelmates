import { useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import { useCinema } from '../lib/cinema-context'
import { useCinemaMedia } from '../lib/cinema-media'
import type { CinemaSession, Movie } from '../lib/types'
import { runtimeLabel } from '../lib/utils'
import { PageHeader } from '../components/Shell'
import { Avatar, AvatarStack, Modal, Poster, RatingBadge, Segmented, Spinner } from '../components/ui'
import { CinemaPlayer } from '../components/CinemaPlayer'
import { CinemaChat } from '../components/CinemaChat'
import { Icon } from '../components/Icons'

export function CinemaView() {
  const { club, members, me, features, navigate, loading, route } = useApp()
  const { snapshot, session, loading: cinemaLoading, viewers, create, control, takeover, floating, connected } = useCinema()
  const media = useCinemaMedia()
  const [entered, setEntered] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(() => window.innerWidth > 1024 || Boolean(route.messageId))
  const [sourceOpen, setSourceOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!session || session.status === 'ended') setEntered(false)
    else if (window.sessionStorage.getItem(`reelmates:cinema-entered:${session.id}`) === '1') setEntered(true)
  }, [session?.id, session?.status])

  // A comment notification drops straight into the room and its chat.
  useEffect(() => {
    if (!route.messageId || !session || session.status === 'ended') return
    setEntered(true)
    setChatOpen(true)
  }, [route.messageId, session?.id, session?.status])

  function enterRoom() {
    if (session) {
      try {
        window.sessionStorage.setItem(`reelmates:cinema-entered:${session.id}`, '1')
      } catch {
        /* private browsing */
      }
    }
    setEntered(true)
  }

  async function startScreening() {
    if (!session || busy) return
    setBusy(true)
    await control('start', 0)
    setBusy(false)
  }

  async function endScreening() {
    if (!session || busy) return
    setBusy(true)
    await control('end')
    setBusy(false)
  }

  if (!club) return null
  if ((loading || cinemaLoading) && !session) {
    return <Spinner label="Lighting the cinema…" />
  }

  if (!session || session.status === 'ended') {
    return (
      <>
        <CinemaLobby mode="empty" onEnter={() => setCreateOpen(true)} ended={session ?? snapshot?.last_ended ?? null} />
        <CreateScreeningModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          hasLivekit={Boolean(features.livekit ?? snapshot?.livekit)}
          onCreate={async (input) => {
            const next = await create(input)
            setCreateOpen(false)
            try {
              window.sessionStorage.setItem(`reelmates:cinema-entered:${next.id}`, '1')
            } catch {
              /* private browsing */
            }
            setEntered(true)
          }}
        />
      </>
    )
  }

  if (!entered) {
    return (
      <>
        <LobbyWithSession
          session={session}
          viewers={viewers}
          onEnter={enterRoom}
          onTakeover={() => void takeover()}
          connected={connected}
        />
      </>
    )
  }

  const linkQuality = session.mode === 'broadcast' ? media?.mediaQuality ?? 'unknown' : connected ? 'good' : 'reconnecting'
  const linkLabel = linkQuality === 'excellent' ? 'Excellent' : linkQuality === 'good' ? 'Good' : linkQuality === 'weak' ? 'Weak' : linkQuality === 'reconnecting' ? 'Reconnecting' : 'Connecting'
  return (
    <div className={`cinema-room ${session.status === 'live' ? 'is-live' : ''}`}>
      <header className="cinema-room-head">
        <div className="cinema-room-title">
          <span className={`cinema-live ${session.status === 'live' ? 'is-live' : ''}`}>
            <i /> {session.status === 'live' ? 'Live' : session.status === 'paused' ? 'Paused' : 'Lobby'}
          </span>
          <span className={`cinema-connection is-${linkQuality}`} title="Connection quality">
            <i /> {linkLabel}
          </span>
          <div>
            <strong>{session.movie.title}</strong>
            <small>
              {session.movie.year ? `${session.movie.year} · ` : ''}
              hosted by {session.host.name}
            </small>
          </div>
        </div>
        <div className="cinema-room-actions">
          <button type="button" className="cinema-chat-toggle" onClick={() => setChatOpen((value) => !value)}>
            <Icon name="message" size={16} /> {chatOpen ? 'Hide chat' : 'Chat'}
          </button>
          {session.is_host && (
            <button type="button" className="btn btn-danger btn-small" onClick={() => void endScreening()} disabled={busy}>
              End screening
            </button>
          )}
          <button type="button" className="btn btn-quiet btn-small" onClick={() => navigate('/')}>
            Leave
          </button>
        </div>
      </header>

      <div className={`cinema-layout ${chatOpen ? '' : 'chat-closed'}`}>
        <main className="cinema-main">
          <CinemaPlayer session={session} />
          <CinemaPresence session={session} viewers={viewers} members={members} />
          {session.is_host && session.status === 'lobby' && (
            <div className="cinema-start-bar">
              <div>
                <strong>Everyone is finding their seat.</strong>
                <p>Starting the film will sync every viewer in this room.</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => void startScreening()} disabled={busy}>
                <Icon name="play" size={15} filled /> Start the film
              </button>
            </div>
          )}
          {session.is_host && session.mode === 'sync' && (
            <div className="cinema-host-bar">
              <span>Source connected · {session.source_url ? new URL(session.source_url).hostname : 'No source'}</span>
              <button type="button" className="btn btn-quiet btn-small" onClick={() => setSourceOpen(true)}>
                Change source
              </button>
            </div>
          )}
          {!session.is_host && session.host_stale && (
            <button type="button" className="cinema-takeover" onClick={() => void takeover()}>
              The host’s signal dropped. Take over the screening
            </button>
          )}
        </main>

        <CinemaChat collapsed={!chatOpen} onToggle={() => setChatOpen((value) => !value)} />
      </div>

      <div className="cinema-floating-reactions" aria-live="polite">
        {floating.map((reaction, index) => (
          <span
            key={reaction.id}
            className="cinema-floating-reaction"
            style={{
              left: `${18 + ((index * 13 + reaction.id.length) % 64)}%`,
              ['--reaction-accent' as string]: reaction.accent,
            }}
          >
            <b>{reaction.emoji}</b>
            <small>{reaction.name.split(' ')[0]}</small>
          </span>
        ))}
      </div>

      {snapshot && snapshot.messages.length > 0 && <span className="sr-only">{snapshot.messages.length} chat messages</span>}

      <ChangeSourceModal
        open={sourceOpen}
        onClose={() => setSourceOpen(false)}
        current={session.source_url}
        onSave={async (url) => {
          await control('source', undefined, url)
          setSourceOpen(false)
        }}
      />
    </div>
  )
}

function CinemaLobby({ mode, onEnter, ended }: { mode: 'empty'; onEnter: () => void; ended?: CinemaSession | null }) {
  const { club, members, navigate } = useApp()
  const { viewers } = useCinema()
  if (ended) {
    return (
      <div className="view cinema-view">
        <PageHeader eyebrow="The house is dark" title="Curtain call" subtitle="That screening has ended. The room is ready for the next one." />
        <section className="cinema-end-card">
          <div className="cinema-end-art">
            <Poster movie={ended.movie} size="w342" />
          </div>
          <div>
            <p className="eyebrow">Last screening</p>
            <h2>{ended.movie.title}</h2>
            <p className="muted">{ended.movie.year ? `${ended.movie.year} · ` : ''}Hosted by {ended.host.name}</p>
            <div className="cinema-end-actions">
              <button type="button" className="btn btn-primary" onClick={onEnter}>
                <Icon name="plus" size={15} /> New screening
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/')}>
                Back home
              </button>
            </div>
          </div>
        </section>
      </div>
    )
  }
  return (
    <div className="view cinema-view">
      <PageHeader
        eyebrow={`${club?.emoji ?? '🎬'} ${club?.name ?? ''}`}
        title="The Cinema"
        subtitle="A private screening room for this club. One film, one host, everyone together."
        actions={
          <button type="button" className="btn btn-primary" onClick={onEnter}>
            <Icon name="plus" size={15} /> Create screening
          </button>
        }
      />
      <section className="cinema-empty">
        <div className="cinema-empty-glow" />
        <div className="cinema-empty-seats" aria-hidden="true">
          {Array.from({ length: 9 }).map((_, index) => (
            <span key={index} />
          ))}
        </div>
        <div className="cinema-empty-copy">
          <span className="cinema-status-pill is-empty"><i /> Empty</span>
          <h2>The house is waiting.</h2>
          <p>Open the cinema, choose a film, and invite the club into the dark. Chat and presence stay live while you watch.</p>
          <div className="cinema-empty-members">
            <AvatarStack users={members} size={26} max={5} />
            <span>{members.length} member{members.length === 1 ? '' : 's'} can enter</span>
          </div>
          <button type="button" className="btn btn-primary" onClick={onEnter}>
            Create the first screening <Icon name="arrow" size={14} />
          </button>
        </div>
        {viewers.length > 0 && <span className="cinema-lobby-note">{viewers.length} in the lobby</span>}
      </section>
    </div>
  )
}

function LobbyWithSession({
  session,
  viewers,
  onEnter,
  onTakeover,
  connected,
}: {
  session: CinemaSession
  viewers: ReturnType<typeof useCinema>['viewers']
  onEnter: () => void
  onTakeover: () => void
  connected: boolean
}) {
  const { club, members, navigate } = useApp()
  const status = session.status === 'lobby' ? 'Waiting' : 'Screening'
  const hostMember = members.find((member) => member.id === session.host.id)
  return (
    <div className="view cinema-view">
      <PageHeader
        eyebrow={`${club?.emoji ?? '🎬'} ${club?.name ?? ''}`}
        title="The Cinema"
        subtitle="The room is open. Take your seat."
      />
      <section className="cinema-lobby-card">
        <div className="cinema-lobby-art">
          <Poster movie={session.movie} size="w500" />
          <span className="cinema-lobby-art-veil" />
          <span className={`cinema-status-pill ${status === 'Waiting' ? 'is-waiting' : 'is-live'}`}>
            <i /> {status}
          </span>
        </div>
        <div className="cinema-lobby-copy">
          <p className="eyebrow">Now showing</p>
          <h1>{session.movie.title}</h1>
          <div className="cinema-lobby-meta">
            {session.movie.year && <span>{session.movie.year}</span>}
            {session.movie.rating ? <RatingBadge value={session.movie.rating} /> : null}
            {session.movie.runtime ? <span>{runtimeLabel(session.movie.runtime)}</span> : null}
            {session.movie.genres.slice(0, 2).map((genre) => (
              <span className="chip chip-plain" key={genre}>{genre}</span>
            ))}
          </div>
          <p className="cinema-lobby-overview">{session.movie.overview || 'No synopsis for this one. The film will speak for itself.'}</p>

          <div className="cinema-lobby-host">
            <Avatar user={hostMember ?? session.host} size={38} online={connected} />
            <div>
              <small>Hosting tonight</small>
              <strong>{session.host.name}</strong>
            </div>
            {session.mode === 'broadcast' ? <span className="cinema-mode-tag">Host broadcast</span> : <span className="cinema-mode-tag">Synchronized</span>}
          </div>

          <div className="cinema-lobby-presence">
            <AvatarStack
              users={viewers.map((viewer) => ({
                id: viewer.userId,
                name: viewer.data.name ?? 'Member',
                avatar: viewer.data.avatar ?? '🎬',
                accent: viewer.data.accent ?? '#e50914',
              }))}
              size={30}
              max={6}
            />
            <span>{viewers.length || 1} in the room</span>
          </div>

          <div className="cinema-lobby-actions">
            <button type="button" className="btn btn-primary cinema-enter" onClick={onEnter}>
              <Icon name="play" size={16} filled /> Enter cinema
            </button>
            {session.host_stale && !session.is_host && (
              <button type="button" className="btn btn-ghost" onClick={onTakeover}>
                Take over hosting
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={() => navigate('/')}>
              Not tonight
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

function CinemaPresence({
  session,
  viewers,
  members,
}: {
  session: CinemaSession
  viewers: ReturnType<typeof useCinema>['viewers']
  members: ReturnType<typeof useApp>['members']
}) {
  const people = viewers.length
    ? viewers.map((viewer) => ({
        id: viewer.userId,
        name: viewer.data.name ?? members.find((member) => member.id === viewer.userId)?.name ?? 'Member',
        avatar: viewer.data.avatar ?? members.find((member) => member.id === viewer.userId)?.avatar ?? '🎬',
        accent: viewer.data.accent ?? '#e50914',
        typing: Boolean(viewer.data.typing),
        host: viewer.userId === session.host.id,
      }))
    : [
        {
          id: session.host.id,
          name: session.host.name,
          avatar: session.host.avatar,
          accent: session.host.accent,
          typing: false,
          host: true,
        },
      ]
  return (
    <div className="cinema-presence">
      <div className="cinema-presence-avatars">
        {people.slice(0, 8).map((person) => (
          <span
            key={person.id}
            className={`cinema-person ${person.host ? 'is-host' : ''} ${person.typing ? 'is-typing' : ''}`}
            style={{ ['--person-accent' as string]: person.accent }}
            title={`${person.name}${person.host ? ' · host' : ''}`}
          >
            {person.avatar}
            {person.host && <span className="cinema-host-crown">♛</span>}
          </span>
        ))}
      </div>
      <span className="cinema-presence-count">
        {people.length} {people.length === 1 ? 'person' : 'people'} watching
      </span>
      {people.some((person) => person.typing) && <span className="cinema-presence-typing">someone is typing…</span>}
    </div>
  )
}

function CreateScreeningModal({
  open,
  onClose,
  hasLivekit,
  onCreate,
}: {
  open: boolean
  onClose: () => void
  hasLivekit: boolean
  onCreate: (input: { movie: Movie; mode: 'sync' | 'broadcast'; source_url?: string }) => Promise<void>
}) {
  const { toast } = useApp()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Movie[]>([])
  const [searching, setSearching] = useState(false)
  const [movie, setMovie] = useState<Movie | null>(null)
  const [mode, setMode] = useState<'sync' | 'broadcast'>('sync')
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setResults([])
      return
    }
    let cancelled = false
    setSearching(true)
    const timer = window.setTimeout(async () => {
      try {
        const data = await api.searchMovies(trimmed)
        if (!cancelled) setResults(data.items.slice(0, 8))
      } catch {
        if (!cancelled) setResults([])
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 260)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query, open])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!movie) return setError('Choose the film first.')
    if (mode === 'sync' && !source.trim()) return setError('Paste a direct video source for synchronized playback.')
    if (mode === 'broadcast' && !hasLivekit) return setError('Host broadcast is not configured on this site yet.')
    setBusy(true)
    setError(null)
    try {
      await onCreate({ movie, mode, source_url: mode === 'sync' ? source.trim() : undefined })
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Could not open the cinema.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Open the cinema" subtitle="One film, one room, everyone in sync." width={720}>
      <form className="cinema-create" onSubmit={(event) => void submit(event)}>
        {movie ? (
          <div className="cinema-create-film">
            <div className="cinema-create-poster">
              <Poster movie={movie} size="w185" />
            </div>
            <div>
              <p className="eyebrow">Tonight’s film</p>
              <h3>{movie.title}</h3>
              <p className="muted small">
                {movie.year ?? 'TBA'}
                {movie.runtime ? ` · ${runtimeLabel(movie.runtime)}` : ''}
                {movie.genres.length ? ` · ${movie.genres.slice(0, 2).join(', ')}` : ''}
              </p>
              <button type="button" className="btn btn-quiet btn-small" onClick={() => setMovie(null)}>
                Pick another
              </button>
            </div>
          </div>
        ) : (
          <div className="cinema-create-search">
            <div className="search-field">
              <Icon name="search" size={17} />
              <input
                className="search-input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search for a film or series…"
                autoFocus
              />
              {searching && <span className="spinner spinner-inline" />}
            </div>
            {results.length > 0 && (
              <ul className="cinema-create-results">
                {results.map((result) => (
                  <li key={`${result.media_type ?? 'movie'}-${result.movie_id}-${result.title}`}>
                    <button type="button" onClick={() => setMovie(result)}>
                      <span className="cinema-create-thumb"><Poster movie={result} size="w92" /></span>
                      <span>
                        <strong>{result.title}</strong>
                        <small>{result.media_type === 'tv' ? 'Series · ' : ''}{result.year ?? 'TBA'}{result.runtime ? ` · ${runtimeLabel(result.runtime)}` : ''}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="field">
          <span className="field-label">How should the club watch?</span>
          <Segmented
            value={mode}
            onChange={(next) => setMode(next)}
            options={[
              { value: 'sync', label: 'Shared source' },
              { value: 'broadcast', label: 'Host broadcast' },
            ]}
          />
          <p className="form-hint">
            {mode === 'sync'
              ? 'Everyone streams the same source directly. Lowest bandwidth and best quality; the source must allow playback in the browser.'
              : hasLivekit
                ? 'The host shares a browser tab through the LiveKit SFU. Adaptive quality for every viewer; tab audio depends on browser support.'
                : 'Host broadcast needs LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET configured on the site.'}
          </p>
        </div>

        {mode === 'sync' && (
          <label className="field">
            <span className="field-label">Video source</span>
            <input
              className="input"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="https://example.com/film.m3u8 or .mp4"
              spellCheck={false}
            />
            <span className="form-hint">Use a direct http(s) video or HLS URL you are authorized to play. DRM-protected services are not supported.</span>
          </label>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="add-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || !movie}>
            {busy ? 'Opening the doors…' : 'Create screening'}
          </button>
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  )
}

function ChangeSourceModal({
  open,
  onClose,
  current,
  onSave,
}: {
  open: boolean
  onClose: () => void
  current: string
  onSave: (url: string) => Promise<void>
}) {
  const [value, setValue] = useState(current)
  const [busy, setBusy] = useState(false)
  useEffect(() => setValue(current), [current, open])
  return (
    <Modal open={open} onClose={onClose} title="Change the source" subtitle="Viewers will resync from the beginning." width={560}>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault()
          setBusy(true)
          void onSave(value.trim()).finally(() => setBusy(false))
        }}
      >
        <label className="field">
          <span className="field-label">Direct video or HLS URL</span>
          <input className="input" value={value} onChange={(event) => setValue(event.target.value)} placeholder="https://…" />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || !value.trim()}>
          {busy ? 'Updating…' : 'Update source'}
        </button>
      </form>
    </Modal>
  )
}
