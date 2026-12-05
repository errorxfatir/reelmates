import type { D1Database, Env, SessionUser } from './env'
import { ensureSchema } from './schema'
import { createRealtimeTicket, publishRealtime } from './realtime'
import { browseMovies, discoverRows, movieDetails, searchMovies, tmdbEnabled } from './movies'
import { cinemaApi, livekitEnabled } from './cinema'
import { diaryApi } from './diary'
import {
  deriveSecret,
  fromBase64,
  generateRecoveryCode,
  hashSecret,
  normalizeRecoveryCode,
  sameSecret,
  validPassword,
} from './auth-crypto'
import { clearRateLimit, clientIp, consumeRateLimit, withSecurityHeaders } from './security'
import {
  ensureReminders,
  notifyClub,
  notifyUser,
  pushEnabled,
  pushPublicKey,
  runReminders,
  sendPushToUsers,
  validTimeZone,
  type WaitUntil,
} from './notifications'

const AVATARS = ['🍿', '🎬', '🌙', '✨', '🎟️', '🎭', '🦇', '🕯️', '🎞️', '🍒', '🌹', '🔮', '🎧', '☕', '🌵', '🦊']
const ACCENTS = ['#e50914', '#d97757', '#c084fc', '#38bdf8', '#f59e0b', '#34d399', '#fb7185', '#a3a3a3']
const STATUSES = new Set(['upcoming', 'watching', 'watched'])

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', ...extra },
  })
const fail = (message: string, status = 400) => json({ error: message }, status)

function tooMany(retryAt: string | null) {
  const seconds = retryAt ? Math.max(1, Math.ceil((Date.parse(retryAt) - Date.now()) / 1000)) : 900
  return json(
    { error: 'Too many attempts. Please wait a few minutes and try again.' },
    429,
    { 'Retry-After': String(Math.min(seconds, 3600)) },
  )
}

const now = () => new Date().toISOString()

function hash(value: string) {
  let h = 0
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0
  return h
}

function cookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim())
  }
  return null
}

function requestOrigin(request: Request): string {
  return new URL(request.url).origin
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0' || hostname === '[::1]' || hostname === '::1'
}

/**
 * Mutations must come from our own origin. Local development is served by Vite
 * and proxied to the Worker, so the browser-set Origin can differ from the
 * request URL; accept it when both sides are loopback or when its host matches
 * the Host header.
 */
function cronAuthorized(request: Request, env: Env): boolean {
  const secret = (env.CRON_SECRET ?? '').trim()
  if (!secret) return true
  const authorization = request.headers.get('Authorization') ?? ''
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
  return bearer === secret || new URL(request.url).searchParams.get('token') === secret
}

function trustedOrigin(request: Request): string {
  const url = new URL(request.url)
  const originHeader = request.headers.get('Origin')
  const host = request.headers.get('Host') ?? url.host
  if (originHeader && (originHeader === url.origin || originHeader === 'https://' + host || originHeader === 'http://' + host)) {
    return originHeader
  }
  if (request.headers.get('Sec-Fetch-Site') === 'same-origin') return originHeader ?? url.origin
  if (originHeader) {
    try {
      if (isLoopback(new URL(originHeader).hostname) && isLoopback(url.hostname)) return originHeader
    } catch {
      /* fall through */
    }
  }
  return ''
}

/* ---------------------------------------------------------------- auth ---- */

const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/
const DUMMY_SALT = new Uint8Array(16)
const PASSWORD_MESSAGE = 'Use a password between 10 and 128 characters.'

async function saveRecoveryCode(db: D1Database, userId: string): Promise<string> {
  const code = generateRecoveryCode()
  const secret = await hashSecret(normalizeRecoveryCode(code))
  await db
    .prepare(
      `INSERT INTO recovery_codes (user_id, code_hash, code_salt, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, code_salt = excluded.code_salt, created_at = excluded.created_at`,
    )
    .bind(userId, secret.hash, secret.salt, now())
    .run()
  return code
}

async function passwordMatches(row: SessionUser | null, password: string): Promise<boolean> {
  if (!row?.password_hash || !row?.password_salt) {
    // Spend the same work on unknown accounts so timing does not reveal
    // whether a username exists.
    await deriveSecret(password, DUMMY_SALT)
    return false
  }
  const candidate = await deriveSecret(password, fromBase64(row.password_salt))
  return sameSecret(candidate, row.password_hash)
}

async function identify(request: Request, env: Env): Promise<SessionUser | null> {
  const token = cookie(request, 'rm_sid')
  if (!token) return null
  return await env.DB
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?')
    .bind(token, now())
    .first<SessionUser>()
}

