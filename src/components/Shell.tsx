import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../lib/app-context'
import type { ClubSummary } from '../lib/types'
import { Avatar, AvatarStack } from './ui'
import { BrandMark, Icon, type IconName } from './Icons'
import { NotificationBell } from './NotificationCenter'
import { monthLabel, monthStats, ymOf, todayISO } from '../lib/utils'

function useIsMobile() {
  const [mobile, setMobile] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia('(max-width: 900px)').matches,
  )
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)')
    const update = () => setMobile(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return mobile
}

const NAV: { path: string; label: string; short: string; icon: IconName; match: string }[] = [
  { path: '/', label: 'Home', short: 'Home', icon: 'home', match: 'home' },
  { path: '/calendar', label: 'Calendar', short: 'Calendar', icon: 'calendar', match: 'calendar' },
  { path: '/watchlist', label: 'Watchlist', short: 'List', icon: 'bookmark', match: 'watchlist' },
  { path: '/discover', label: 'Discover', short: 'Discover', icon: 'compass', match: 'discover' },
  { path: '/watched', label: 'Watched', short: 'Watched', icon: 'eye', match: 'watched' },
  { path: '/diary', label: 'Diary', short: 'Diary', icon: 'book', match: 'diary' },
  { path: '/cinema', label: 'Cinema', short: 'Cinema', icon: 'film', match: 'cinema' },
  { path: '/clubs', label: 'My Movie Clubs', short: 'Clubs', icon: 'users', match: 'clubs' },
  { path: '/profile', label: 'Profile', short: 'You', icon: 'user', match: 'profile' },
]

function ClubMenu({ onClose }: { onClose: () => void }) {
  const { clubs, activeClubId, selectClub, navigate, online } = useApp()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div className="club-menu" ref={ref}>
      <p className="club-menu-label">Your movie clubs</p>
      {clubs.map((club) => (
        <button
          key={club.id}
          type="button"
          className={`club-menu-item ${club.id === activeClubId ? 'is-active' : ''}`}
          onClick={() => {
            selectClub(club.id)
            onClose()
          }}
        >
          <span className="club-menu-emoji">{club.emoji}</span>
          <span className="club-menu-copy">
            <strong>{club.name}</strong>
            <small>
              {club.member_count} member{club.member_count === 1 ? '' : 's'}
              {club.role === 'admin' ? ' · admin' : ''}
            </small>
          </span>
          <AvatarStack users={club.members} size={20} max={2} onlineIds={online} />
        </button>
      ))}
      <div className="club-menu-footer">
        <button
          type="button"
          className="club-menu-action"
          onClick={() => {
            navigate('/clubs')
            onClose()
          }}
        >
          <Icon name="plus" size={15} /> New or join a club
        </button>
      </div>
    </div>
  )
}

function ClubSwitcher({ compact = false }: { compact?: boolean }) {
  const { club, clubs, entries } = useApp()
  const [open, setOpen] = useState(false)
  const stats = entries.length ? monthStats(entries, ymOf(todayISO())) : null

  if (!club) return null
  return (
    <div className="club-switcher">
      <button type="button" className={`club-switcher-button ${compact ? 'is-compact' : ''}`} onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span className="club-switcher-emoji">{club.emoji}</span>
        <span className="club-switcher-copy">
          <span className="club-switcher-name">{club.name}</span>
          {!compact && (
            <span className="club-switcher-sub">
              {stats ? `${stats.scheduled} this month` : `${clubs.length} club${clubs.length === 1 ? '' : 's'}`}
            </span>
          )}
        </span>
        <Icon name="down" size={14} />
      </button>
      {open && <ClubMenu onClose={() => setOpen(false)} />}
    </div>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const { route, navigate, me, live, club, openAddMovie, online } = useApp()
  const isMobile = useIsMobile()

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button type="button" className="brand" onClick={() => navigate('/')}>
          <BrandMark size={30} />
          <span>
            <strong>REELMATES</strong>
            <small>your private cinema</small>
          </span>
        </button>

        <ClubSwitcher />

        <nav className="nav" aria-label="Main">
          {NAV.map((item) => (
            <button
              key={item.path}
              type="button"
              className={`nav-item ${route.name === item.match ? 'is-active' : ''}`}
              onClick={() => navigate(item.path)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.match === 'calendar' && club && club.next && <span className="nav-badge" title="Next movie night" />}
              {item.match === 'cinema' && club && club.cinema_active && <span className="nav-badge cinema-nav-live" title="Cinema session active" />}
            </button>
          ))}
        </nav>

        <button type="button" className="sidebar-add" onClick={() => openAddMovie({})}>
          <Icon name="plus" size={16} />
          Add a movie night
        </button>

        {!isMobile && (
          <div className="sidebar-notifications">
            <NotificationBell />
          </div>
        )}

        <div className="sidebar-foot">
          <button type="button" className="sidebar-user" onClick={() => navigate('/profile')}>
            <Avatar user={me} size={32} online={live === 'connected'} />
            <span>
              <strong>{me.name}</strong>
              <small>@{me.username ?? me.name.toLowerCase()}</small>
            </span>
            <Icon name="right" size={14} />
          </button>
          <div className="sidebar-legal">
            <span>© {new Date().getFullYear()} REELMATES</span>
            <span className={`live-pill ${live === 'connected' ? 'is-live' : ''}`}>
              <i /> {live === 'connected' ? 'Live' : live === 'disabled' ? 'Synced' : 'Syncing'}
            </span>
          </div>
        </div>
      </aside>

      <header className="mobile-top">
        <button type="button" className="brand brand-mobile" onClick={() => navigate('/')}>
          <BrandMark size={26} />
          <strong>REELMATES</strong>
        </button>
        <div className="mobile-top-right">
          <ClubSwitcher compact />
          {isMobile && <NotificationBell compact />}
          <button type="button" className="avatar-button" onClick={() => navigate('/profile')} aria-label="Profile">
            <Avatar user={me} size={30} online={live === 'connected'} />
          </button>
        </div>
      </header>

      <main className="main">{children}</main>

      <nav className="bottom-nav" aria-label="Main">
        {NAV.filter((item) => ['home', 'calendar', 'watchlist', 'discover', 'diary', 'cinema', 'clubs'].includes(item.match)).map((item) => (
          <button
            key={item.path}
            type="button"
            className={`bottom-item ${route.name === item.match ? 'is-active' : ''}`}
            onClick={() => navigate(item.path)}
          >
            <Icon name={item.icon} size={19} />
            <span>{item.short}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  return (
    <header className="page-head">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  )
}

export function ClubHeaderMeta({ club }: { club: ClubSummary }) {
  const { online } = useApp()
  return (
    <div className="club-header-meta">
      <AvatarStack users={club.members} size={24} max={5} onlineIds={online} />
      <span>{club.member_count} member{club.member_count === 1 ? '' : 's'}</span>
      <span className="dot" />
      <span>{club.entry_count} movie night{club.entry_count === 1 ? '' : 's'} planned</span>
    </div>
  )
}

export const MONTH_NAMES = monthLabel
