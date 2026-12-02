import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from './api'
import { useApp } from './app-context'
import { connectRealtime, mapLocalRealtimeUrl, type RealtimeMessage, type RealtimeStatus } from './realtime'
import type { CinemaMessage, CinemaPresence, CinemaSession, CinemaSnapshot } from './types'

interface FloatingReaction {
  id: string
  emoji: string
  name: string
  accent: string
}

export interface CinemaContextValue {
  snapshot: CinemaSnapshot | null
  session: CinemaSession | null
  messages: CinemaMessage[]
  loading: boolean
  connected: boolean
  status: RealtimeStatus
  viewers: CinemaPresence[]
  unread: number
  floating: FloatingReaction[]
  livekit: boolean
  create: (input: { movie: CinemaSession['movie']; mode: 'sync' | 'broadcast'; source_url?: string }) => Promise<CinemaSession>
  control: (action: string, position?: number, sourceUrl?: string) => Promise<CinemaSession | null>
  takeover: () => Promise<void>
  refresh: () => Promise<void>
  sendMessage: (body: string) => Promise<void>
  reactToMessage: (messageId: string, emoji: string) => Promise<void>
  removeMessage: (messageId: string) => Promise<void>
  quickReact: (emoji: string) => Promise<void>
  markRead: () => void
  reportPosition: (seconds: number) => void
  setTyping: (typing: boolean) => void
  serverNow: () => number
  targetPosition: () => number
}

const CinemaContext = createContext<CinemaContextValue | null>(null)

export function useCinema() {
  const value = useContext(CinemaContext)
  if (!value) throw new Error('useCinema must be used inside CinemaProvider')
  return value
}