function sessionCookie(token: string, maxAge: number, secure: boolean) {
  return `rm_sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
}

function startsSecure(request: Request): boolean {
  return requestOrigin(request).startsWith('https://') || (request.headers.get('CF-Visitor') ?? '').includes('https://')
}

async function startSession(db: D1Database, userId: string, request: Request): Promise<string> {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const expires = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString()
  await db
    .prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(token, userId, now(), expires)
    .run()
  return sessionCookie(token, 90 * 24 * 3600, startsSecure(request))
}

function sessionResponse(user: SessionUser | null, cookieValue: string, extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({ user: userCard(user ?? undefined), ...extra }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Set-Cookie': cookieValue,
    },
  })
}

/* --------------------------------------------------------------- model ---- */

interface ClubRow {
  id: string
  name: string
  description: string
  emoji: string
  invite_code: string
  created_by: string
  timezone: string
  created_at: string
}

interface EntryRow {
  id: string
  club_id: string
  movie_id: number | null
  media_type: string
  title: string
  year: number | null
  poster: string | null
  backdrop: string | null
  overview: string
  runtime: number | null
  genres: string
  rating: number | null
  release_date: string | null
  date: string
  time: string | null
  notes: string
  status: string
  added_by: string
  created_at: string
  updated_at: string
}

interface WatchRow {
  id: string
  club_id: string
  movie_id: number | null
  media_type: string
  title: string
  year: number | null
  poster: string | null
  backdrop: string | null
  overview: string
  runtime: number | null
  genres: string
  rating: number | null
  release_date: string | null
  added_by: string
  created_at: string
}

function parseGenres(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string').slice(0, 8)
  if (typeof value !== 'string') return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 8) : []
  } catch {
    return []
  }
}

function optionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function optionalText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

interface MovieInput {
  movie_id: number | null
  media_type: 'movie' | 'tv'
  title: string
  year: number | null
  poster: string | null
  backdrop: string | null
  overview: string
  runtime: number | null
  genres: string[]
  rating: number | null
  release_date: string | null
}

function readMovie(raw: unknown): MovieInput | null {
  if (!raw || typeof raw !== 'object') return null
  const input = raw as Record<string, unknown>
  const title = optionalText(input.title, 200)
  if (!title) return null
  return {
    movie_id: optionalNumber(input.movie_id),
    media_type: input.media_type === 'tv' ? 'tv' : 'movie',
    title,
    year: optionalNumber(input.year),
    poster: optionalText(input.poster, 300),
    backdrop: optionalText(input.backdrop, 300),
    overview: optionalText(input.overview, 2400) ?? '',
    runtime: optionalNumber(input.runtime),
    genres: parseGenres(input.genres),
    rating: optionalNumber(input.rating),
    release_date: optionalText(input.release_date, 10),
  }
}

function parseFavoriteGenres(value: string | string[] | null | undefined): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string').slice(0, 3)
  }
  return parseGenres(value ?? '[]').slice(0, 3)
}

function parseFavoriteMovie(value: string | MovieInput | null | undefined): MovieInput | null {
  if (!value) return null
  if (typeof value === 'object') return readMovie(value)
  try {
    return readMovie(JSON.parse(value))
  } catch {
    return null
  }
}

function readDate(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null
}

function readTime(value: unknown): string | null {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null
}

function readStatus(value: unknown, fallback = 'upcoming'): string {
  return typeof value === 'string' && STATUSES.has(value) ? value : fallback
}

function userCard(row: {
  id: string
  name: string
  username?: string | null
  avatar: string
  accent: string
  bio?: string | null
  favorite_genres?: string | string[] | null
  favorite_movie?: string | MovieInput | null
} | undefined | null) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    username: row.username ?? null,
    avatar: row.avatar,
    accent: row.accent,
    bio: row.bio ?? '',
    favorite_genres: parseFavoriteGenres(row.favorite_genres),
    favorite_movie: parseFavoriteMovie(row.favorite_movie),
  }
}

async function logActivity(db: D1Database, clubId: string, userId: string, kind: string, message: string) {
  await db
    .prepare('INSERT INTO activity (id, club_id, user_id, kind, message, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), clubId, userId, kind, message.slice(0, 240), now())
    .run()
}

async function announce(env: Env, clubId: string, actor: string) {
  if (!env.REALTIME) return
  try {
    await publishRealtime(env, `club:${clubId}`, 'changed', { clubId, actor, at: Date.now() })
  } catch {
    /* realtime is best effort; clients also poll */
  }
}

async function requireMember(db: D1Database, clubId: string, userId: string) {
  const member = await db
    .prepare('SELECT role FROM members WHERE club_id = ? AND user_id = ?')
    .bind(clubId, userId)
    .first<{ role: string }>()
  if (!member) return null
  const club = await db.prepare('SELECT * FROM clubs WHERE id = ?').bind(clubId).first<ClubRow>()
  if (!club) return null
  return { club, role: member.role }
}

function inviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)]
  return code
}

async function uniqueInviteCode(db: D1Database) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = inviteCode()
    const existing = await db.prepare('SELECT id FROM clubs WHERE invite_code = ?').bind(code).first()
    if (!existing) return code
  }
  return inviteCode() + Date.now().toString(36).slice(-2).toUpperCase()
}

async function membership(db: D1Database, clubId: string) {
  const rows = await db
    .prepare(
      `SELECT m.role, m.joined_at, u.id, u.name, u.username, u.avatar, u.accent,
              u.bio, u.favorite_genres, u.favorite_movie
       FROM members m JOIN users u ON u.id = m.user_id
       WHERE m.club_id = ? ORDER BY CASE m.role WHEN 'admin' THEN 0 ELSE 1 END, m.joined_at ASC`,
    )
    .bind(clubId)
    .all<{
      role: string
      joined_at: string
      id: string
      name: string
      username: string | null
      avatar: string
      accent: string
      bio: string | null
      favorite_genres: string | null
      favorite_movie: string | null
    }>()
  return rows.results.map((row) => ({
    id: row.id,
    name: row.name,
    username: row.username,
    avatar: row.avatar,
    accent: row.accent,
    bio: row.bio ?? '',
    favorite_genres: parseFavoriteGenres(row.favorite_genres),
    favorite_movie: parseFavoriteMovie(row.favorite_movie),
    role: row.role,
    joined_at: row.joined_at,
  }))
}

/* ------------------------------------------------------------- payload ---- */

async function clubPayload(env: Env, clubId: string, userId: string) {
  const access = await requireMember(env.DB, clubId, userId)
  if (!access) return null
  const db = env.DB
  const members = await membership(db, clubId)
  const byId = new Map(members.map((member) => [member.id, member]))
  const [entryRows, watchRows, reactionRows, pickRows, activityRows] = await Promise.all([
    db.prepare('SELECT * FROM entries WHERE club_id = ? ORDER BY date ASC, COALESCE(time, "") ASC, created_at ASC').bind(clubId).all<EntryRow>(),
    db.prepare('SELECT * FROM watchlist WHERE club_id = ? ORDER BY created_at DESC').bind(clubId).all<WatchRow>(),
    db
      .prepare(
        `SELECT r.*, u.name, u.avatar, u.accent FROM reactions r
         JOIN entries e ON e.id = r.entry_id
         JOIN users u ON u.id = r.user_id
         WHERE e.club_id = ? ORDER BY r.created_at ASC`,
      )
      .bind(clubId)
      .all<{ entry_id: string; user_id: string; rating: number | null; note: string; created_at: string; name: string; avatar: string; accent: string }>(),
    db
      .prepare(
        `SELECT p.*, u.name, u.avatar, u.accent FROM picks p
         JOIN users u ON u.id = p.picked_by WHERE p.club_id = ? ORDER BY p.ym DESC`,
      )
      .bind(clubId)
      .all<{ club_id: string; ym: string; entry_id: string; picked_by: string; created_at: string; name: string; avatar: string; accent: string }>(),
    db
      .prepare(
        `SELECT a.*, u.name, u.avatar, u.accent FROM activity a
         LEFT JOIN users u ON u.id = a.user_id WHERE a.club_id = ? ORDER BY a.created_at DESC LIMIT 60`,
      )
      .bind(clubId)
      .all<{ id: string; kind: string; message: string; created_at: string; user_id: string | null; name: string | null; avatar: string | null; accent: string | null }>(),
  ])

  const reactionsByEntry = new Map<string, any[]>()
  for (const row of reactionRows.results) {
    const list = reactionsByEntry.get(row.entry_id) ?? []
    list.push({
      user_id: row.user_id,
      rating: row.rating,
      note: row.note,
      created_at: row.created_at,
      user: { id: row.user_id, name: row.name, avatar: row.avatar, accent: row.accent },
    })
    reactionsByEntry.set(row.entry_id, list)
  }

  const entries = entryRows.results.map((row) => ({
    id: row.id,
    movie_id: row.movie_id,
    media_type: row.media_type === 'tv' ? 'tv' : 'movie',
    title: row.title,
    year: row.year,
    poster: row.poster,
    backdrop: row.backdrop,
    overview: row.overview,
    runtime: row.runtime,
    genres: parseGenres(row.genres),
    rating: row.rating,
    release_date: row.release_date,
    date: row.date,
    time: row.time,
    notes: row.notes,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    added_by: userCard(byId.get(row.added_by)),
    reactions: reactionsByEntry.get(row.id) ?? [],
  }))

  const watchlist = watchRows.results.map((row) => ({
    id: row.id,
    movie_id: row.movie_id,
    media_type: row.media_type === 'tv' ? 'tv' : 'movie',
    title: row.title,
    year: row.year,
    poster: row.poster,
    backdrop: row.backdrop,
    overview: row.overview,
    runtime: row.runtime,
    genres: parseGenres(row.genres),
    rating: row.rating,
    release_date: row.release_date,
    created_at: row.created_at,
    added_by: userCard(byId.get(row.added_by)),
  }))

  const picks = pickRows.results.map((row) => ({
    ym: row.ym,
    entry_id: row.entry_id,
    picked_by: row.picked_by,
    created_at: row.created_at,
    user: { id: row.picked_by, name: row.name, avatar: row.avatar, accent: row.accent },
  }))

  const activity = activityRows.results.map((row) => ({
    id: row.id,
    kind: row.kind,
    message: row.message,
    created_at: row.created_at,
    user:
      row.user_id && row.name
        ? { id: row.user_id, name: row.name, avatar: row.avatar ?? '🎬', accent: row.accent ?? '#e50914' }
        : null,
  }))

  return {
    club: {
      id: access.club.id,
      name: access.club.name,
      description: access.club.description,
      emoji: access.club.emoji,
      invite_code: access.club.invite_code,
      created_by: access.club.created_by,
      timezone: access.club.timezone ?? 'UTC',
      created_at: access.club.created_at,
      role: access.role,
    },
    members,
    entries,
    watchlist,
    picks,
    activity,
  }
}

/* ----------------------------------------------------------------- api ---- */

async function bootstrap(env: Env, user: SessionUser, requestedClub?: string | null) {
  const db = env.DB
  const clubRows = await db
    .prepare(
      `SELECT c.*, m.role FROM clubs c JOIN members m ON m.club_id = c.id
       WHERE m.user_id = ? ORDER BY c.created_at ASC`,
    )
    .bind(user.id)
    .all<ClubRow & { role: string }>()

  const today = new Date().toISOString().slice(0, 10)
  // The club the client is about to show travels with this response, so the
  // first screen costs one round trip instead of two.
  const [clubs, payload] = await Promise.all([
    Promise.all(
      clubRows.results.map(async (club) => {
        const [members, next, count, cinema] = await Promise.all([
          membership(db, club.id),
          db
            .prepare(
              `SELECT id, title, date, time, poster, backdrop, year, rating, status FROM entries
               WHERE club_id = ? AND date >= ? ORDER BY date ASC, COALESCE(time, "") ASC LIMIT 1`,
            )
            .bind(club.id, today)
            .first(),
          db.prepare('SELECT COUNT(*) AS total FROM entries WHERE club_id = ?').bind(club.id).first<{ total: number }>(),
          db
            .prepare("SELECT id FROM cinema_sessions WHERE club_id = ? AND status <> 'ended' LIMIT 1")
            .bind(club.id)
            .first(),
        ])
        return {
          id: club.id,
          name: club.name,
          description: club.description,
          emoji: club.emoji,
          invite_code: club.invite_code,
          timezone: club.timezone ?? 'UTC',
          role: club.role,
          created_at: club.created_at,
          member_count: members.length,
          members,
          entry_count: count?.total ?? 0,
          cinema_active: Boolean(cinema),
          next: next ?? null,
        }
      }),
    ),
    requestedClub && clubRows.results.some((club) => club.id === requestedClub)
      ? clubPayload(env, requestedClub, user.id)
      : Promise.resolve(null),
  ])

  return {
    user: userCard(user),
    email: null,
    clubs,
    features: { tmdb: tmdbEnabled(env), livekit: livekitEnabled(env) },
    ...(payload ? { payload } : {}),
  }
}

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10)
}

function shiftDay(key: string, days: number) {
  const date = new Date(key + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return dayKey(date)
}

/** 53 full Sunday-to-Saturday weeks ending with the current week. */
function habitRange() {
  const today = dayKey(new Date())
  const current = new Date(today + 'T00:00:00Z')
  const from = shiftDay(today, -current.getUTCDay() - 52 * 7)
  return { from, today }
}

function habitStreaks(active: Set<string>, from: string, today: string) {
  let longest = 0
  let run = 0
  for (let day = from; day <= today; day = shiftDay(day, 1)) {
    run = active.has(day) ? run + 1 : 0
    longest = Math.max(longest, run)
  }
  let current = 0
  let cursor = active.has(today) ? today : shiftDay(today, -1)
  while (active.has(cursor)) {
    current += 1
    cursor = shiftDay(cursor, -1)
  }
  return { current, longest }
}

function movieValues(movie: MovieInput) {
  return [
    movie.movie_id,
    movie.media_type,
    movie.title,
    movie.year,
    movie.poster,
    movie.backdrop,
    movie.overview,
    movie.runtime,
    JSON.stringify(movie.genres),
    movie.rating,
    movie.release_date,
  ]
}

async function findDuplicate(db: D1Database, clubId: string, movie: MovieInput, date: string) {
  if (movie.movie_id !== null) {
    const row = await db
      .prepare('SELECT id FROM entries WHERE club_id = ? AND movie_id = ? AND media_type = ? AND date = ?')
      .bind(clubId, movie.movie_id, movie.media_type, date)
      .first()
    if (row) return row
  }
  return await db
    .prepare('SELECT id FROM entries WHERE club_id = ? AND LOWER(title) = LOWER(?) AND media_type = ? AND date = ?')
    .bind(clubId, movie.title, movie.media_type, date)
    .first()
}

async function api(request: Request, env: Env, ctx?: WaitUntil): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '') || '/api'
  const method = request.method.toUpperCase()
  const db = env.DB

  if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
    const length = Number(request.headers.get('content-length') ?? '0')
    if (Number.isFinite(length) && length > 256 * 1024) return fail('Request too large.', 413)
    const type = (request.headers.get('content-type') ?? '').toLowerCase()
    if (length > 0 && !type.startsWith('application/json')) {
      return fail('Content-Type must be application/json.', 415)
    }
  }

  if (path === '/api/health') return json({ ok: true })

  await ensureSchema(db)

  if (path === '/api/status' && method === 'GET') {
    const row = await db
      .prepare("SELECT value FROM system_state WHERE key = 'last_reminder_run'")
      .first<{ value: string }>()
    const lastRun = row?.value.split('|')[0] ?? null
    const age = lastRun && Number.isFinite(Date.parse(lastRun))
      ? Math.max(0, Math.floor((Date.now() - Date.parse(lastRun)) / 1000))
      : null
    return json({
      scheduled_at: row?.value ?? null,
      last_run_at: lastRun,
      scheduler_age_seconds: age,
      scheduler_stale: age === null || age > 15 * 60,
      push_enabled: pushEnabled(env),
      cron_requires_secret: Boolean((env.CRON_SECRET ?? '').trim()),
    })
  }

  // Sites cannot attach a Cloudflare cron trigger, so an external scheduler
  // calls this idempotent endpoint. Per-caller throttling prevents one noisy
  // client from starving the real scheduler; an optional CRON_SECRET adds
  // authentication without breaking existing schedulers.
  if (path === '/api/cron/reminders' && (method === 'POST' || method === 'GET')) {
    if (!cronAuthorized(request, env)) return fail('Unauthorized', 401)
    const ip = clientIp(request)
    const limited = await consumeRateLimit(db, ip ? `cron:reminders:ip:${ip}` : 'cron:reminders:local', 1, 60 * 1000)
    if (!limited.allowed) return json({ ok: true, skipped: true })
    const created = await runReminders(env, ctx)
    const stamp = new Date().toISOString()
    await db
      .prepare(
        `INSERT INTO system_state (key, value, updated_at) VALUES ('last_reminder_run', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .bind(`${stamp}|${created}`, stamp)
      .run()
    return json({ ok: true, created })
  }

  if (path === '/api/session' && method === 'GET') {
    const user = await identify(request, env)
    return json({ user: userCard(user ?? undefined) })
  }

  if (path === '/api/auth/register' && method === 'POST') {
    if (!trustedOrigin(request)) return fail('Cross-origin request rejected', 403)
    const ip = clientIp(request)
    if (ip) {
      const limited = await consumeRateLimit(db, `register:ip:${ip}`, 20, 60 * 60 * 1000)
      if (!limited.allowed) return tooMany(limited.retryAt)
    }
    const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown } | null
    const rawUsername = typeof body?.username === 'string' ? body.username.trim() : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    if (!USERNAME_PATTERN.test(rawUsername)) {
      return fail('Usernames are 3–20 letters, numbers or underscores.')
    }
    if (!validPassword(password)) return fail(PASSWORD_MESSAGE)
    const username = rawUsername.toLowerCase()
    const existing = await db.prepare('SELECT id FROM users WHERE username = ?').bind(username).first()
    if (existing) return fail('That username is taken.', 409)
    const id = 'u_' + crypto.randomUUID()
    const secret = await hashSecret(password)
    try {
      await db
        .prepare(
          'INSERT INTO users (id, name, username, password_hash, password_salt, avatar, accent, picture, is_guest, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)',
        )
        .bind(
          id,
          rawUsername.slice(0, 60),
          username,
          secret.hash,
          secret.salt,
          AVATARS[hash(id) % AVATARS.length],
          ACCENTS[hash(id) % ACCENTS.length],
          now(),
        )
        .run()
    } catch {
      return fail('That username is taken.', 409)
    }
    const user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<SessionUser>()
    const recoveryCode = await saveRecoveryCode(db, id)
    return sessionResponse(user, await startSession(db, id, request), { recovery_code: recoveryCode })
  }

  if (path === '/api/auth/login' && method === 'POST') {
    if (!trustedOrigin(request)) return fail('Cross-origin request rejected', 403)
    const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown } | null
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    if (!username || !password) return fail('Enter your username and password.')
    if (password.length > 128) return fail('Wrong username or password.', 401)
    const ip = clientIp(request)
    if (ip) {
      const limited = await consumeRateLimit(db, `login:ip:${ip}`, 50, 15 * 60 * 1000)
      if (!limited.allowed) return tooMany(limited.retryAt)
    }
    const userKey = `login:user:${username}`
    const limited = await consumeRateLimit(db, userKey, 8, 15 * 60 * 1000)
    if (!limited.allowed) return tooMany(limited.retryAt)
    const row = await db.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<SessionUser>()
    if (!(await passwordMatches(row, password))) return fail('Wrong username or password.', 401)
    await clearRateLimit(db, userKey)
    return sessionResponse(row, await startSession(db, row!.id, request))
  }

  if (path === '/api/auth/recover' && method === 'POST') {
    if (!trustedOrigin(request)) return fail('Cross-origin request rejected', 403)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
    const code = normalizeRecoveryCode(body?.code)
    const password = body?.new_password
    if (!username || code.length !== 16 || !validPassword(password)) {
      return fail('Enter your username, recovery code and a new password.')
    }
    const ip = clientIp(request)
    if (ip) {
      const limited = await consumeRateLimit(db, `recover:ip:${ip}`, 20, 15 * 60 * 1000)
      if (!limited.allowed) return tooMany(limited.retryAt)
    }
    const userKey = `recover:user:${username}`
    const limited = await consumeRateLimit(db, userKey, 5, 15 * 60 * 1000)
    if (!limited.allowed) return tooMany(limited.retryAt)
    const row = await db.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<SessionUser>()
    if (!row) {
      await deriveSecret(code, DUMMY_SALT)
      return fail('That recovery code is not valid.', 401)
    }
    const saved = await db.prepare('SELECT * FROM recovery_codes WHERE user_id = ?').bind(row.id).first<{
      code_hash: string
      code_salt: string
    }>()
    if (!saved) {
      await deriveSecret(code, DUMMY_SALT)
      return fail('That recovery code is not valid.', 401)
    }
    const candidate = await deriveSecret(code, fromBase64(saved.code_salt))
    if (!sameSecret(candidate, saved.code_hash)) return fail('That recovery code is not valid.', 401)
    const secret = await hashSecret(password)
    await db
      .prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?')
      .bind(secret.hash, secret.salt, row.id)
      .run()
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.id).run()
    await db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(row.id).run()
    const recoveryCode = await saveRecoveryCode(db, row.id)
    await clearRateLimit(db, userKey)
    return sessionResponse(row, await startSession(db, row.id, request), { recovery_code: recoveryCode })
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    if (!trustedOrigin(request)) return fail('Cross-origin request rejected', 403)
    const token = cookie(request, 'rm_sid')
    if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run()
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Set-Cookie': sessionCookie('', 0, startsSecure(request)),
      },
    })
  }

  const user = await identify(request, env)
  if (!user) return fail('Sign in required', 401)

  if (method !== 'GET' && !trustedOrigin(request)) return fail('Cross-origin request rejected', 403)

  if (path === '/api/locate' && method === 'GET') {
    const entryId = url.searchParams.get('entry') ?? ''
    const messageId = url.searchParams.get('message') ?? ''
    let clubId: string | null = null
    if (entryId) {
      const row = await db.prepare('SELECT club_id FROM entries WHERE id = ?').bind(entryId).first<{ club_id: string }>()
      clubId = row?.club_id ?? null
    } else if (messageId) {
      const row = await db
        .prepare('SELECT club_id FROM cinema_messages WHERE id = ?')
        .bind(messageId)
        .first<{ club_id: string }>()
      clubId = row?.club_id ?? null
    }
    if (!clubId || !(await requireMember(db, clubId, user.id))) return fail('Not found', 404)
    return json({ club_id: clubId })
  }

  if (path === '/api/auth/password' && method === 'PATCH') {
    const userKey = `password:${user.id}`
    const limited = await consumeRateLimit(db, userKey, 5, 15 * 60 * 1000)
    if (!limited.allowed) return tooMany(limited.retryAt)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const current = typeof body?.current_password === 'string' ? body.current_password : ''
    const next = body?.new_password
    if (!validPassword(next)) return fail(PASSWORD_MESSAGE)
    if (current === next) return fail('Choose a password you have not already used.')
    if (!(await passwordMatches(user, current))) return fail('Your current password is not correct.', 401)
    const secret = await hashSecret(next)
    const token = cookie(request, 'rm_sid')
    await db
      .prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?')
      .bind(secret.hash, secret.salt, user.id)
      .run()
    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').bind(user.id, token ?? '').run()
    await clearRateLimit(db, userKey)
    return json({ ok: true })
  }

  if (path === '/api/auth/recovery' && method === 'POST') {
    const userKey = `recovery:generate:${user.id}`
    const limited = await consumeRateLimit(db, userKey, 10, 60 * 60 * 1000)
    if (!limited.allowed) return tooMany(limited.retryAt)
    const body = (await request.json().catch(() => null)) as { password?: unknown } | null
    const password = typeof body?.password === 'string' ? body.password : ''
    if (!(await passwordMatches(user, password))) return fail('Your password is not correct.', 401)
    const recoveryCode = await saveRecoveryCode(db, user.id)
    return json({ recovery_code: recoveryCode })
  }

  if (path === '/api/movies/search' && method === 'GET') {
    const result = await searchMovies(env, url.searchParams.get('q') ?? '')
    return json(result)
  }
  if (path === '/api/movies/discover' && method === 'GET') {
    return json(await discoverRows(env))
  }
  if (path === '/api/movies/browse' && method === 'GET') {
    const category = url.searchParams.get('category') ?? ''
    const sort = url.searchParams.get('sort') ?? 'popular'
    return json(await browseMovies(env, category, sort))
  }
  const movieMatch = path.match(/^\/api\/movies\/(\d+)$/)
  if (movieMatch && method === 'GET') {
    const mediaType = url.searchParams.get('type') === 'tv' ? 'tv' : 'movie'
    const movie = await movieDetails(env, Number(movieMatch[1]), mediaType)
    return movie ? json({ movie }) : fail('Title not found', 404)
  }

  const cinemaResponse = await cinemaApi(request, env, user, ctx)
  if (cinemaResponse) return cinemaResponse

  const diaryResponse = await diaryApi(request, env, user)
  if (diaryResponse) return diaryResponse

  if (path === '/api/bootstrap' && method === 'GET') {
    return json(await bootstrap(env, user, url.searchParams.get('club')))
  }

  if (path === '/api/habits' && method === 'GET') {
    const { from, today } = habitRange()
    const rows = await db
      .prepare(
        `SELECT e.date AS date, COUNT(*) AS count FROM entries e
         JOIN members m ON m.club_id = e.club_id AND m.user_id = ?
         WHERE e.status = 'watched' AND e.date >= ? AND e.date <= ?
           AND e.date >= substr(m.joined_at, 1, 10)
         GROUP BY e.date ORDER BY e.date ASC`,
      )
      .bind(user.id, from, today)
      .all<{ date: string; count: number }>()
    const days = rows.results.map((row) => ({ date: row.date, count: Number(row.count) }))
    const active = new Set(days.map((day) => day.date))
    const streaks = habitStreaks(active, from, today)
    return json({
      from,
      today,
      days,
      total: days.reduce((sum, day) => sum + day.count, 0),
      active_days: days.length,
      current_streak: streaks.current,
      longest_streak: streaks.longest,
    })
  }

  if (path === '/api/notifications' && method === 'GET') {
    await ensureReminders(env, ctx, user.id)
    const rawOffset = Number(url.searchParams.get('offset') ?? '0')
    const offset = Number.isFinite(rawOffset) ? Math.min(10_000, Math.max(0, Math.floor(rawOffset))) : 0
    const limit = 30
    const [rows, unread, muted] = await Promise.all([
      db.prepare(
        `SELECT id, kind, title, body, link, club_id, created_at, read_at
         FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      )
        .bind(user.id, limit + 1, offset)
        .all<{
          id: string
          kind: string
          title: string
          body: string
          link: string
          club_id: string | null
          created_at: string
          read_at: string | null
        }>(),
      db.prepare('SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL')
        .bind(user.id)
        .first<{ total: number }>(),
      db.prepare('SELECT club_id FROM notification_mutes WHERE user_id = ?')
        .bind(user.id)
        .all<{ club_id: string }>(),
    ])
    return json({
      items: rows.results.slice(0, limit).map((row) => ({
        ...row,
        read: Boolean(row.read_at),
      })),
      unread: unread?.total ?? 0,
      has_more: rows.results.length > limit,
      push_enabled: pushEnabled(env),
      push_public_key: pushPublicKey(env),
      muted_club_ids: muted.results.map((row) => row.club_id),
      cinema_chat_alerts: user.cinema_chat_alerts !== 0,
    })
  }

  if (path === '/api/notifications/preferences' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as {
      club_id?: unknown
      muted?: unknown
      cinema_chat_alerts?: unknown
    } | null
    if (typeof body?.club_id === 'string' && body.club_id.length >= 6 && body.club_id.length <= 64) {
      const clubId = body.club_id
      const access = await requireMember(db, clubId, user.id)
      if (!access) return fail('Club not found', 404)
      if (body.muted === true) {
        await db
          .prepare('INSERT OR IGNORE INTO notification_mutes (user_id, club_id, created_at) VALUES (?, ?, ?)')
          .bind(user.id, clubId, now())
          .run()
      } else if (body.muted === false) {
        await db
          .prepare('DELETE FROM notification_mutes WHERE user_id = ? AND club_id = ?')
          .bind(user.id, clubId)
          .run()
      }
    }
    if (typeof body?.cinema_chat_alerts === 'boolean') {
      await db
        .prepare('UPDATE users SET cinema_chat_alerts = ? WHERE id = ?')
        .bind(body.cinema_chat_alerts ? 1 : 0, user.id)
        .run()
    }
    const [muted, row] = await Promise.all([
      db.prepare('SELECT club_id FROM notification_mutes WHERE user_id = ?').bind(user.id).all<{ club_id: string }>(),
      db.prepare('SELECT cinema_chat_alerts FROM users WHERE id = ?').bind(user.id).first<{ cinema_chat_alerts: number }>(),
    ])
    return json({
      ok: true,
      muted_club_ids: muted.results.map((item) => item.club_id),
      cinema_chat_alerts: row?.cinema_chat_alerts !== 0,
    })
  }

  if (path === '/api/notifications/read' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as { all?: unknown; ids?: unknown } | null
    const stamp = now()
    if (body?.all === true) {
      await db.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id = ?').bind(stamp, user.id).run()
    } else if (Array.isArray(body?.ids)) {
      const ids = body.ids.filter((id): id is string => typeof id === 'string').slice(0, 100)
      if (ids.length > 0) {
        const placeholders = ids.map(() => '?').join(', ')
        await db
          .prepare(`UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id = ? AND id IN (${placeholders})`)
          .bind(stamp, user.id, ...ids)
          .run()
      }
    }
    const unread = await db
      .prepare('SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL')
      .bind(user.id)
      .first<{ total: number }>()
    return json({ ok: true, unread: unread?.total ?? 0 })
  }

  if (path === '/api/notifications/read-link' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as { link?: unknown } | null
    const link = typeof body?.link === 'string' ? body.link.slice(0, 500) : ''
    if (link) {
      await db
        .prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id = ? AND link = ?')
        .bind(now(), user.id, link)
        .run()
    }
    const unread = await db
      .prepare('SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL')
      .bind(user.id)
      .first<{ total: number }>()
    return json({ ok: true, unread: unread?.total ?? 0 })
  }

  if (path === '/api/notifications/test' && method === 'POST') {
    if (!pushEnabled(env)) return fail('Browser alerts are not configured yet.', 400)
    const limited = await consumeRateLimit(db, `push:test:${user.id}`, 3, 60 * 60 * 1000)
    if (!limited.allowed) return tooMany(limited.retryAt)
    const delivery = await sendPushToUsers(env, [user.id], {
      title: 'REELMATES test notification',
      body: 'Browser alerts are working. Club activity will arrive here.',
      url: '/',
      tag: 'reelmates:test',
    })
    return json({ ok: true, ...delivery })
  }

  if (path === '/api/notifications/push' && method === 'POST') {
    const limited = await consumeRateLimit(db, `push:${user.id}`, 20, 60 * 60 * 1000)
    if (!limited.allowed) return tooMany(limited.retryAt)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const subscription = body?.subscription as Record<string, unknown> | undefined
    const keys = subscription?.keys as Record<string, unknown> | undefined
    const endpoint = typeof subscription?.endpoint === 'string' ? subscription.endpoint.trim() : ''
    const p256dh = typeof keys?.p256dh === 'string' ? keys.p256dh.trim() : ''
    const auth = typeof keys?.auth === 'string' ? keys.auth.trim() : ''
    let parsed: URL | null = null
    try {
      parsed = new URL(endpoint)
    } catch {
      return fail('That push subscription is not valid.')
    }
    const host = parsed.hostname.toLowerCase()
    const isPrivate =
      parsed.protocol !== 'https:' ||
      host === 'localhost' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    if (isPrivate || endpoint.length > 1000 || p256dh.length < 40 || p256dh.length > 200 || auth.length < 8 || auth.length > 100) {
      return fail('That push subscription is not valid.')
    }
    const existing = await db
      .prepare('SELECT user_id FROM push_subscriptions WHERE endpoint = ?')
      .bind(endpoint)
      .first<{ user_id: string }>()
    if (existing && existing.user_id !== user.id) return fail('That push subscription is not valid.', 400)
    if (!existing) {
      const count = await db.prepare('SELECT COUNT(*) AS total FROM push_subscriptions WHERE user_id = ?').bind(user.id).first<{ total: number }>()
      if ((count?.total ?? 0) >= 10) return fail('Too many notification devices for this account.', 429)
    }
    const stamp = now()
    await db
      .prepare(
        `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
         auth = excluded.auth, updated_at = excluded.updated_at`,
      )
      .bind(crypto.randomUUID(), user.id, endpoint, p256dh, auth, stamp, stamp)
      .run()
    return json({ ok: true })
  }

  if (path === '/api/notifications/push' && method === 'DELETE') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : ''
    if (endpoint) {
      await db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').bind(user.id, endpoint).run()
    }
    return json({ ok: true })
  }

  if (path === '/api/me/timezone' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const timezone = validTimeZone(body?.timezone)
    if (!timezone) return fail('Unknown timezone.')
    await db.prepare('UPDATE users SET timezone = ? WHERE id = ?').bind(timezone, user.id).run()
    return json({ ok: true, timezone })
  }

  if (path === '/api/me' && method === 'PATCH') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const name = optionalText(body?.name, 60)
    if (!name) return fail('A display name is required')
    const avatar = optionalText(body?.avatar, 8)
    const accent = optionalText(body?.accent, 20)
    const bio = typeof body?.bio === 'string' ? body.bio.trim().slice(0, 200) : null
    const favoriteGenres = Array.isArray(body?.favorite_genres)
      ? JSON.stringify(
          body.favorite_genres
            .filter((genre): genre is string => typeof genre === 'string')
            .map((genre) => genre.trim())
            .filter((genre) => genre.length > 0 && genre.length <= 30)
            .slice(0, 3),
        )
      : null
    const favoriteMovie =
      body && Object.prototype.hasOwnProperty.call(body, 'favorite_movie')
        ? body.favorite_movie === null
          ? null
          : readMovie(body.favorite_movie)
        : undefined
    await db
      .prepare(
        `UPDATE users SET name = ?, avatar = COALESCE(?, avatar), accent = COALESCE(?, accent),
         bio = COALESCE(?, bio), favorite_genres = COALESCE(?, favorite_genres),
         favorite_movie = CASE WHEN ? = 1 THEN ? ELSE favorite_movie END
         WHERE id = ?`,
      )
      .bind(
        name,
        avatar,
        accent && /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : null,
        bio,
        favoriteGenres,
        favoriteMovie !== undefined ? 1 : 0,
        favoriteMovie ? JSON.stringify(favoriteMovie) : null,
        user.id,
      )
      .run()
    const updated = await db.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first<SessionUser>()
    return json({ user: userCard(updated ?? undefined) })
  }

  if (path === '/api/clubs' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const name = optionalText(body?.name, 60)
    if (!name) return fail('Give your movie club a name')
    const emoji = optionalText(body?.emoji, 8) ?? '🎬'
    const description = optionalText(body?.description, 160) ?? ''
    const id = crypto.randomUUID()
    const code = await uniqueInviteCode(db)
    const timezone = validTimeZone(user.timezone) ?? 'UTC'
    await db
      .prepare('INSERT INTO clubs (id, name, description, emoji, invite_code, created_by, timezone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, name, description, emoji, code, user.id, timezone, now())
      .run()
    await db
      .prepare("INSERT INTO members (club_id, user_id, role, joined_at) VALUES (?, ?, 'admin', ?)")
      .bind(id, user.id, now())
      .run()
    await logActivity(db, id, user.id, 'club', `created ${name}`)
    return json({ club: { id, name, emoji, invite_code: code, role: 'admin' } })
  }

  if (path === '/api/clubs/join' && method === 'POST') {
    const ip = clientIp(request)
    if (ip) {
      const limited = await consumeRateLimit(db, `join:ip:${ip}`, 30, 10 * 60 * 1000)
      if (!limited.allowed) return tooMany(limited.retryAt)
    }
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const code = optionalText(body?.code, 12)?.toUpperCase()
    if (!code) return fail('An invitation code is required')
    const club = await db.prepare('SELECT * FROM clubs WHERE invite_code = ?').bind(code).first<ClubRow>()
    if (!club) return fail('That invitation code is not valid', 404)
    const existing = await db
      .prepare('SELECT role FROM members WHERE club_id = ? AND user_id = ?')
      .bind(club.id, user.id)
      .first()
    if (!existing) {
      await db
        .prepare("INSERT INTO members (club_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)")
        .bind(club.id, user.id, now())
        .run()
      await db
        .prepare("DELETE FROM notifications WHERE user_id = ? AND kind = 'invite' AND entity_id = ?")
        .bind(user.id, club.id)
        .run()
      await logActivity(db, club.id, user.id, 'member', `${user.name} joined the club`)
      await notifyClub(env, ctx, {
        clubId: club.id,
        actorId: user.id,
        kind: 'member',
        title: `${user.name} joined ${club.name}`,
        body: 'They accepted your invitation and can now see the calendar.',
        link: '/clubs',
        entityId: club.id,
      })
      await announce(env, club.id, user.id)
    }
    return json({ club: { id: club.id, name: club.name, emoji: club.emoji } })
  }

  const clubMatch = path.match(/^\/api\/clubs\/([A-Za-z0-9-]{6,64})$/)
  if (clubMatch) {
    const clubId = clubMatch[1]
    if (method === 'GET') {
      const payload = await clubPayload(env, clubId, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }
    if (method === 'PATCH') {
      const access = await requireMember(db, clubId, user.id)
      if (!access) return fail('Club not found', 404)
      if (access.role !== 'admin') return fail('Only admins can edit club settings', 403)
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const name = optionalText(body?.name, 60) ?? access.club.name
      const emoji = optionalText(body?.emoji, 8) ?? access.club.emoji
      const description = body && 'description' in body ? optionalText(body.description, 160) ?? '' : access.club.description
      const timezone = body && 'timezone' in body ? validTimeZone(body.timezone) : (access.club.timezone ?? 'UTC')
      if (!timezone) return fail('Choose a valid timezone for the club.')
      await db.prepare('UPDATE clubs SET name = ?, emoji = ?, description = ?, timezone = ? WHERE id = ?').bind(name, emoji, description, timezone, clubId).run()
      await logActivity(db, clubId, user.id, 'club', `${user.name} updated the club details`)
      await notifyClub(env, ctx, {
        clubId,
        actorId: user.id,
        kind: 'club',
        title: `${user.name} updated ${name}`,
        body: 'The club name, emblem or description changed.',
        link: '/clubs',
        entityId: clubId,
      })
      await announce(env, clubId, user.id)
      return json({ ok: true })
    }
  }

  const clubChildren = path.match(/^\/api\/clubs\/([A-Za-z0-9-]{6,64})\/([a-z-]+)$/)
  if (clubChildren) {
    const clubId = clubChildren[1]
    const resource = clubChildren[2]
    const access = await requireMember(db, clubId, user.id)
    if (!access) return fail('Club not found', 404)

    if (resource === 'entries' && method === 'POST') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const movie = readMovie(body?.movie)
      const date = readDate(body?.date)
      if (!movie) return fail('Choose a title first')
      if (!date) return fail('Choose a date for the movie night')
      const time = readTime(body?.time)
      const notes = optionalText(body?.notes, 1200) ?? ''
      const status = readStatus(body?.status)
      const duplicate = await findDuplicate(db, clubId, movie, date)
      if (duplicate) return fail('That title is already scheduled on this date', 409)
      const id = crypto.randomUUID()
      await db
        .prepare(
          `INSERT INTO entries (id, club_id, movie_id, media_type, title, year, poster, backdrop, overview, runtime, genres, rating, release_date, date, time, notes, status, added_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, clubId, ...movieValues(movie), date, time, notes, status, user.id, now(), now())
        .run()
      await logActivity(db, clubId, user.id, 'entry', `${user.name} scheduled ${movie.title}`)
      await notifyClub(env, ctx, {
        clubId,
        actorId: user.id,
        kind: 'entry',
        title: `${user.name} scheduled ${movie.title}`,
        body: `${date}${time ? ` · ${time}` : ''}`,
        link: `/calendar?entry=${id}`,
        entityId: id,
      })
      await announce(env, clubId, user.id)
      const payload = await clubPayload(env, clubId, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }

    if (resource === 'watchlist' && method === 'POST') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const movie = readMovie(body?.movie)
      if (!movie) return fail('Choose a title first')
      const existing = movie.movie_id !== null
        ? await db.prepare('SELECT id FROM watchlist WHERE club_id = ? AND movie_id = ? AND media_type = ?').bind(clubId, movie.movie_id, movie.media_type).first()
        : await db.prepare('SELECT id FROM watchlist WHERE club_id = ? AND LOWER(title) = LOWER(?) AND media_type = ?').bind(clubId, movie.title, movie.media_type).first()
      if (existing) return fail('That title is already on the watchlist', 409)
      await db
        .prepare(
          `INSERT INTO watchlist (id, club_id, movie_id, media_type, title, year, poster, backdrop, overview, runtime, genres, rating, release_date, added_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(crypto.randomUUID(), clubId, ...movieValues(movie), user.id, now())
        .run()
      await logActivity(db, clubId, user.id, 'watchlist', `${user.name} added ${movie.title} to the watchlist`)
      await notifyClub(env, ctx, {
        clubId,
        actorId: user.id,
        kind: 'watchlist',
        title: `${user.name} added ${movie.title}`,
        body: 'A new title is waiting on the club watchlist.',
        link: '/watchlist',
      })
      await announce(env, clubId, user.id)
      const payload = await clubPayload(env, clubId, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }

    if (resource === 'invite' && method === 'POST') {
      if (access.role !== 'admin') return fail('Only admins can rotate the invitation code', 403)
      const code = await uniqueInviteCode(db)
      await db.prepare('UPDATE clubs SET invite_code = ? WHERE id = ?').bind(code, clubId).run()
      await db
        .prepare("UPDATE notifications SET link = ? WHERE kind = 'invite' AND entity_id = ? AND club_id IS NULL")
        .bind(`/join/${code}`, clubId)
        .run()
      await logActivity(db, clubId, user.id, 'club', `${user.name} created a new invitation code`)
      return json({ invite_code: code })
    }

    if (resource === 'invitations' && method === 'POST') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const username = optionalText(body?.username, 40)?.replace(/^@/, '')
      if (!username) return fail('Enter a username to invite.')
      const target = await db
        .prepare('SELECT id, name, username FROM users WHERE LOWER(username) = LOWER(?)')
        .bind(username)
        .first<{ id: string; name: string; username: string }>()
      if (!target) return fail('No member with that username exists yet.', 404)
      const already = await db
        .prepare('SELECT role FROM members WHERE club_id = ? AND user_id = ?')
        .bind(clubId, target.id)
        .first()
      if (already) return fail('They are already in this club.', 409)
      // Refresh a previous invitation instead of silently doing nothing.
      await db
        .prepare("DELETE FROM notifications WHERE user_id = ? AND kind = 'invite' AND entity_id = ?")
        .bind(target.id, clubId)
        .run()
      await notifyUser(env, ctx, {
        userId: target.id,
        clubId: null,
        actorId: user.id,
        kind: 'invite',
        title: `${access.club.name} invited you`,
        body: `${user.name} invited you to join ${access.club.name}.`,
        link: `/join/${access.club.invite_code}`,
        entityId: clubId,
        dedupeKey: `invite:${clubId}:${target.id}`,
      })
      return json({ ok: true })
    }

    if (resource === 'picks' && method === 'POST') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const ym = optionalText(body?.ym, 7)
      const entryId = optionalText(body?.entryId, 64)
      if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return fail('Pick a month')
      if (!entryId) return fail('Pick a movie first')
      const entry = await db.prepare('SELECT id, title, date FROM entries WHERE id = ? AND club_id = ?').bind(entryId, clubId).first<{ id: string; title: string; date: string }>()
      if (!entry || !entry.date.startsWith(ym)) return fail('That movie is not scheduled in this month', 400)
      await db
        .prepare('INSERT INTO picks (club_id, ym, entry_id, picked_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(club_id, ym) DO UPDATE SET entry_id = excluded.entry_id, picked_by = excluded.picked_by, created_at = excluded.created_at')
        .bind(clubId, ym, entryId, user.id, now())
        .run()
      await logActivity(db, clubId, user.id, 'pick', `${user.name} chose ${entry.title} as movie of the month`)
      await notifyClub(env, ctx, {
        clubId,
        actorId: user.id,
        kind: 'entry',
        title: `${user.name} picked ${entry.title}`,
        body: 'It is now the movie of the month.',
        link: `/calendar?entry=${entryId}`,
        entityId: entryId,
      })
      await announce(env, clubId, user.id)
      const payload = await clubPayload(env, clubId, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }

    if (resource === 'picks' && method === 'DELETE') {
      const ym = url.searchParams.get('ym') ?? ''
      if (!/^\d{4}-\d{2}$/.test(ym)) return fail('Pick a month')
      await db.prepare('DELETE FROM picks WHERE club_id = ? AND ym = ?').bind(clubId, ym).run()
      await announce(env, clubId, user.id)
      const payload = await clubPayload(env, clubId, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }

    if (resource === 'members' && method === 'GET') {
      return json({ members: await membership(db, clubId) })
    }
  }

  const memberMatch = path.match(/^\/api\/clubs\/([A-Za-z0-9-]{6,64})\/members\/([A-Za-z0-9_-]+)$/)
  if (memberMatch && (method === 'PATCH' || method === 'DELETE')) {
    const clubId = memberMatch[1]
    const target = memberMatch[2] === 'me' ? user.id : memberMatch[2]
    const access = await requireMember(db, clubId, user.id)
    if (!access) return fail('Club not found', 404)
    const isSelf = target === user.id
    if (!isSelf && access.role !== 'admin') return fail('Only admins can manage members', 403)
    const all = await membership(db, clubId)
    const admins = all.filter((member) => member.role === 'admin')
    const targetMember = all.find((member) => member.id === target)
    if (!targetMember) return fail('Member not found', 404)

    if (method === 'PATCH') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const role = body?.role === 'admin' ? 'admin' : 'member'
      if (targetMember.role === 'admin' && role === 'member' && admins.length === 1) {
        return fail('A club needs at least one admin', 400)
      }
      await db.prepare('UPDATE members SET role = ? WHERE club_id = ? AND user_id = ?').bind(role, clubId, target).run()
      await logActivity(db, clubId, user.id, 'member', `${user.name} made ${targetMember.name} ${role === 'admin' ? 'an admin' : 'a member'}`)
      await notifyClub(env, ctx, {
        clubId,
        actorId: user.id,
        kind: 'member',
        title: `${targetMember.name} is now ${role === 'admin' ? 'an admin' : 'a member'}`,
        body: `${user.name} updated the club roles.`,
        link: '/clubs',
        entityId: clubId,
      })
      await announce(env, clubId, user.id)
      return json({ ok: true })
    }

    if (targetMember.role === 'admin' && admins.length === 1 && all.length > 1) {
      return fail('Promote someone else to admin before leaving', 400)
    }
    await db.prepare('DELETE FROM members WHERE club_id = ? AND user_id = ?').bind(clubId, target).run()
    await db
      .prepare("DELETE FROM notifications WHERE user_id = ? AND kind = 'invite' AND entity_id = ?")
      .bind(target, clubId)
      .run()
    await logActivity(db, clubId, user.id, 'member', isSelf ? `${user.name} left the club` : `${user.name} removed ${targetMember.name}`)
    if (!isSelf) {
      await notifyUser(env, ctx, {
        userId: target,
        clubId: null,
        actorId: user.id,
        kind: 'member',
        title: `You were removed from ${access.club.name}`,
        body: `${user.name} removed you from the club.`,
        link: '/clubs',
        entityId: clubId,
      })
    }
    await notifyClub(env, ctx, {
      clubId,
      actorId: user.id,
      kind: 'member',
      title: isSelf ? `${user.name} left ${access.club.name}` : `${targetMember.name} was removed`,
      body: isSelf ? 'The club membership changed.' : `${user.name} removed them from the club.`,
      link: '/clubs',
      entityId: clubId,
    })
    if (targetMember.role === 'admin') {
      const next = all.find((member) => member.id !== target)
      if (next) await db.prepare("UPDATE members SET role = 'admin' WHERE club_id = ? AND user_id = ?").bind(clubId, next.id).run()
    }
    await announce(env, clubId, user.id)
    if (isSelf) return json({ ok: true, left: true })
    return json({ ok: true })
  }

  const entryMatch = path.match(/^\/api\/entries\/([A-Za-z0-9-]{6,64})$/)
  if (entryMatch) {
    const entryId = entryMatch[1]
    const entry = await db.prepare('SELECT * FROM entries WHERE id = ?').bind(entryId).first<EntryRow>()
    if (!entry) return fail('Movie night not found', 404)
    const access = await requireMember(db, entry.club_id, user.id)
    if (!access) return fail('Movie night not found', 404)

    if (method === 'PATCH') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      if (!body) return fail('Nothing to update')
      const date = 'date' in body ? readDate(body.date) : entry.date
      if (!date) return fail('Invalid date')
      const time = 'time' in body ? readTime(body.time) : entry.time
      const notes = 'notes' in body ? optionalText(body.notes, 1200) ?? '' : entry.notes
      const status = 'status' in body ? readStatus(body.status, entry.status) : entry.status
      if (date !== entry.date) {
        const duplicate = await db
          .prepare('SELECT id FROM entries WHERE club_id = ? AND date = ? AND id != ? AND ((movie_id = ? AND media_type = ?) OR LOWER(title) = LOWER(?))')
          .bind(entry.club_id, date, entryId, entry.movie_id, entry.media_type, entry.title)
          .first()
        if (duplicate) return fail('That title is already scheduled on this date', 409)
      }
      await db
        .prepare('UPDATE entries SET date = ?, time = ?, notes = ?, status = ?, updated_at = ? WHERE id = ?')
        .bind(date, time, notes, status, now(), entryId)
        .run()
      // A moved or cancelled night must not leave a stale "Tonight" reminder.
      if (date !== entry.date || time !== entry.time || (status === 'watched' && entry.status !== 'watched')) {
        await db.prepare("DELETE FROM notifications WHERE kind = 'reminder' AND entity_id = ?").bind(entryId).run()
      }
      const kind = date !== entry.date ? 'reschedule' : status !== entry.status ? 'status' : 'edit'
      const message =
        kind === 'reschedule'
          ? `${user.name} moved ${entry.title} to ${date}`
          : kind === 'status'
            ? `${user.name} marked ${entry.title} as ${status === 'watched' ? 'watched' : status === 'watching' ? 'now watching' : 'upcoming'}`
            : `${user.name} updated ${entry.title}`
      await logActivity(db, entry.club_id, user.id, kind, message)
      await notifyClub(env, ctx, {
        clubId: entry.club_id,
        actorId: user.id,
        kind: 'entry',
        title: message,
        body: `${date}${time ? ` · ${time}` : ''}`,
        link: `/calendar?entry=${entryId}`,
        entityId: entryId,
      })
      await announce(env, entry.club_id, user.id)
      const payload = await clubPayload(env, entry.club_id, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM entries WHERE id = ?').bind(entryId).run()
      await db.prepare('DELETE FROM reactions WHERE entry_id = ?').bind(entryId).run()
      await db.prepare('DELETE FROM notifications WHERE entity_id = ?').bind(entryId).run()
      await logActivity(db, entry.club_id, user.id, 'remove', `${user.name} removed ${entry.title}`)
      await notifyClub(env, ctx, {
        clubId: entry.club_id,
        actorId: user.id,
        kind: 'entry',
        title: `${user.name} removed ${entry.title}`,
        body: 'That movie night is no longer on the calendar.',
        link: '/calendar',
        entityId: entryId,
      })
      await announce(env, entry.club_id, user.id)
      const payload = await clubPayload(env, entry.club_id, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }
  }

  const reactionMatch = path.match(/^\/api\/entries\/([A-Za-z0-9-]{6,64})\/reactions$/)
  if (reactionMatch && method === 'POST') {
    const entryId = reactionMatch[1]
    const entry = await db.prepare('SELECT * FROM entries WHERE id = ?').bind(entryId).first<EntryRow>()
    if (!entry) return fail('Movie night not found', 404)
    const access = await requireMember(db, entry.club_id, user.id)
    if (!access) return fail('Movie night not found', 404)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const rawRating = optionalNumber(body?.rating)
    const rating = rawRating === null ? null : Math.min(5, Math.max(1, Math.round(rawRating)))
    const note = optionalText(body?.note, 280) ?? ''
    if (rating === null && !note) {
      await db.prepare('DELETE FROM reactions WHERE entry_id = ? AND user_id = ?').bind(entryId, user.id).run()
    } else {
      await db
        .prepare(
          `INSERT INTO reactions (entry_id, user_id, rating, note, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(entry_id, user_id) DO UPDATE SET rating = excluded.rating, note = excluded.note, created_at = excluded.created_at`,
        )
        .bind(entryId, user.id, rating, note, now())
        .run()
    }
    await logActivity(db, entry.club_id, user.id, 'reaction', `${user.name} reacted to ${entry.title}`)
    await notifyClub(env, ctx, {
      clubId: entry.club_id,
      actorId: user.id,
      kind: 'reaction',
      title: note ? `${user.name} commented on ${entry.title}` : `${user.name} reacted to ${entry.title}`,
      body: note || (rating ? `${rating}/5 stars` : 'A new reaction is waiting.'),
      link: `/calendar?entry=${entryId}&section=reactions`,
      entityId: entryId,
    })
    await announce(env, entry.club_id, user.id)
    const payload = await clubPayload(env, entry.club_id, user.id)
    return payload ? json(payload) : fail('Club not found', 404)
  }

  const watchMatch = path.match(/^\/api\/watchlist\/([A-Za-z0-9-]{6,64})$/)
  if (watchMatch) {
    const itemId = watchMatch[1]
    const item = await db.prepare('SELECT * FROM watchlist WHERE id = ?').bind(itemId).first<WatchRow>()
    if (!item) return fail('Watchlist item not found', 404)
    const access = await requireMember(db, item.club_id, user.id)
    if (!access) return fail('Watchlist item not found', 404)

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM watchlist WHERE id = ?').bind(itemId).run()
      await logActivity(db, item.club_id, user.id, 'watchlist', `${user.name} removed ${item.title} from the watchlist`)
      await notifyClub(env, ctx, {
        clubId: item.club_id,
        actorId: user.id,
        kind: 'watchlist',
        title: `${user.name} removed ${item.title}`,
        body: 'The club watchlist changed.',
        link: '/watchlist',
      })
      await announce(env, item.club_id, user.id)
      const payload = await clubPayload(env, item.club_id, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }

    if (method === 'POST' && path.endsWith('/schedule')) {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const date = readDate(body?.date)
      if (!date) return fail('Choose a date')
      const time = readTime(body?.time)
      const notes = optionalText(body?.notes, 1200) ?? ''
      const status = readStatus(body?.status)
      const movie: MovieInput = {
        movie_id: item.movie_id,
        media_type: item.media_type === 'tv' ? 'tv' : 'movie',
        title: item.title,
        year: item.year,
        poster: item.poster,
        backdrop: item.backdrop,
        overview: item.overview,
        runtime: item.runtime,
        genres: parseGenres(item.genres),
        rating: item.rating,
        release_date: item.release_date,
      }
      const duplicate = await findDuplicate(db, item.club_id, movie, date)
      if (duplicate) return fail('That title is already scheduled on this date', 409)
      const entryId = crypto.randomUUID()
      await db
        .prepare(
          `INSERT INTO entries (id, club_id, movie_id, media_type, title, year, poster, backdrop, overview, runtime, genres, rating, release_date, date, time, notes, status, added_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(entryId, item.club_id, ...movieValues(movie), date, time, notes, status, user.id, now(), now())
        .run()
      await db.prepare('DELETE FROM watchlist WHERE id = ?').bind(itemId).run()
      await logActivity(db, item.club_id, user.id, 'entry', `${user.name} scheduled ${item.title}`)
      await notifyClub(env, ctx, {
        clubId: item.club_id,
        actorId: user.id,
        kind: 'entry',
        title: `${user.name} scheduled ${item.title}`,
        body: `${date}${time ? ` · ${time}` : ''}`,
        link: `/calendar?entry=${entryId}`,
        entityId: entryId,
      })
      await announce(env, item.club_id, user.id)
      const payload = await clubPayload(env, item.club_id, user.id)
      return payload ? json(payload) : fail('Club not found', 404)
    }
  }

  const scheduleMatch = path.match(/^\/api\/watchlist\/([A-Za-z0-9-]{6,64})\/schedule$/)
  if (scheduleMatch && method === 'POST') {
    const itemId = scheduleMatch[1]
    const item = await db.prepare('SELECT * FROM watchlist WHERE id = ?').bind(itemId).first<WatchRow>()
    if (!item) return fail('Watchlist item not found', 404)
    const access = await requireMember(db, item.club_id, user.id)
    if (!access) return fail('Watchlist item not found', 404)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const date = readDate(body?.date)
    if (!date) return fail('Choose a date')
    const movie: MovieInput = {
      movie_id: item.movie_id,
      media_type: item.media_type === 'tv' ? 'tv' : 'movie',
      title: item.title,
      year: item.year,
      poster: item.poster,
      backdrop: item.backdrop,
      overview: item.overview,
      runtime: item.runtime,
      genres: parseGenres(item.genres),
      rating: item.rating,
      release_date: item.release_date,
    }
    const duplicate = await findDuplicate(db, item.club_id, movie, date)
    if (duplicate) return fail('That title is already scheduled on this date', 409)
    const entryId = crypto.randomUUID()
    const time = readTime(body?.time)
    await db
      .prepare(
        `INSERT INTO entries (id, club_id, movie_id, media_type, title, year, poster, backdrop, overview, runtime, genres, rating, release_date, date, time, notes, status, added_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        entryId,
        item.club_id,
        ...movieValues(movie),
        date,
        time,
        optionalText(body?.notes, 1200) ?? '',
        readStatus(body?.status),
        user.id,
        now(),
        now(),
      )
      .run()
    await db.prepare('DELETE FROM watchlist WHERE id = ?').bind(itemId).run()
    await logActivity(db, item.club_id, user.id, 'entry', `${user.name} scheduled ${item.title}`)
    await notifyClub(env, ctx, {
      clubId: item.club_id,
      actorId: user.id,
      kind: 'entry',
      title: `${user.name} scheduled ${item.title}`,
      body: `${date}${time ? ` · ${time}` : ''}`,
      link: `/calendar?entry=${entryId}`,
      entityId: entryId,
    })
    await announce(env, item.club_id, user.id)
    const payload = await clubPayload(env, item.club_id, user.id)
    return payload ? json(payload) : fail('Club not found', 404)
  }

  if (path === '/api/realtime/ticket' && method === 'POST') {
    if (!env.REALTIME) return json({ disabled: true })
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const room = typeof body?.room === 'string' ? body.room : ''
    const match = room.match(/^(?:club|cinema):([A-Za-z0-9-]{6,64})$/)
    if (!match) return fail('Unknown room', 400)
    const access = await requireMember(db, match[1], user.id)
    if (!access) return fail('Not a member of this club', 403)
    const origin = trustedOrigin(request) || requestOrigin(request)
    try {
      const ticket = await createRealtimeTicket(env, {
        room,
        userId: user.id,
        origin,
        publish: false,
        presence: true,
      })
      return json(ticket)
    } catch {
      return json({ disabled: true })
    }
  }

  return fail('Not found', 404)
}

/* ------------------------------------------------------------- assets ---- */

/**
 * Static files are content addressed, so they can be cached for a year. The
 * shell itself must revalidate so a deploy is picked up on the next load.
 */
function withAssetCache(response: Response, url: URL): Response {
  if (!response.ok) return response
  const path = url.pathname
  let cache = 'public, max-age=0, must-revalidate'
  if (path.startsWith('/assets/') || path.startsWith('/fonts/')) {
    cache = 'public, max-age=31536000, immutable'
  } else if (path === '/sw.js') {
    cache = 'no-cache'
  } else if (path === '/manifest.webmanifest') {
    cache = 'public, max-age=3600'
  } else if (path.startsWith('/icon') || path.startsWith('/apple-touch-icon')) {
    cache = 'public, max-age=604800'
  }
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', cache)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/* ---------------------------------------------------------------- entry ---- */

export default {
  async scheduled(_event: unknown, env: Env, ctx: WaitUntil): Promise<void> {
    await ensureSchema(env.DB)
    try {
      const created = await runReminders(env, ctx)
      const stamp = new Date().toISOString()
      await env.DB.prepare(
        `INSERT INTO system_state (key, value, updated_at) VALUES ('last_reminder_run', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
        .bind(`${stamp}|${created}`, stamp)
        .run()
    } catch (error) {
      console.error('Scheduled reminder run failed', error)
    }
  },

  async fetch(request: Request, env: Env, ctx?: WaitUntil): Promise<Response> {
    const url = new URL(request.url)
    // Only redirect when the edge reports a plain-HTTP client. Local Vite
    // proxies to the Worker over HTTP even though the browser is on HTTPS.
    const visitor = request.headers.get('CF-Visitor') ?? ''
    const clientIsHttp = visitor.includes('"scheme":"http"')
    const localPreview = url.hostname.endsWith('.style.dev')
    if (clientIsHttp && !localPreview && !isLoopback(url.hostname)) {
      return withSecurityHeaders(Response.redirect(`https://${url.host}${url.pathname}${url.search}`, 308), url)
    }
    if (url.pathname.startsWith('/api/')) return withSecurityHeaders(await api(request, env, ctx), url)
    return withSecurityHeaders(withAssetCache(await env.ASSETS.fetch(request), url), url)
  },
}
