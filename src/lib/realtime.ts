/**
 * Minimal typed client for the Freebuff Sites realtime protocol.
 * Tickets are minted by our own same-origin API, so this never talks to a
 * third-party host. Sockets reconnect with fresh authorization shortly before
 * their five-minute lifetime ends.
 */
export type RealtimeStatus = 'connecting' | 'connected' | 'disconnected' | 'unauthorized' | 'closed' | 'disabled'

export interface RealtimeMessage {
  type: string
  event?: string
  data?: unknown
  userId?: string | null
  members?: { connectionId: string; userId: string; data: unknown }[]
}

interface Ticket {
  websocketUrl?: string
  expiresInMs?: number
  disabled?: boolean
}

export interface RealtimeHandle {
  close(): void
  presence(data: unknown): boolean
}

export function connectRealtime(options: {
  room: string
  onMessage: (message: RealtimeMessage) => void
  onStatus: (status: RealtimeStatus) => void
  mapUrl?: (url: string) => string
}): RealtimeHandle {
  const { room, onMessage, onStatus, mapUrl } = options
  let socket: WebSocket | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let renewalTimer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let retry = 0

  const identity = (url: string) => (mapUrl ? mapUrl(url) : url)

  function scheduleRetry() {
    if (stopped) return
    clearTimeout(retryTimer)
    const delay = Math.min(30_000, 600 * 2 ** Math.min(retry++, 6)) * (0.6 + Math.random() * 0.6)
    retryTimer = setTimeout(open, delay)
  }

  function retire(connection: WebSocket | undefined) {
    clearTimeout(renewalTimer)
    if (!connection) return
    connection.onopen = null
    connection.onmessage = null
    connection.onclose = null
    connection.onerror = null
    if (socket === connection) socket = undefined
    try {
      connection.close(1000, 'renewal')
    } catch {
      /* already gone */
    }
  }

  async function open() {
    if (stopped) return
    onStatus('connecting')
    try {
      const response = await fetch('/api/realtime/ticket', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room }),
      })
      if (stopped) return
      if (response.status === 401 || response.status === 403) {
        stopped = true
        onStatus('unauthorized')
        return
      }
      if (!response.ok) throw new Error('ticket failed')
      const ticket = (await response.json()) as Ticket
      if (stopped) return
      if (ticket.disabled || !ticket.websocketUrl) {
        stopped = true
        onStatus('disabled')
        return
      }
      const connection = new WebSocket(identity(ticket.websocketUrl))
      socket = connection
      connection.onmessage = (event) => {
        if (stopped || socket !== connection) return
        let message: RealtimeMessage
        try {
          message = JSON.parse(String(event.data)) as RealtimeMessage
        } catch {
          return
        }
        if (message.type === 'ready') {
          retry = 0
          onStatus('connected')
          clearTimeout(renewalTimer)
          const lifetime = Math.max(5_000, Math.min(300_000, ticket.expiresInMs ?? 300_000))
          renewalTimer = setTimeout(() => {
            if (stopped || socket !== connection) return
            retire(connection)
            open()
          }, Math.max(1_000, lifetime - 1_500))
          return
        }
        onMessage(message)
      }
      connection.onclose = () => {
        if (stopped || socket !== connection) return
        retire(connection)
        onStatus('disconnected')
        scheduleRetry()
      }
      connection.onerror = () => {
        if (stopped || socket !== connection) return
        retire(connection)
        onStatus('disconnected')
        scheduleRetry()
      }
    } catch {
      if (stopped) return
      onStatus('disconnected')
      scheduleRetry()
    }
  }

  void open()

  return {
    close() {
      stopped = true
      clearTimeout(retryTimer)
      clearTimeout(renewalTimer)
      retire(socket)
      onStatus('closed')
    },
    presence(data: unknown) {
      if (!socket || socket.readyState !== WebSocket.OPEN) return false
      try {
        socket.send(JSON.stringify({ type: 'presence', data }))
        return true
      } catch {
        return false
      }
    },
  }
}

/**
 * The local Worker's realtime helper runs on a separate loopback port. Route
 * that websocket through the dev server so any browser reaches it.
 */
export function mapLocalRealtimeUrl(url: string, origin: string) {
  try {
    const parsed = new URL(url)
    if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
      const protocol = origin.startsWith('https') ? 'wss:' : 'ws:'
      return protocol + '//' + origin.replace(/^https?:\/\//, '') + parsed.pathname + parsed.search
    }
  } catch {
    /* keep the original */
  }
  return url
}
