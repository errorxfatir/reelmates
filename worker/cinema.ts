import type { D1Database, Env, SessionUser } from './env'
import { publishRealtime } from './realtime'
import { notifyClub, type WaitUntil } from './notifications'

/**
 * THE CINEMA
 *
 * Playback state and chat live in D1. The existing REALTIME room only carries
 * small events (state revisions, chat, presence). Media never touches D1, the
 * Worker or the realtime socket.
 *
 * `sync` sessions play a shared, legally accessible source on every device.
 * `broadcast` sessions use a LiveKit SFU: the Worker mints a short-lived,
 * host-scoped token and only the host may publish media.
 */

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })
const fail = (message: string, status = 400) => json({ error: message }, status)
const nowISO = () => new Date().toISOString()
const nowMs = () => Date.now()
const HOST_GRACE_MS = 60_000
const CHAT_LIMIT = 5
const CHAT_WINDOW_MS = 10_000
const QUICK_REACTIONS = ['😂', '❤️', '😭', '😱', '🔥', '👀', '🍿', '👏']
const SESSION_STATUS = new Set(['lobby', 'live', 'paused', 'ended'])

interface CinemaRow {
  id: string
  club_id: string
  host_id: string
  movie: string
  source_url: string
  mode: string
  status: string
  position: number
  playback_rate: number
  anchor_at: string
  host_seen_at: string
  revision: number
  created_at: string
  updated_at: string
  ended_at: string | null
}

interface CinemaMessageRow {
  id: string
  session_id: string
  club_id: string
  user_id: string
  body: string
  reactions: string
  deleted: number
  created_at: string
  name?: string | null
  avatar?: string | null
  accent?: string | null
}

function cinemaConfig(env: Env) {
  const url = (env.LIVEKIT_URL ?? '').trim().replace(/\/+$/, '')
  const key = (env.LIVEKIT_API_KEY ?? '').trim()
  const secret = (env.LIVEKIT_API_SECRET ?? '').trim()
  return url && key && secret ? { url, key, secret } : null
}

export function livekitEnabled(env: Env) {
  return Boolean(cinemaConfig(env))
}

function optionalText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

function optionalNumber(value: unknown, fallback: number | null = null): number | null {
  if (value === null || value === undefined || value === '') return fallback
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function readMovie(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null
  const input = raw as Record<string, unknown>
  const title = optionalText(input.title, 200)
  if (!title) return null
  const genres = Array.isArray(input.genres)
    ? input.genres.filter((genre): genre is string => typeof genre === 'string').slice(0, 8)
    : []
  return {
    movie_id: optionalNumber(input.movie_id),
    media_type: input.media_type === 'tv' ? 'tv' : 'movie',
    title,
    year: optionalNumber(input.year),
    poster: optionalText(input.poster, 300),
    backdrop: optionalText(input.backdrop, 300),
    overview: optionalText(input.overview, 2400) ?? '',
    runtime: optionalNumber(input.runtime),
    genres,
    rating: optionalNumber(input.rating),
    release_date: optionalText(input.release_date, 10),
  }
}

function readSource(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim().slice(0, 1500)
  if (!value) return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.toString()
  } catch {
    return null
  }
}

async function memberRole(db: D1Database, clubId: string, userId: string) {
  const row = await db
    .prepare('SELECT role FROM members WHERE club_id = ? AND user_id = ?')
    .bind(clubId, userId)
    .first<{ role: string }>()
  return row?.role ?? null
}

function positionOf(row: CinemaRow) {
  if (row.status !== 'live') return Math.max(0, row.position)
  const elapsed = (nowMs() - Date.parse(row.anchor_at)) / 1000
  return Math.max(0, row.position + elapsed * (row.playback_rate || 1))
}

async function activeSession(db: D1Database, clubId: string) {
  return await db
    .prepare("SELECT * FROM cinema_sessions WHERE club_id = ? AND status <> 'ended' ORDER BY created_at DESC LIMIT 1")
    .bind(clubId)
    .first<CinemaRow>()
}

async function lastEndedSession(db: D1Database, clubId: string) {
  return await db
    .prepare("SELECT * FROM cinema_sessions WHERE club_id = ? AND status = 'ended' ORDER BY ended_at DESC, created_at DESC LIMIT 1")
    .bind(clubId)
    .first<CinemaRow>()
}

