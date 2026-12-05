import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from './lib/api'
import type { AppContextValue, Route } from './lib/app-context'
import { AppContext } from './lib/app-context'
import type { Bootstrap, ClubPayload, Entry, Movie } from './lib/types'
import { connectRealtime, mapLocalRealtimeUrl, type RealtimeStatus } from './lib/realtime'
import { Shell } from './components/Shell'
import { BrandMark } from './components/Icons'
import { Toast } from './components/Toast'
import { Welcome } from './views/Welcome'
import { Onboarding } from './views/Onboarding'
import { JoinView } from './views/Join'
import { CinemaProvider } from './lib/cinema-context'
import { CinemaMediaProvider } from './lib/cinema-media'
import { CinemaDock } from './components/CinemaDock'
import { Spinner } from './components/ui'

// Every route is its own chunk, so the first visit only downloads the screen
// it is actually looking at. The rest are warmed while the browser is idle.
const HomeView = lazy(() => import('./views/Home').then((module) => ({ default: module.HomeView })))
const CalendarView = lazy(() => import('./views/Calendar').then((module) => ({ default: module.CalendarView })))
const WatchlistView = lazy(() => import('./views/Watchlist').then((module) => ({ default: module.WatchlistView })))
const DiscoverView = lazy(() => import('./views/Discover').then((module) => ({ default: module.DiscoverView })))
const WatchedView = lazy(() => import('./views/Watched').then((module) => ({ default: module.WatchedView })))
const DiaryExperience = lazy(() => import('./diary/DiaryExperience').then((module) => ({ default: module.DiaryExperience })))
const ClubsView = lazy(() => import('./views/Clubs').then((module) => ({ default: module.ClubsView })))
const ProfileView = lazy(() => import('./views/Profile').then((module) => ({ default: module.ProfileView })))
const CinemaView = lazy(() => import('./views/Cinema').then((module) => ({ default: module.CinemaView })))
const AddMovieModal = lazy(() => import('./components/AddMovieModal').then((module) => ({ default: module.AddMovieModal })))
const MovieDrawer = lazy(() => import('./components/MovieDrawer').then((module) => ({ default: module.MovieDrawer })))

function parseRoute(pathname: string, search = ''): Route {
  const path = pathname.replace(/\/+$/, '') || '/'
  const params = new URLSearchParams(search)
  const entryId = params.get('entry') ?? undefined
  const messageId = params.get('message') ?? undefined
  const section = params.get('section') ?? undefined
  const clubId = params.get('club') ?? undefined
  if (path.startsWith('/join/')) return { name: 'join', code: decodeURIComponent(path.slice(6)).toUpperCase() }
  if (path === '/calendar') return { name: 'calendar', entryId, section, clubId }
  if (path === '/watchlist') return { name: 'watchlist' }
  if (path === '/discover') return { name: 'discover' }
  if (path === '/watched') return { name: 'watched' }
  if (path === '/diary') return { name: 'diary' }
  if (path === '/cinema') return { name: 'cinema', messageId, clubId }
  if (path === '/clubs') return { name: 'clubs' }
  if (path === '/profile') return { name: 'profile' }
  return { name: 'home' }
}

type Session = 'checking' | 'out' | 'in'
interface ToastState {
  id: number
  message: string
  tone: 'info' | 'success' | 'error'
}

