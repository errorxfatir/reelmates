import { useApp } from '../lib/app-context'
import { useCinema } from '../lib/cinema-context'
import { CinemaPlayer } from './CinemaPlayer'
import { Icon } from './Icons'

export function CinemaDock() {
  const { route, navigate } = useApp()
  const { session, viewers, unread, control, connected } = useCinema()
  if (!session || session.status === 'ended' || route.name === 'cinema') return null

  return (
    <aside className="cinema-dock" aria-label="Current cinema session">
      <button type="button" className="cinema-dock-media" onClick={() => navigate('/cinema')} aria-label={`Return to ${session.movie.title}`}>
        <CinemaPlayer session={session} compact />
        <span className={`cinema-dock-live ${session.status === 'live' ? 'is-live' : ''}`}>
          <i /> {session.status === 'live' ? 'Live' : session.status === 'paused' ? 'Paused' : 'Lobby'}
        </span>
      </button>
      <div className="cinema-dock-copy">
        <strong>{session.movie.title}</strong>
        <span>
          {connected ? `${viewers.length || 1} watching` : 'Reconnecting…'}
          {unread > 0 ? ` · ${unread} new message${unread === 1 ? '' : 's'}` : ''}
        </span>
      </div>
      <div className="cinema-dock-actions">
        {session.is_host && session.status !== 'lobby' && (
          <button
            type="button"
            className="cinema-dock-button"
            onClick={() => void control(session.status === 'live' ? 'pause' : 'resume')}
            aria-label={session.status === 'live' ? 'Pause for everyone' : 'Resume for everyone'}
          >
            <span>{session.status === 'live' ? '❚❚' : '▶'}</span>
          </button>
        )}
        <button type="button" className="cinema-dock-button" onClick={() => navigate('/cinema')} aria-label="Return to Cinema">
          <Icon name="arrow" size={16} />
        </button>
      </div>
    </aside>
  )
}
