import { createContext, useContext } from 'react'
import type { RealtimeStatus } from './realtime'
import type { Activity, Bootstrap, Club, ClubPayload, ClubSummary, Entry, Member, Movie, Pick, User, WatchItem } from './types'

export interface Route {
  name: 'home' | 'calendar' | 'watchlist' | 'discover' | 'watched' | 'diary' | 'cinema' | 'clubs' | 'profile' | 'join'
  code?: string
  entryId?: string
  messageId?: string
  section?: string
  clubId?: string
}

export interface ToastTone {
  tone: 'info' | 'success' | 'error'
}

export interface AppContextValue {
  me: User
  boot: Bootstrap
  clubs: ClubSummary[]
  activeClubId: string
  club: ClubSummary | null
  payload: ClubPayload | null
  clubInfo: Club | null
  members: Member[]
  entries: Entry[]
  watchlist: WatchItem[]
  picks: Pick[]
  activity: Activity[]
  loading: boolean
  live: RealtimeStatus
  online: Set<string>
  route: Route
  features: { tmdb: boolean; livekit?: boolean }
  navigate: (path: string) => void
  selectClub: (id: string) => void
  refresh: () => Promise<void>
  refreshBoot: () => Promise<void>
  applyPayload: (payload: ClubPayload) => void
  openAddMovie: (options?: { date?: string; movie?: Movie; watchId?: string }) => void
  openEntry: (entryId: string) => void
  toast: (message: string, tone?: ToastTone['tone']) => void
  signOut: () => Promise<void>
  leaveToJoin: (code: string) => void
}

export const AppContext = createContext<AppContextValue | null>(null)

export function useApp() {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside the REELMATES app shell')
  return value
}