export default function App() {
  const [session, setSession] = useState<Session>('checking')
  const [boot, setBoot] = useState<Bootstrap | null>(null)
  const [activeClubId, setActiveClubId] = useState('')
  const [payload, setPayload] = useState<ClubPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname, window.location.search))
  const [addState, setAddState] = useState<{ date?: string; movie?: Movie; watchId?: string } | null>(null)
  const [openEntryId, setOpenEntryId] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [live, setLive] = useState<RealtimeStatus>('connecting')
  const [online, setOnline] = useState<Set<string>>(new Set())

  const clubIdRef = useRef(activeClubId)
  clubIdRef.current = activeClubId
  const sessionRef = useRef(session)
  sessionRef.current = session
  // Set when /api/bootstrap already carried this club's payload, so the first
  // screen does not wait on a second round trip.
  const primedRef = useRef('')

  const pushToast = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now() + Math.random()
    setToast({ id, message, tone })
    window.setTimeout(() => {
      setToast((current) => (current && current.id === id ? null : current))
    }, 4200)
  }, [])

  const applyPayload = useCallback((next: ClubPayload) => {
    setPayload(next)
    setBoot((current) =>
      current
        ? {
            ...current,
            clubs: current.clubs.map((club) =>
              club.id === next.club.id
                ? {
                    ...club,
                    name: next.club.name,
                    emoji: next.club.emoji,
                    description: next.club.description,
                    role: next.club.role,
                    members: next.members,
                    member_count: next.members.length,
                    entry_count: next.entries.length,
                  }
                : club,
            ),
          }
        : current,
    )
  }, [])

  const loadBoot = useCallback(async () => {
    const requestedClub = new URLSearchParams(window.location.search).get('club') ?? ''
    let savedClub = ''
    try {
      savedClub = window.localStorage.getItem('reelmates:club') ?? ''
    } catch {
      /* private mode */
    }
    try {
      // Tell the server which club we are about to show so it can send that
      // club's data back with the bootstrap response.
      const data = await api.bootstrap(requestedClub || savedClub || undefined)
      const preferred = [requestedClub, savedClub].find((id) => data.clubs.some((club) => club.id === id))
      const startingClub = preferred ?? data.clubs[0]?.id ?? ''
      if (data.payload && data.payload.club.id === startingClub) {
        primedRef.current = startingClub
        setPayload(data.payload)
        setLoading(false)
      }
      setBoot(data)
      setSession('in')
      void api
        .setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone)
        .catch(() => undefined)
      setActiveClubId((current) => (data.clubs.some((club) => club.id === current) ? current : startingClub))
      if (startingClub) {
        // Remember the club so the next load can ask for its data up front.
        try {
          window.localStorage.setItem('reelmates:club', startingClub)
        } catch {
          /* private mode */
        }
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSession('out')
        setBoot(null)
      } else {
        setSession('out')
        pushToast(error instanceof Error ? error.message : 'Could not reach the REELMATES server.', 'error')
      }
    }
  }, [pushToast])

  useEffect(() => {
    void loadBoot()
  }, [loadBoot])

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname, window.location.search))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const refresh = useCallback(async () => {
    const id = clubIdRef.current
    if (!id || sessionRef.current !== 'in') return
    try {
      const data = await api.club(id)
      if (clubIdRef.current === id) applyPayload(data)
    } catch {
      /* a dropped poll is not worth a toast */
    }
  }, [applyPayload])

  // Warm the other screens once the first one is on screen, so switching tabs
  // never waits on a download.
  useEffect(() => {
    if (session !== 'in') return
    const warm = () => {
      void import('./views/Calendar')
      void import('./views/Watchlist')
      void import('./views/Discover')
      void import('./views/Watched')
      void import('./diary/DiaryExperience')
      void import('./views/Clubs')
      void import('./views/Profile')
      void import('./components/MovieDrawer')
      void import('./components/AddMovieModal')
    }
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(warm, { timeout: 4000 })
      return () => window.cancelIdleCallback(idle)
    }
    const timer = window.setTimeout(warm, 1500)
    return () => window.clearTimeout(timer)
  }, [session])

  useEffect(() => {
    if (session !== 'in' || !activeClubId) {
      setPayload(null)
      return
    }
    if (primedRef.current === activeClubId) {
      primedRef.current = ''
      return
    }
    let cancelled = false
    setLoading(true)
    api
      .club(activeClubId)
      .then((data) => {
        if (cancelled) return
        setPayload(data)
        setBoot((current) =>
          current
            ? {
                ...current,
                clubs: current.clubs.map((club) =>
                  club.id === data.club.id
                    ? {
                        ...club,
                        name: data.club.name,
                        emoji: data.club.emoji,
                        role: data.club.role,
                        members: data.members,
                        member_count: data.members.length,
                        entry_count: data.entries.length,
                      }
                    : club,
                ),
              }
            : current,
        )
      })
      .catch((error: unknown) => {
        if (!cancelled) pushToast(error instanceof Error ? error.message : 'Could not load this club.', 'error')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeClubId, session, pushToast])

  // Realtime: listen for any change in the active club, with polling as a
  // safety net so two people always converge even if a socket drops.
  useEffect(() => {
    if (session !== 'in' || !activeClubId) return
    let handle: { close(): void; presence(data: unknown): boolean } | undefined
    handle = connectRealtime({
      room: `club:${activeClubId}`,
      onStatus: (status) => {
        setLive(status)
        if (status === 'connected') handle?.presence({})
      },
      onMessage: (message) => {
        if (message.type === 'broadcast' && message.event === 'changed') void refresh()
        if (message.type === 'presence') {
          setOnline(new Set((message.members ?? []).map((member) => member.userId)))
        }
      },
      mapUrl: (url) => mapLocalRealtimeUrl(url, window.location.origin),
    })

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 15000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      handle?.close()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      setOnline(new Set())
    }
  }, [activeClubId, session, refresh])

  const navigate = useCallback((path: string) => {
    const target = new URL(path, window.location.origin)
    if (window.location.pathname !== target.pathname || window.location.search !== target.search) {
      window.history.pushState({}, '', `${target.pathname}${target.search}`)
    }
    setRoute(parseRoute(target.pathname, target.search))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const selectClub = useCallback((id: string) => {
    setPayload(null)
    setActiveClubId(id)
    try {
      window.localStorage.setItem('reelmates:club', id)
    } catch {
      /* private mode */
    }
  }, [])

  const signOut = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      /* clear locally anyway */
    }
    setSession('out')
    setBoot(null)
    setPayload(null)
    setOpenEntryId(null)
    navigate('/')
  }, [navigate])

  const openAddMovie = useCallback((options?: { date?: string; movie?: Movie; watchId?: string }) => {
    setAddState(options ?? {})
  }, [])

  const openEntry = useCallback((entryId: string) => setOpenEntryId(entryId), [])
  const deepLinkRef = useRef<string | null>(null)
  const locatingRef = useRef<string | null>(null)

  // Older push links do not carry the club id. Resolve it before opening so a
  // notification from a second or third club still lands in the right place.
  useEffect(() => {
    if (session !== 'in' || !boot) return
    const target = route.entryId ?? route.messageId ?? ''
    if (!target) return
    if (route.clubId) {
      if (route.clubId !== activeClubId && boot.clubs.some((club) => club.id === route.clubId)) {
        selectClub(route.clubId)
      }
      return
    }
    if (locatingRef.current === target) return
    locatingRef.current = target
    void api
      .locate({ entry: route.entryId, message: route.messageId })
      .then(({ club_id }) => {
        if (club_id !== activeClubId && boot.clubs.some((club) => club.id === club_id)) selectClub(club_id)
      })
      .catch(() => undefined)
  }, [route.entryId, route.messageId, route.clubId, session, boot, activeClubId, selectClub])

  // Open the movie night once the payload for its club has arrived.
  useEffect(() => {
    if (route.name !== 'calendar' || !route.entryId || !payload) {
      if (!route.entryId) deepLinkRef.current = null
      return
    }
    if (deepLinkRef.current === route.entryId) return
    if (payload.entries.some((item) => item.id === route.entryId)) {
      deepLinkRef.current = route.entryId
      setOpenEntryId(route.entryId)
    }
  }, [route.name, route.entryId, payload])

  const activeClub = useMemo(() => boot?.clubs.find((club) => club.id === activeClubId) ?? null, [boot, activeClubId])
  const entry: Entry | null = useMemo(
    () => payload?.entries.find((item) => item.id === openEntryId) ?? null,
    [payload, openEntryId],
  )

  const value: AppContextValue | null = useMemo(() => {
    if (!boot) return null
    return {
      me: boot.user,
      boot,
      clubs: boot.clubs,
      activeClubId,
      club: activeClub,
      payload,
      clubInfo: payload?.club ?? null,
      members: payload?.members ?? [],
      entries: payload?.entries ?? [],
      watchlist: payload?.watchlist ?? [],
      picks: payload?.picks ?? [],
      activity: payload?.activity ?? [],
      loading,
      live,
      online,
      route,
      features: boot.features,
      navigate,
      selectClub,
      refresh,
      refreshBoot: loadBoot,
      applyPayload,
      openAddMovie,
      openEntry,
      toast: pushToast,
      signOut,
      leaveToJoin: (code: string) => navigate(`/join/${code}`),
    }
  }, [
    boot,
    activeClubId,
    activeClub,
    payload,
    loading,
    live,
    online,
    route,
    navigate,
    selectClub,
    refresh,
    loadBoot,
    applyPayload,
    openAddMovie,
    openEntry,
    pushToast,
    signOut,
  ])

  if (session === 'checking') {
    return (
      <div className="splash">
        <BrandMark size={54} />
        <p>REELMATES</p>
        <span className="splash-line" />
      </div>
    )
  }

  if (session === 'out' || !value) {
    return (
      <>
        <Welcome inviteCode={route.name === 'join' ? route.code : undefined} onSignedIn={loadBoot} />
        {toast && <Toast {...toast} onDone={() => setToast(null)} />}
      </>
    )
  }

  if (route.name === 'join' && route.code) {
    return (
      <AppContext.Provider value={value}>
        <JoinView code={route.code} />
        {toast && <Toast {...toast} onDone={() => setToast(null)} />}
      </AppContext.Provider>
    )
  }

  if (value.clubs.length === 0) {
    return (
      <AppContext.Provider value={value}>
        <Onboarding />
        {toast && <Toast {...toast} onDone={() => setToast(null)} />}
      </AppContext.Provider>
    )
  }

  // The diary is its own world: no sidebar, no club chrome, just the book.
  if (route.name === 'diary') {
    return (
      <AppContext.Provider value={value}>
        <Suspense fallback={<div className="diary-route-splash" aria-label="Opening your journal" />}>
          <DiaryExperience />
        </Suspense>
        {toast && <Toast {...toast} onDone={() => setToast(null)} />}
      </AppContext.Provider>
    )
  }

  return (
    <AppContext.Provider value={value}>
      <CinemaProvider>
        <CinemaMediaProvider>
          <Shell>
            <Suspense fallback={<Spinner label="Opening the club…" />}>
              {route.name === 'home' && <HomeView />}
              {route.name === 'calendar' && <CalendarView />}
              {route.name === 'watchlist' && <WatchlistView />}
              {route.name === 'discover' && <DiscoverView />}
              {route.name === 'watched' && <WatchedView />}
              {route.name === 'cinema' && <CinemaView />}
              {route.name === 'clubs' && <ClubsView />}
              {route.name === 'profile' && <ProfileView />}
            </Suspense>
          </Shell>
          <CinemaDock />
          <Suspense fallback={null}>
            <AddMovieModal state={addState} onClose={() => setAddState(null)} />
            <MovieDrawer entry={entry} onClose={() => setOpenEntryId(null)} />
          </Suspense>
          {toast && <Toast {...toast} onDone={() => setToast(null)} />}
        </CinemaMediaProvider>
      </CinemaProvider>
    </AppContext.Provider>
  )
}