async function hostCard(db: D1Database, hostId: string) {
  return await db
    .prepare('SELECT id, name, username, avatar, accent FROM users WHERE id = ?')
    .bind(hostId)
    .first<{ id: string; name: string; username: string | null; avatar: string; accent: string }>()
}

async function sessionPayload(db: D1Database, row: CinemaRow, viewerId: string) {
  const host = await hostCard(db, row.host_id)
  let movie: unknown = {}
  try {
    movie = JSON.parse(row.movie)
  } catch {
    /* keep empty */
  }
  const stale = nowMs() - Date.parse(row.host_seen_at) > HOST_GRACE_MS
  return {
    id: row.id,
    club_id: row.club_id,
    mode: row.mode,
    status: row.status,
    source_url: row.source_url,
    movie,
    host: host ?? { id: row.host_id, name: 'Host', username: null, avatar: '🎬', accent: '#e50914' },
    host_seen_at: row.host_seen_at,
    host_stale: stale,
    is_host: row.host_id === viewerId,
    position: Math.round(positionOf(row) * 1000) / 1000,
    playback_rate: row.playback_rate || 1,
    anchor_at: row.anchor_at,
    revision: row.revision,
    created_at: row.created_at,
    updated_at: row.updated_at,
    server_now: nowMs(),
  }
}

function messagePayload(row: CinemaMessageRow) {
  let reactions: Record<string, string[]> = {}
  try {
    reactions = JSON.parse(row.reactions) as Record<string, string[]>
  } catch {
    /* empty */
  }
  return {
    id: row.id,
    session_id: row.session_id,
    body: row.deleted ? '' : row.body,
    deleted: Boolean(row.deleted),
    reactions,
    created_at: row.created_at,
    user: {
      id: row.user_id,
      name: row.name ?? 'Member',
      avatar: row.avatar ?? '🎬',
      accent: row.accent ?? '#e50914',
    },
  }
}

async function broadcast(env: Env, clubId: string, payload: unknown) {
  try {
    await publishRealtime(env, `cinema:${clubId}`, 'cinema', payload)
  } catch {
    /* chat and state are durable; clients also refresh */
  }
}

