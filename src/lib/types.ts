export interface User {
  id: string
  name: string
  username: string | null
  avatar: string
  accent: string
  picture?: string | null
  bio?: string
  favorite_genres?: string[]
  favorite_movie?: Movie | null
}

export type MediaType = 'movie' | 'tv'

export interface Movie {
  movie_id: number | null
  media_type?: MediaType
  title: string
  year: number | null
  poster: string | null
  backdrop: string | null
  overview: string
  runtime: number | null
  genres: string[]
  rating: number | null
  popularity?: number | null
  release_date: string | null
}

export type WatchStatus = 'upcoming' | 'watching' | 'watched'

export interface Reaction {
  user_id: string
  rating: number | null
  note: string
  created_at: string
  user: User
}

export interface Entry extends Movie {
  id: string
  date: string
  time: string | null
  notes: string
  status: WatchStatus
  created_at: string
  updated_at: string
  added_by: User | null
  reactions: Reaction[]
}

export interface WatchItem extends Movie {
  id: string
  created_at: string
  added_by: User | null
}

export interface Member extends User {
  role: 'admin' | 'member'
  joined_at: string
}

export interface Club {
  id: string
  name: string
  description: string
  emoji: string
  invite_code: string
  created_by: string
  timezone: string
  created_at: string
  role: 'admin' | 'member'
}

export interface Pick {
  ym: string
  entry_id: string
  picked_by: string
  created_at: string
  user: User
}

export interface Activity {
  id: string
  kind: string
  message: string
  created_at: string
  user: User | null
}

export interface ClubSummary {
  id: string
  name: string
  description: string
  emoji: string
  invite_code: string
  role: 'admin' | 'member'
  timezone: string
  created_at: string
  member_count: number
  members: Member[]
  entry_count: number
  cinema_active?: boolean
  next: { id: string; title: string; date: string; time: string | null; poster: string | null; backdrop: string | null; year: number | null; rating: number | null; status: string } | null
}

export interface Bootstrap {
  user: User
  clubs: ClubSummary[]
  features: { tmdb: boolean; livekit?: boolean }
  /** Sent when the client names the club it is about to render. */
  payload?: ClubPayload
}

export type NotificationKind = 'entry' | 'reaction' | 'watchlist' | 'member' | 'club' | 'cinema' | 'comment' | 'invite' | 'reminder'

export interface NotificationItem {
  id: string
  kind: NotificationKind
  title: string
  body: string
  link: string
  club_id: string | null
  created_at: string
  read: boolean
}

export interface NotificationsPayload {
  items: NotificationItem[]
  unread: number
  has_more: boolean
  push_enabled: boolean
  push_public_key: string | null
  muted_club_ids: string[]
  cinema_chat_alerts: boolean
}

export interface HabitDay {
  date: string
  count: number
}

export interface HabitPayload {
  from: string
  today: string
  days: HabitDay[]
  total: number
  active_days: number
  current_streak: number
  longest_streak: number
}

export type CinemaMode = 'sync' | 'broadcast'
export type CinemaStatus = 'lobby' | 'live' | 'paused' | 'ended'

export interface CinemaSession {
  id: string
  club_id: string
  mode: CinemaMode
  status: CinemaStatus
  source_url: string
  movie: Movie
  host: { id: string; name: string; username: string | null; avatar: string; accent: string }
  host_seen_at: string
  host_stale: boolean
  is_host: boolean
  position: number
  playback_rate: number
  anchor_at: string
  revision: number
  created_at: string
  updated_at: string
  server_now: number
}

export interface CinemaMessage {
  id: string
  session_id: string
  body: string
  deleted: boolean
  reactions: Record<string, string[]>
  created_at: string
  user: { id: string; name: string; avatar: string; accent: string }
}

export interface CinemaSnapshot {
  session: CinemaSession | null
  last_ended?: CinemaSession | null
  messages: CinemaMessage[]
  server_now: number
  livekit: boolean
}

export interface CinemaPresence {
  connectionId: string
  userId: string
  data: { name?: string; avatar?: string; accent?: string; typing?: boolean; joinedAt?: number }
}

export interface CinemaToken {
  url: string
  room: string
  token: string
  isHost: boolean
}

export interface ClubPayload {
  club: Club
  members: Member[]
  entries: Entry[]
  watchlist: WatchItem[]
  picks: Pick[]
  activity: Activity[]
}

export interface DiaryEntry extends Movie {
  id: string
  date: string
  rating: number | null
  mood: string
  thoughts: string
  quote: string
  memory: string
  tags: string[]
  poster_rot: number
  created_at: string
  updated_at: string
}

export interface DiaryPage {
  id: string
  title: string
  date: string
  body: string
  tags: string[]
  image: string | null
  created_at: string
  updated_at: string
}

export type MemoColor = 'cream' | 'yellow' | 'pink' | 'green'

export interface DiaryMemo {
  id: string
  entry_id: string | null
  page_id: string | null
  body: string
  color: MemoColor
  x: number
  y: number
  pinned: boolean
  created_at: string
  updated_at: string
}

export type DiaryLeather = 'brown' | 'black' | 'burgundy' | 'green'
export type DiaryRibbon = 'crimson' | 'gold' | 'emerald' | 'navy'
export type DiaryPaper = 'cream' | 'ivory' | 'aged'
export type DiaryFont = 'caveat' | 'kalam'

export interface DiarySettings {
  coverTitle: string
  inscription: string
  leather: DiaryLeather
  ribbon: DiaryRibbon
  paper: DiaryPaper
  font: DiaryFont
  sound: boolean
  volume: number
}

export interface DiaryPayload {
  entries: DiaryEntry[]
  pages: DiaryPage[]
  memos: DiaryMemo[]
  settings: DiarySettings
}

export interface MovieRow {
  title: string
  items: Movie[]
}

export interface MovieCategory {
  key: string
  label: string
}

export interface BrowseResult {
  live: boolean
  category: string
  sort: string
  items: Movie[]
}

export interface Discovery {
  live: boolean
  rows: MovieRow[]
  categories: MovieCategory[]
}
