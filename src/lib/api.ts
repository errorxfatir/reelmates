import type {
  Bootstrap, BrowseResult, CinemaMessage, CinemaSnapshot, CinemaToken, ClubPayload,   DiaryEntry, DiaryMemo, DiaryPage, DiaryPayload, DiarySettings, Discovery, Entry, HabitPayload, Movie, NotificationsPayload, User, WatchStatus,
} from './types'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    ...init,
  })
  const text = await response.text()
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  if (!response.ok) {
    throw new ApiError(typeof data.error === 'string' ? data.error : 'Something went wrong. Try again.', response.status)
  }
  return data as T
}

export interface EntryDraft {
  movie: Movie
  date: string
  time?: string | null
  notes?: string
  status?: WatchStatus
}

export const api = {
  bootstrap: (club?: string) =>
    request<Bootstrap>(club ? `/api/bootstrap?club=${encodeURIComponent(club)}` : '/api/bootstrap'),
  habits: () => request<HabitPayload>('/api/habits'),

  register: (input: { username: string; password: string }) =>
    request<{ user: User; recovery_code?: string }>('/api/auth/register', { method: 'POST', body: JSON.stringify(input) }),
  login: (input: { username: string; password: string }) =>
    request<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify(input) }),
  recover: (input: { username: string; code: string; new_password: string }) =>
    request<{ user: User; recovery_code?: string }>('/api/auth/recover', { method: 'POST', body: JSON.stringify(input) }),
  changePassword: (input: { current_password: string; new_password: string }) =>
    request<{ ok: boolean }>('/api/auth/password', { method: 'PATCH', body: JSON.stringify(input) }),
  createRecovery: (input: { password: string }) =>
    request<{ recovery_code: string }>('/api/auth/recovery', { method: 'POST', body: JSON.stringify(input) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) }),

  setTimezone: (timezone: string) =>
    request<{ ok: boolean; timezone: string }>('/api/me/timezone', {
      method: 'POST',
      body: JSON.stringify({ timezone }),
    }),

  updateMe: (patch: {
    name?: string
    avatar?: string
    accent?: string
    bio?: string
    favorite_genres?: string[]
    favorite_movie?: Movie | null
  }) => request<{ user: User }>('/api/me', { method: 'PATCH', body: JSON.stringify(patch) }),

  club: (id: string) => request<ClubPayload>(`/api/clubs/${id}`),
  locate: (input: { entry?: string; message?: string }) => {
    const params = new URLSearchParams()
    if (input.entry) params.set('entry', input.entry)
    if (input.message) params.set('message', input.message)
    return request<{ club_id: string }>(`/api/locate?${params.toString()}`)
  },
  status: () =>
    request<{
      scheduled_at: string | null
      last_run_at: string | null
      scheduler_age_seconds: number | null
      scheduler_stale: boolean
      push_enabled: boolean
      cron_requires_secret: boolean
    }>('/api/status'),
  createClub: (input: { name: string; emoji?: string; description?: string }) =>
    request<{ club: { id: string; name: string; emoji: string; invite_code: string; role: string } }>('/api/clubs', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  joinClub: (code: string) =>
    request<{ club: { id: string; name: string; emoji: string } }>('/api/clubs/join', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  updateClub: (id: string, patch: { name?: string; emoji?: string; description?: string; timezone?: string }) =>
    request<{ ok: boolean }>(`/api/clubs/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  rotateInvite: (id: string) => request<{ invite_code: string }>(`/api/clubs/${id}/invite`, { method: 'POST' }),
  inviteByUsername: (id: string, username: string) =>
    request<{ ok: boolean }>(`/api/clubs/${id}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),

  addEntry: (clubId: string, draft: EntryDraft) =>
    request<ClubPayload>(`/api/clubs/${clubId}/entries`, { method: 'POST', body: JSON.stringify(draft) }),
  updateEntry: (entryId: string, patch: Partial<Pick<Entry, 'date' | 'time' | 'notes' | 'status'>>) =>
    request<ClubPayload>(`/api/entries/${entryId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteEntry: (entryId: string) => request<ClubPayload>(`/api/entries/${entryId}`, { method: 'DELETE' }),
  react: (entryId: string, input: { rating: number | null; note: string }) =>
    request<ClubPayload>(`/api/entries/${entryId}/reactions`, { method: 'POST', body: JSON.stringify(input) }),

  addWatch: (clubId: string, movie: Movie) =>
    request<ClubPayload>(`/api/clubs/${clubId}/watchlist`, { method: 'POST', body: JSON.stringify({ movie }) }),
  removeWatch: (itemId: string) => request<ClubPayload>(`/api/watchlist/${itemId}`, { method: 'DELETE' }),
  scheduleWatch: (itemId: string, draft: { date: string; time?: string | null; notes?: string; status?: WatchStatus }) =>
    request<ClubPayload>(`/api/watchlist/${itemId}/schedule`, { method: 'POST', body: JSON.stringify(draft) }),

  setPick: (clubId: string, ym: string, entryId: string) =>
    request<ClubPayload>(`/api/clubs/${clubId}/picks`, { method: 'POST', body: JSON.stringify({ ym, entryId }) }),
  clearPick: (clubId: string, ym: string) => request<ClubPayload>(`/api/clubs/${clubId}/picks?ym=${ym}`, { method: 'DELETE' }),

  setRole: (clubId: string, userId: string, role: 'admin' | 'member') =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/members/${userId}`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  removeMember: (clubId: string, userId: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/members/${userId}`, { method: 'DELETE' }),

  diary: () => request<DiaryPayload>('/api/diary'),
  createDiaryEntry: (input: Movie & { date: string; rating?: number | null; mood?: string; thoughts?: string; quote?: string; memory?: string; tags?: string[]; poster_rot?: number }) =>
    request<{ entry: DiaryEntry }>('/api/diary/entries', { method: 'POST', body: JSON.stringify(input) }),
  updateDiaryEntry: (
    id: string,
    patch: Partial<Pick<DiaryEntry, 'date' | 'rating' | 'mood' | 'thoughts' | 'quote' | 'memory' | 'tags' | 'poster_rot'>>,
  ) => request<{ ok: boolean }>(`/api/diary/entries/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteDiaryEntry: (id: string) => request<{ ok: boolean }>(`/api/diary/entries/${id}`, { method: 'DELETE' }),
  createDiaryPage: (input: { title?: string; date: string; body?: string; tags?: string[]; image?: string | null }) =>
    request<{ page: DiaryPage }>('/api/diary/pages', { method: 'POST', body: JSON.stringify(input) }),
  updateDiaryPage: (id: string, patch: Partial<Pick<DiaryPage, 'title' | 'date' | 'body' | 'tags' | 'image'>>) =>
    request<{ ok: boolean }>(`/api/diary/pages/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteDiaryPage: (id: string) => request<{ ok: boolean }>(`/api/diary/pages/${id}`, { method: 'DELETE' }),
  createDiaryMemo: (input: { entry_id?: string | null; page_id?: string | null; body?: string; color?: string; x?: number; y?: number; pinned?: boolean }) =>
    request<{ memo: DiaryMemo }>('/api/diary/memos', { method: 'POST', body: JSON.stringify(input) }),
  updateDiaryMemo: (id: string, patch: Partial<Pick<DiaryMemo, 'body' | 'color' | 'x' | 'y' | 'pinned'>>) =>
    request<{ ok: boolean }>(`/api/diary/memos/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteDiaryMemo: (id: string) => request<{ ok: boolean }>(`/api/diary/memos/${id}`, { method: 'DELETE' }),
  updateDiarySettings: (patch: Partial<DiarySettings>) =>
    request<{ settings: DiarySettings }>('/api/diary/settings', { method: 'PATCH', body: JSON.stringify(patch) }),

  searchMovies: (query: string) => request<{ items: Movie[]; live: boolean }>(`/api/movies/search?q=${encodeURIComponent(query)}`),
  discover: () => request<Discovery>('/api/movies/discover'),
  browseMovies: (category: string, sort: string) =>
    request<BrowseResult>(`/api/movies/browse?category=${encodeURIComponent(category)}&sort=${encodeURIComponent(sort)}`),
  movie: (id: number, mediaType: 'movie' | 'tv' = 'movie') =>
    request<{ movie: Movie }>(`/api/movies/${id}?type=${mediaType}`),

  cinema: (clubId: string) => request<CinemaSnapshot>(`/api/clubs/${clubId}/cinema`),
  createCinema: (clubId: string, input: { movie: Movie; mode: 'sync' | 'broadcast'; source_url?: string }) =>
    request<{ session: CinemaSnapshot['session'] }>(`/api/clubs/${clubId}/cinema`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateCinema: (clubId: string, input: { action: string; position?: number; source_url?: string; movie?: Movie }) =>
    request<{ session: CinemaSnapshot['session'] }>(`/api/clubs/${clubId}/cinema`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  takeoverCinema: (clubId: string) =>
    request<{ session: CinemaSnapshot['session'] }>(`/api/clubs/${clubId}/cinema/takeover`, { method: 'POST', body: '{}' }),
  cinemaMessages: (clubId: string) => request<{ messages: CinemaMessage[] }>(`/api/clubs/${clubId}/cinema/messages`),
  sendCinemaMessage: (clubId: string, body: string) =>
    request<{ message: CinemaMessage }>(`/api/clubs/${clubId}/cinema/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  reactCinemaMessage: (clubId: string, messageId: string, emoji: string) =>
    request<{ messageId: string; reactions: Record<string, string[]> }>(`/api/clubs/${clubId}/cinema/messages/${messageId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),
  deleteCinemaMessage: (clubId: string, messageId: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/cinema/messages/${messageId}`, { method: 'DELETE' }),
  cinemaQuickReaction: (clubId: string, emoji: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/cinema/reactions`, { method: 'POST', body: JSON.stringify({ emoji }) }),
  cinemaToken: (clubId: string) => request<CinemaToken>(`/api/clubs/${clubId}/cinema/token`),

  notifications: (offset = 0) => request<NotificationsPayload>(`/api/notifications?offset=${offset}`),
  setNotificationPreferences: (input: { club_id?: string; muted?: boolean; cinema_chat_alerts?: boolean }) =>
    request<{ ok: boolean; muted_club_ids: string[]; cinema_chat_alerts: boolean }>(
      '/api/notifications/preferences',
      { method: 'POST', body: JSON.stringify(input) },
    ),
  markNotificationsRead: (input: { all?: boolean; ids?: string[] }) =>
    request<{ ok: boolean; unread: number }>('/api/notifications/read', { method: 'POST', body: JSON.stringify(input) }),
  testPush: () =>
    request<{ ok: boolean; sent: number; failed: number; removed: number }>('/api/notifications/test', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  subscribePush: (subscription: PushSubscriptionJSON) =>
    request<{ ok: boolean }>('/api/notifications/push', {
      method: 'POST',
      body: JSON.stringify({ subscription }),
    }),
  unsubscribePush: (endpoint: string) =>
    request<{ ok: boolean }>('/api/notifications/push', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint }),
    }),
}