async function logCinemaActivity(db: D1Database, clubId: string, userId: string, message: string) {
  await db
    .prepare('INSERT INTO activity (id, club_id, user_id, kind, message, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), clubId, userId, 'cinema', message.slice(0, 240), nowISO())
    .run()
}

async function readMessages(db: D1Database, sessionId: string) {
  const rows = await db
    .prepare(
      `SELECT m.*, u.name, u.avatar, u.accent FROM cinema_messages m
       LEFT JOIN users u ON u.id = m.user_id
       WHERE m.session_id = ? ORDER BY m.created_at DESC LIMIT 100`,
    )
    .bind(sessionId)
    .all<CinemaMessageRow>()
  return rows.results.reverse().filter((row) => !row.deleted).map(messagePayload)
}

function base64url(value: string | Uint8Array) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function livekitToken(env: Env, user: SessionUser, room: string, isHost: boolean) {
  const config = cinemaConfig(env)
  if (!config) return null
  const issued = Math.floor(nowMs() / 1000)
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const video: Record<string, unknown> = {
    room,
    roomJoin: true,
    canSubscribe: true,
    canPublish: isHost,
    canPublishData: false,
  }
  if (isHost) video.canPublishSources = ['screen_share', 'screen_share_audio']
  const payload = base64url(
    JSON.stringify({
      iss: config.key,
      sub: user.id,
      name: user.name,
      nbf: issued - 10,
      exp: issued + 2 * 3600,
      video,
    }),
  )
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(config.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${header}.${payload}`))
  return {
    url: config.url,
    room,
    isHost,
    token: `${header}.${payload}.${base64url(new Uint8Array(signature))}`,
  }
}

export async function cinemaApi(request: Request, env: Env, user: SessionUser, ctx?: WaitUntil): Promise<Response | null> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '')
  const base = path.match(/^\/api\/clubs\/([A-Za-z0-9-]{6,64})\/cinema(?:\/(.*))?$/)
  if (!base) return null

  const clubId = base[1]
  const tail = base[2] ?? ''
  const method = request.method.toUpperCase()
  const db = env.DB
  if (!(await memberRole(db, clubId, user.id))) return fail('Club not found', 404)

  const config = cinemaConfig(env)

  if (tail === '' && method === 'GET') {
    const row = await activeSession(db, clubId)
    if (!row) {
      const previous = await lastEndedSession(db, clubId)
      return json({
        session: null,
        last_ended: previous ? await sessionPayload(db, previous, user.id) : null,
        messages: [],
        server_now: nowMs(),
        livekit: Boolean(config),
      })
    }
    return json({
      session: await sessionPayload(db, row, user.id),
      messages: await readMessages(db, row.id),
      server_now: nowMs(),
      livekit: Boolean(config),
    })
  }

  if (tail === '' && method === 'POST') {
    const existing = await activeSession(db, clubId)
    if (existing) return fail('This club already has a cinema session.', 409)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const movie = readMovie(body?.movie)
    if (!movie) return fail('Choose the film you are screening.')
    const mode = body?.mode === 'broadcast' ? 'broadcast' : 'sync'
    if (mode === 'broadcast' && !config) return fail('Host broadcast needs LiveKit configured on this site.', 400)
    const source = readSource(body?.source_url ?? '')
    if (source === null) return fail('That video source is not a valid http(s) URL.')
    if (mode === 'sync' && !source) return fail('Paste a direct video source for synchronized playback.')
    const id = crypto.randomUUID()
    const stamp = nowISO()
    try {
      await db
        .prepare(
          `INSERT INTO cinema_sessions
           (id, club_id, host_id, movie, source_url, mode, status, position, playback_rate, anchor_at, host_seen_at, revision, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'lobby', 0, 1, ?, ?, 1, ?, ?)`,
        )
        .bind(id, clubId, user.id, JSON.stringify(movie), source ?? '', mode, stamp, stamp, stamp, stamp)
        .run()
    } catch {
      return fail('This club already has a cinema session.', 409)
    }
    await logCinemaActivity(db, clubId, user.id, `${user.name} opened the cinema for ${movie.title}`)
    await notifyClub(env, ctx, {
      clubId,
      actorId: user.id,
      kind: 'cinema',
      title: `${user.name} opened the cinema`,
      body: `${movie.title} is waiting in the lobby.`,
      link: '/cinema',
      entityId: id,
    })
    const row = (await db.prepare('SELECT * FROM cinema_sessions WHERE id = ?').bind(id).first<CinemaRow>())!
    const payload = await sessionPayload(db, row, user.id)
    await broadcast(env, clubId, { type: 'state', session: { ...payload, is_host: undefined } })
    return json({ session: payload, last_ended: null, messages: [] })
  }

  if (tail === '' && method === 'PATCH') {
    const row = await activeSession(db, clubId)
    if (!row) return fail('No cinema session is open.', 404)
    if (row.host_id !== user.id) return fail('Only the host controls this screening.', 403)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return fail('Nothing to update.')
    const action = typeof body.action === 'string' ? body.action : ''
    const stamp = nowISO()
    let status = row.status
    let position = positionOf(row)
    let rate = row.playback_rate || 1
    let source = row.source_url
    let endedAt = row.ended_at
    let movie = row.movie

    if (action === 'start') {
      if (row.status === 'ended') return fail('This screening has ended.')
      status = 'live'
      rate = 1
      position = Math.max(0, optionalNumber(body.position, position) ?? position)
    } else if (action === 'pause') {
      status = 'paused'
      position = Math.max(0, optionalNumber(body.position, position) ?? position)
    } else if (action === 'resume') {
      status = 'live'
      rate = 1
      position = Math.max(0, optionalNumber(body.position, position) ?? position)
    } else if (action === 'seek') {
      position = Math.max(0, Math.min(86_400, optionalNumber(body.position, position) ?? position))
    } else if (action === 'sync') {
      position = Math.max(0, optionalNumber(body.position, position) ?? position)
    } else if (action === 'source') {
      const next = readSource(body.source_url)
      if (next === null) return fail('That video source is not a valid http(s) URL.')
      source = next
      position = 0
      status = 'lobby'
    } else if (action === 'movie') {
      const nextMovie = readMovie(body.movie)
      if (!nextMovie) return fail('Choose a valid film.')
      movie = JSON.stringify(nextMovie)
    } else if (action === 'lobby') {
      status = 'lobby'
      position = 0
    } else if (action === 'end') {
      status = 'ended'
      position = positionOf(row)
      endedAt = stamp
    } else if (action !== 'heartbeat') {
      return fail('Unknown cinema action.')
    }

    if (!SESSION_STATUS.has(status)) return fail('Invalid session state.')

    await db
      .prepare(
        `UPDATE cinema_sessions SET status = ?, position = ?, playback_rate = ?, source_url = ?, movie = ?,
         anchor_at = ?, host_seen_at = ?, ended_at = ?, revision = revision + 1, updated_at = ? WHERE id = ?`,
      )
      .bind(status, position, rate, source, movie, stamp, stamp, endedAt, stamp, row.id)
      .run()
    const updated = (await db.prepare('SELECT * FROM cinema_sessions WHERE id = ?').bind(row.id).first<CinemaRow>())!
    const payload = await sessionPayload(db, updated, user.id)
    await broadcast(env, clubId, { type: 'state', session: { ...payload, is_host: undefined } })
    const playbackChanged =
      (action === 'start' && row.status !== 'live') ||
      (action === 'pause' && row.status !== 'paused') ||
      (action === 'resume' && row.status !== 'live')
    if (playbackChanged) {
      let movieTitle = 'the film'
      try {
        const parsed = JSON.parse(movie) as { title?: unknown }
        if (typeof parsed.title === 'string' && parsed.title) movieTitle = parsed.title
      } catch {
        /* keep generic title */
      }
      const label = action === 'start' ? 'started' : action === 'pause' ? 'paused' : 'resumed'
      await logCinemaActivity(db, clubId, user.id, `${user.name} ${label} ${movieTitle}`)
      await notifyClub(env, ctx, {
        clubId,
        actorId: user.id,
        kind: 'cinema',
        title: `${user.name} ${label} the screening`,
        body: movieTitle,
        link: '/cinema',
        entityId: `${row.id}:${action}`,
      })
    }
    if (action === 'end') {
      await logCinemaActivity(db, clubId, user.id, `${user.name} ended the screening`)
      await notifyClub(env, ctx, {
        clubId,
        actorId: user.id,
        kind: 'cinema',
        title: `${user.name} ended the screening`,
        body: 'The cinema is closed. The memories and ratings remain.',
        link: '/cinema',
        entityId: row.id,
      })
    }
    return json({ session: payload })
  }

  if (tail === 'takeover' && method === 'POST') {
    const row = await activeSession(db, clubId)
    if (!row) return fail('No cinema session is open.', 404)
    if (row.host_id === user.id) return json({ session: await sessionPayload(db, row, user.id) })
    if (nowMs() - Date.parse(row.host_seen_at) <= HOST_GRACE_MS) {
      return fail('The host is still connected. Try again if they disconnect.', 409)
    }
    const stamp = nowISO()
    await db
      .prepare('UPDATE cinema_sessions SET host_id = ?, host_seen_at = ?, revision = revision + 1, updated_at = ? WHERE id = ?')
      .bind(user.id, stamp, stamp, row.id)
      .run()
    await logCinemaActivity(db, clubId, user.id, `${user.name} took over the cinema`)
    await notifyClub(env, ctx, {
      clubId,
      actorId: user.id,
      kind: 'cinema',
      title: `${user.name} took over the cinema`,
      body: 'The host controls have moved. Rejoin the screening.',
      link: '/cinema',
      entityId: row.id,
    })
    const updated = (await db.prepare('SELECT * FROM cinema_sessions WHERE id = ?').bind(row.id).first<CinemaRow>())!
    const payload = await sessionPayload(db, updated, user.id)
    await broadcast(env, clubId, { type: 'state', session: { ...payload, is_host: undefined } })
    return json({ session: payload })
  }

  if (tail === 'messages' && method === 'GET') {
    const row = await activeSession(db, clubId)
    if (!row) return json({ messages: [] })
    return json({ messages: await readMessages(db, row.id) })
  }

  if (tail === 'messages' && method === 'POST') {
    const row = await activeSession(db, clubId)
    if (!row) return fail('No cinema session is open.', 404)
    if (row.status === 'ended') return fail('This screening has ended.', 409)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const raw = typeof body?.body === 'string' ? body.body : ''
    const clean = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim()
    if (!clean) return fail('Write a message first.')
    if (clean.length > 500) return fail('Keep cinema messages under 500 characters.')
    const since = new Date(nowMs() - CHAT_WINDOW_MS).toISOString()
    const recent = await db
      .prepare('SELECT COUNT(*) AS total FROM cinema_messages WHERE session_id = ? AND user_id = ? AND created_at >= ?')
      .bind(row.id, user.id, since)
      .first<{ total: number }>()
    if ((recent?.total ?? 0) >= CHAT_LIMIT) return fail('You are chatting too fast. Take a breath.', 429)
    const id = crypto.randomUUID()
    const stamp = nowISO()
    await db
      .prepare('INSERT INTO cinema_messages (id, session_id, club_id, user_id, body, reactions, deleted, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)')
      .bind(id, row.id, clubId, user.id, clean, '{}', stamp)
      .run()
    const message = messagePayload({
      id,
      session_id: row.id,
      club_id: clubId,
      user_id: user.id,
      body: clean,
      reactions: '{}',
      deleted: 0,
      created_at: stamp,
      name: user.name,
      avatar: user.avatar,
      accent: user.accent,
    })
    await broadcast(env, clubId, { type: 'chat', message })
    await notifyClub(env, ctx, {
      clubId,
      actorId: user.id,
      kind: 'comment',
      title: `${user.name} in the cinema`,
      body: clean,
      link: `/cinema?message=${id}`,
      entityId: id,
    })
    return json({ message })
  }

  const messageMatch = tail.match(/^messages\/([A-Za-z0-9-]{6,64})(?:\/(reactions))?$/)
  if (messageMatch) {
    const messageId = messageMatch[1]
    const isReaction = Boolean(messageMatch[2])
    const message = await db
      .prepare('SELECT * FROM cinema_messages WHERE id = ? AND club_id = ?')
      .bind(messageId, clubId)
      .first<CinemaMessageRow>()
    if (!message) return fail('Message not found.', 404)
    if (isReaction && method === 'POST') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const emoji = optionalText(body?.emoji, 8)
      if (!emoji || !QUICK_REACTIONS.includes(emoji)) return fail('That reaction is not available.')
      let reactions: Record<string, string[]> = {}
      try {
        reactions = JSON.parse(message.reactions) as Record<string, string[]>
      } catch {
        /* empty */
      }
      const current = new Set(reactions[emoji] ?? [])
      if (current.has(user.id)) current.delete(user.id)
      else current.add(user.id)
      reactions[emoji] = [...current]
      if (!reactions[emoji].length) delete reactions[emoji]
      const value = JSON.stringify(reactions)
      await db.prepare('UPDATE cinema_messages SET reactions = ? WHERE id = ?').bind(value, messageId).run()
      await broadcast(env, clubId, { type: 'message-reaction', messageId, reactions })
      return json({ messageId, reactions })
    }
    if (!isReaction && method === 'DELETE') {
      const row = await activeSession(db, clubId)
      if (!row || row.host_id !== user.id) return fail('Only the host can remove messages.', 403)
      await db.prepare('UPDATE cinema_messages SET deleted = 1, body = ? WHERE id = ?').bind('', messageId).run()
      await broadcast(env, clubId, { type: 'chat-delete', messageId })
      return json({ ok: true })
    }
  }

  if (tail === 'reactions' && method === 'POST') {
    const row = await activeSession(db, clubId)
    if (!row) return fail('No cinema session is open.', 404)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const emoji = optionalText(body?.emoji, 8)
    if (!emoji || !QUICK_REACTIONS.includes(emoji)) return fail('That reaction is not available.')
    await broadcast(env, clubId, {
      type: 'reaction',
      emoji,
      user: { id: user.id, name: user.name, avatar: user.avatar, accent: user.accent },
    })
    return json({ ok: true })
  }

  if (tail === 'token' && method === 'GET') {
    if (!config) return fail('Host broadcast is not configured.', 400)
    const row = await activeSession(db, clubId)
    if (!row || row.status === 'ended') return fail('No cinema session is open.', 404)
    const token = await livekitToken(env, user, `reelmates-cinema-${clubId}`, row.host_id === user.id)
    return token ? json(token) : fail('Host broadcast is not configured.', 400)
  }

  return fail('Not found', 404)
}