export function CinemaProvider({ children }: { children: ReactNode }) {
  const { me, activeClubId, route, toast } = useApp()
  const [snapshot, setSnapshot] = useState<CinemaSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<RealtimeStatus>('connecting')
  const [presence, setPresence] = useState<CinemaPresence[]>([])
  const [unread, setUnread] = useState(0)
  const [floating, setFloating] = useState<FloatingReaction[]>([])
  const offset = useRef(0)
  const position = useRef(0)
  const routeRef = useRef(route.name)
  routeRef.current = route.name
  const handleRef = useRef<{ close(): void; presence(data: unknown): boolean } | null>(null)
  const typingTimer = useRef<number | null>(null)
  const typingRef = useRef(false)
  const lastPresenceAt = useRef(0)
  const clubRef = useRef(activeClubId)
  clubRef.current = activeClubId

  const normalise = useCallback(
    (next: CinemaSession | null): CinemaSession | null => {
      if (!next) return null
      return { ...next, is_host: next.host.id === me.id }
    },
    [me.id],
  )

  const fetchSnapshot = useCallback(async () => {
    if (!activeClubId) return
    setLoading(true)
    try {
      const data = await api.cinema(activeClubId)
      if (clubRef.current !== activeClubId) return
      offset.current = data.server_now - Date.now()
      setSnapshot({ ...data, session: normalise(data.session) })
    } catch {
      /* the lobby will retry */
    } finally {
      setLoading(false)
    }
  }, [activeClubId, normalise])

  useEffect(() => {
    setSnapshot(null)
    setPresence([])
    setUnread(0)
    position.current = 0
    if (activeClubId) void fetchSnapshot()
  }, [activeClubId, fetchSnapshot])

  const sendPresence = useCallback(
    (typing: boolean) => {
      if (typing && Date.now() - lastPresenceAt.current < 800) return
      lastPresenceAt.current = Date.now()
      handleRef.current?.presence({
        name: me.name,
        avatar: me.avatar,
        accent: me.accent,
        typing,
        joinedAt: Date.now(),
      })
    },
    [me.name, me.avatar, me.accent],
  )

  const applyEvent = useCallback(
    (data: Record<string, unknown>) => {
      const type = data.type
      if (type === 'state' && data.session) {
        const next = normalise(data.session as CinemaSession)
        if (next) offset.current = next.server_now - Date.now()
        setSnapshot((current) => ({
          session: next,
          messages: current?.messages ?? [],
          server_now: Date.now() + offset.current,
          livekit: current?.livekit ?? false,
        }))
        return
      }
      if (type === 'chat' && data.message) {
        const message = data.message as CinemaMessage
        setSnapshot((current) => {
          if (!current) return current
          if (current.messages.some((item) => item.id === message.id)) return current
          return { ...current, messages: [...current.messages, message] }
        })
        if (message.user.id !== me.id && (routeRef.current !== 'cinema' || document.visibilityState !== 'visible')) {
          setUnread((count) => count + 1)
        }
        return
      }
      if (type === 'message-reaction' && data.messageId) {
        setSnapshot((current) =>
          current
            ? {
                ...current,
                messages: current.messages.map((message) =>
                  message.id === data.messageId
                    ? { ...message, reactions: (data.reactions ?? {}) as Record<string, string[]> }
                    : message,
                ),
              }
            : current,
        )
        return
      }
      if (type === 'chat-delete' && data.messageId) {
        setSnapshot((current) =>
          current ? { ...current, messages: current.messages.filter((message) => message.id !== data.messageId) } : current,
        )
        return
      }
      if (type === 'reaction' && data.emoji) {
        const user = (data.user ?? {}) as { name?: string; accent?: string }
        const reaction: FloatingReaction = {
          id: `${Date.now()}-${Math.random()}`,
          emoji: String(data.emoji),
          name: user.name ?? 'Someone',
          accent: user.accent ?? '#e50914',
        }
        setFloating((current) => [...current.slice(-8), reaction])
        window.setTimeout(() => setFloating((current) => current.filter((item) => item.id !== reaction.id)), 3600)
      }
    },
    [me.id, normalise],
  )

  useEffect(() => {
    if (!activeClubId) return
    let closed = false
    const handle = connectRealtime({
      room: `cinema:${activeClubId}`,
      onStatus: (next) => {
        if (!closed) setStatus(next)
      },
      onMessage: (message: RealtimeMessage) => {
        if (message.type === 'broadcast' && message.event === 'cinema' && message.data) {
          applyEvent(message.data as Record<string, unknown>)
        }
        if (message.type === 'presence') {
          const members = (message.members ?? []).map((member) => ({
            connectionId: member.connectionId,
            userId: member.userId,
            data: (member.data ?? {}) as CinemaPresence['data'],
          }))
          setPresence(members)
        }
      },
      mapUrl: (url) => mapLocalRealtimeUrl(url, window.location.origin),
    })
    handleRef.current = handle
    const ready = window.setInterval(() => {
      if (handleRef.current) sendPresence(typingRef.current)
    }, 25_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        sendPresence(typingRef.current)
        void fetchSnapshot()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      closed = true
      window.clearInterval(ready)
      document.removeEventListener('visibilitychange', onVisible)
      handle.close()
      handleRef.current = null
    }
  }, [activeClubId, applyEvent, fetchSnapshot, sendPresence])

  useEffect(() => {
    if (status !== 'connected') return
    sendPresence(false)
  }, [status, sendPresence])

  useEffect(() => {
    if (route.name === 'cinema') setUnread(0)
  }, [route.name])

  useEffect(() => {
    if (!snapshot?.session || snapshot.session.status === 'ended') return
    const timer = window.setInterval(() => void fetchSnapshot(), 20_000)
    return () => window.clearInterval(timer)
  }, [snapshot?.session?.id, snapshot?.session?.status, fetchSnapshot])

  const session = snapshot?.session ?? null

  // Host checkpoints are sparse. Local reportPosition is cheap; only every
  // tenth second does it leave the browser, and only while playing.
  useEffect(() => {
    if (!session?.is_host || session.status === 'ended') return
    const timer = window.setInterval(() => {
      const clubId = clubRef.current
      if (!clubId) return
      api
        .updateCinema(clubId, { action: 'heartbeat', position: position.current })
        .then((result) => {
          if (result.session) {
            offset.current = result.session.server_now - Date.now()
            setSnapshot((current) => (current ? { ...current, session: normalise(result.session) } : current))
          }
        })
        .catch(() => undefined)
    }, 10_000)
    return () => window.clearInterval(timer)
  }, [session?.is_host, session?.status, normalise])

  const applySession = useCallback(
    (next: CinemaSession | null) => {
      if (next) offset.current = next.server_now - Date.now()
      setSnapshot((current) => ({
        session: normalise(next),
        messages: current?.messages ?? [],
        server_now: Date.now() + offset.current,
        livekit: current?.livekit ?? false,
      }))
    },
    [normalise],
  )

  const create = useCallback<CinemaContextValue['create']>(
    async (input) => {
      const result = await api.createCinema(activeClubId, input)
      const next = normalise(result.session)
      if (!next) throw new Error('Could not open the cinema.')
      setSnapshot({ session: next, messages: [], server_now: Date.now() + offset.current, livekit: Boolean(snapshot?.livekit) })
      toast('The cinema is open.', 'success')
      return next
    },
    [activeClubId, normalise, snapshot?.livekit, toast],
  )

  const control = useCallback<CinemaContextValue['control']>(
    async (action, at, sourceUrl) => {
      try {
        const result = await api.updateCinema(activeClubId, { action, position: at, source_url: sourceUrl })
        const next = normalise(result.session)
        applySession(next)
        return next
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Could not update the screening.', 'error')
        return null
      }
    },
    [activeClubId, applySession, normalise, toast],
  )

  const takeover = useCallback(async () => {
    try {
      const result = await api.takeoverCinema(activeClubId)
      applySession(normalise(result.session))
      toast('You are hosting now.', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not take over.', 'error')
    }
  }, [activeClubId, applySession, normalise, toast])

  const sendMessage = useCallback(
    async (body: string) => {
      try {
        const result = await api.sendCinemaMessage(activeClubId, body)
        setSnapshot((current) => {
          if (!current || current.messages.some((message) => message.id === result.message.id)) return current
          return { ...current, messages: [...current.messages, result.message] }
        })
        setTyping(false)
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Could not send that message.', 'error')
        throw error
      }
    },
    [activeClubId, toast],
  )

  const reactToMessage = useCallback(
    async (messageId: string, emoji: string) => {
      try {
        const result = await api.reactCinemaMessage(activeClubId, messageId, emoji)
        setSnapshot((current) =>
          current
            ? {
                ...current,
                messages: current.messages.map((message) =>
                  message.id === messageId ? { ...message, reactions: result.reactions } : message,
                ),
              }
            : current,
        )
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Could not react.', 'error')
      }
    },
    [activeClubId, toast],
  )

  const removeMessage = useCallback(
    async (messageId: string) => {
      try {
        await api.deleteCinemaMessage(activeClubId, messageId)
        setSnapshot((current) =>
          current ? { ...current, messages: current.messages.filter((message) => message.id !== messageId) } : current,
        )
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Could not remove that message.', 'error')
      }
    },
    [activeClubId, toast],
  )

  const quickReact = useCallback(
    async (emoji: string) => {
      try {
        await api.cinemaQuickReaction(activeClubId, emoji)
      } catch {
        /* a missed emoji should never interrupt the film */
      }
    },
    [activeClubId],
  )

  const setTyping = useCallback(
    (value: boolean) => {
      typingRef.current = value
      sendPresence(value)
      if (typingTimer.current) window.clearTimeout(typingTimer.current)
      if (value) {
        typingTimer.current = window.setTimeout(() => {
          typingRef.current = false
          sendPresence(false)
        }, 2400)
      }
    },
    [sendPresence],
  )

  const markRead = useCallback(() => setUnread(0), [])
  const reportPosition = useCallback((seconds: number) => {
    position.current = Math.max(0, seconds)
  }, [])
  const serverNow = useCallback(() => Date.now() + offset.current, [])
  const targetPosition = useCallback(() => {
    if (!session) return 0
    if (session.status !== 'live') return session.position
    return session.position + Math.max(0, (serverNow() - Date.parse(session.anchor_at)) / 1000) * session.playback_rate
  }, [session, serverNow])

  const viewers = useMemo(() => {
    const seen = new Set<string>()
    return presence
      .filter((member) => {
        if (seen.has(member.userId)) return false
        seen.add(member.userId)
        return true
      })
      .sort((a, b) => Number(Boolean(b.data.typing)) - Number(Boolean(a.data.typing)))
  }, [presence])

  const value = useMemo<CinemaContextValue>(
    () => ({
      snapshot,
      session,
      messages: snapshot?.messages ?? [],
      loading,
      connected: status === 'connected',
      status,
      viewers,
      unread,
      floating,
      livekit: Boolean(snapshot?.livekit),
      create,
      control,
      takeover,
      refresh: fetchSnapshot,
      sendMessage,
      reactToMessage,
      removeMessage,
      quickReact,
      markRead,
      reportPosition,
      setTyping,
      serverNow,
      targetPosition,
    }),
    [
      snapshot, session, loading, status, viewers, unread, floating, create, control, takeover,
      fetchSnapshot, sendMessage, reactToMessage, removeMessage, quickReact, markRead, reportPosition,
      setTyping, serverNow, targetPosition,
    ],
  )

  return <CinemaContext.Provider value={value}>{children}</CinemaContext.Provider>
}
