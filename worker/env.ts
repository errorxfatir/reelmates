export interface D1Result<T = Record<string, unknown>> {
  results: T[]
  success: boolean
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<unknown>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<unknown>
  exec(query: string): Promise<unknown>
}

export interface RealtimeNamespace {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(request: Request): Promise<Response> }
}

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  DB: D1Database
  REALTIME?: RealtimeNamespace
  TMDB_API_KEY?: string
  LIVEKIT_URL?: string
  LIVEKIT_API_KEY?: string
  LIVEKIT_API_SECRET?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
  /** Optional shared secret for the external reminder scheduler. */
  CRON_SECRET?: string
}

export interface SessionUser {
  id: string
  name: string
  username: string | null
  avatar: string
  accent: string
  picture: string | null
  bio?: string | null
  favorite_genres?: string | null
  favorite_movie?: string | null
  is_guest: number
  timezone?: string | null
  cinema_chat_alerts?: number | null
  password_hash?: string | null
  password_salt?: string | null
}
