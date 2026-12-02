// Cinema lifecycle API checks against the local Worker.
// Run with: node scripts/cinema-smoke.mjs
const base = process.env.SMOKE_BASE ?? 'http://127.0.0.1:8787'
const origin = process.env.SMOKE_ORIGIN ?? 'http://localhost:8787'
let fails = 0

const check = (ok, label, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' - ' + label)
  if (!ok) {
    fails++
    if (extra !== undefined) console.log(JSON.stringify(extra).slice(0, 700))
  }
}

async function call(path, options = {}) {
  const headers = { Origin: options.origin === undefined ? origin : options.origin }
  if (options.body) headers['Content-Type'] = 'application/json'
  if (options.cookie) headers.Cookie = options.cookie
  const response = await fetch(base + path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    redirect: 'manual',
  })
  const text = await response.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = text.slice(0, 200)
  }
  return { status: response.status, data, cookie: ((response.headers.getSetCookie?.() ?? [])[0] ?? '').split(';')[0] }
}

const film = {
  movie_id: 603,
  title: 'The Matrix',
  year: 1999,
  poster: null,
  backdrop: null,
  overview: 'A cinema test film.',
  runtime: 136,
  genres: ['Action', 'Sci-Fi'],
  rating: 8.2,
  release_date: '1999-03-31',
}
const source = 'https://example.com/film.m3u8'

async function register(label) {
  const username = `${label.slice(0, 4)}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`
  const result = await call('/api/auth/register', { method: 'POST', body: { username, password: 'cinema-pass-1' } })
  if (result.status !== 200) throw new Error(`Could not register ${label}: ${JSON.stringify(result.data)}`)
  return { cookie: result.cookie, id: result.data.user?.id }
}

const host = await register('host')
const friend = await register('friend')
const outsider = await register('outsider')

let r = await call('/api/clubs', { method: 'POST', cookie: host.cookie, body: { name: 'Cinema Test', emoji: '🎬' } })
const clubId = r.data.club?.id
const code = r.data.club?.invite_code
check(r.status === 200 && clubId, 'host creates club', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { cookie: host.cookie })
check(r.status === 200 && r.data.session === null, 'empty cinema returns no session', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'POST', cookie: host.cookie, body: { movie: film, mode: 'sync', source_url: '' } })
check(r.status === 400, 'sync screening requires a source', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'POST', cookie: host.cookie, body: { movie: film, mode: 'sync', source_url: source } })
const sessionId = r.data.session?.id
check(r.status === 200 && sessionId && r.data.session.status === 'lobby', 'host opens a synchronized screening', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'POST', cookie: host.cookie, body: { movie: film, mode: 'sync', source_url: source } })
check(r.status === 409, 'one active screening per club', r.data)

r = await call('/api/clubs/join', { method: 'POST', cookie: friend.cookie, body: { code } })
check(r.status === 200, 'friend joins the club', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { cookie: friend.cookie })
check(r.status === 200 && r.data.session?.movie?.title === 'The Matrix', 'member sees the active session', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { cookie: outsider.cookie })
check(r.status === 404, 'nonmember cannot read the cinema', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'POST', cookie: outsider.cookie, body: { movie: film, mode: 'sync', source_url: source } })
check(r.status === 404, 'nonmember cannot create a screening', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'PATCH', cookie: friend.cookie, body: { action: 'start', position: 0 } })
check(r.status === 403, 'viewer cannot control playback', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'PATCH', cookie: host.cookie, body: { action: 'start', position: 12 } })
check(r.status === 200 && r.data.session.status === 'live' && r.data.session.position >= 12, 'host starts and seeks', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { cookie: friend.cookie })
check(r.status === 200 && r.data.session.status === 'live', 'late joiner receives current playback state', r.data)
check(r.data.session.position >= 12, 'late joiner is at the live position', r.data.session)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'PATCH', cookie: host.cookie, body: { action: 'pause', position: 95 } })
check(r.status === 200 && r.data.session.status === 'paused' && Math.abs(r.data.session.position - 95) < 1, 'host pauses for everyone', r.data)

r = await call(`/api/clubs/${clubId}/cinema/messages`, { method: 'POST', cookie: friend.cookie, body: { body: 'This is the best part.' } })
const messageId = r.data.message?.id
check(r.status === 200 && messageId, 'viewer sends a chat message', r.data)

r = await call(`/api/clubs/${clubId}/cinema/messages`, { method: 'POST', cookie: host.cookie, body: { body: 'Shh, credits.' } })
check(r.status === 200, 'host sends a chat message', r.data)

r = await call(`/api/clubs/${clubId}/cinema/messages`, { cookie: friend.cookie })
check(r.status === 200 && r.data.messages.length === 2 && r.data.messages[0].user.name, 'chat history is returned with member identity', r.data)

r = await call(`/api/clubs/${clubId}/cinema/messages/${messageId}/reactions`, { method: 'POST', cookie: host.cookie, body: { emoji: '🍿' } })
check(r.status === 200 && r.data.reactions['🍿']?.includes(host.id), 'message reaction toggles on', r.data)

r = await call(`/api/clubs/${clubId}/cinema/messages/${messageId}/reactions`, { method: 'POST', cookie: host.cookie, body: { emoji: '🍿' } })
check(r.status === 200 && !r.data.reactions['🍿'], 'message reaction toggles off', r.data)

r = await call(`/api/clubs/${clubId}/cinema/reactions`, { method: 'POST', cookie: friend.cookie, body: { emoji: '😂' } })
check(r.status === 200, 'quick cinema reaction accepted', r.data)

r = await call(`/api/clubs/${clubId}/cinema/reactions`, { method: 'POST', cookie: friend.cookie, body: { emoji: '💣' } })
check(r.status === 400, 'unknown quick reaction rejected', r.data)

r = await call(`/api/clubs/${clubId}/cinema/messages`, { method: 'POST', cookie: friend.cookie, body: { body: 'x'.repeat(501) } })
check(r.status === 400, 'overlong chat message rejected', r.data)

for (let index = 0; index < 4; index += 1) {
  r = await call(`/api/clubs/${clubId}/cinema/messages`, { method: 'POST', cookie: friend.cookie, body: { body: `spam ${index}` } })
}
r = await call(`/api/clubs/${clubId}/cinema/messages`, { method: 'POST', cookie: friend.cookie, body: { body: 'one too many' } })
check(r.status === 429, 'chat rate limit enforced', r.data)

r = await call(`/api/clubs/${clubId}/cinema/messages/${messageId}`, { method: 'DELETE', cookie: friend.cookie })
check(r.status === 403, 'viewer cannot moderate messages', r.data)

r = await call(`/api/clubs/${clubId}/cinema/messages/${messageId}`, { method: 'DELETE', cookie: host.cookie })
check(r.status === 200, 'host can remove a message', r.data)

r = await call(`/api/clubs/${clubId}/cinema/takeover`, { method: 'POST', cookie: friend.cookie, body: {} })
check(r.status === 409, 'takeover blocked while host is connected', r.data)

r = await call(`/api/realtime/ticket`, { method: 'POST', cookie: outsider.cookie, body: { room: `cinema:${clubId}` } })
check(r.status === 403, 'nonmember cannot get a cinema realtime ticket', r.data)

r = await call(`/api/clubs/${clubId}/cinema/token`, { cookie: host.cookie })
check(r.status === 400, 'broadcast token is unavailable until LiveKit is configured', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { cookie: friend.cookie })
const staleHost = r.data.session?.host_stale
if (staleHost) {
  r = await call(`/api/clubs/${clubId}/cinema/takeover`, { method: 'POST', cookie: friend.cookie, body: {} })
  check(r.status === 200 && r.data.session.is_host, 'stale host can be replaced by a member', r.data)
}

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'PATCH', cookie: friend.cookie, body: { action: 'end' } })
check(r.status === 403, 'member who was not host cannot end the session', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'PATCH', cookie: host.cookie, body: { action: 'end' } })
check(r.status === 200 && r.data.session.status === 'ended', 'host ends the screening', r.data)

r = await call(`/api/clubs/${clubId}/cinema`, { cookie: host.cookie })
check(r.status === 200 && r.data.session === null, 'ended screening is cleared from the lobby', r.data)
check(r.data.last_ended?.id === sessionId && r.data.last_ended?.movie?.title === film.title, 'last screening survives a reload as history', r.data.last_ended)

r = await call(`/api/clubs/${clubId}/cinema`, { method: 'POST', cookie: host.cookie, body: { movie: film, mode: 'sync', source_url: source } })
check(r.status === 200, 'a new screening can open after the previous one ended', r.data)

if (process.env.CINEMA_SLOW === '1') {
  await new Promise((resolve) => setTimeout(resolve, 62_000))
  r = await call(`/api/clubs/${clubId}/cinema/takeover`, { method: 'POST', cookie: friend.cookie, body: {} })
  check(r.status === 200 && r.data.session?.is_host, 'stale host can be replaced after the grace period', r.data)
  r = await call(`/api/clubs/${clubId}/cinema`, { method: 'PATCH', cookie: host.cookie, body: { action: 'end' } })
  check(r.status === 403, 'previous host loses control after takeover', r.data)
  r = await call(`/api/clubs/${clubId}/cinema`, { method: 'PATCH', cookie: friend.cookie, body: { action: 'end' } })
  check(r.status === 200 && r.data.session?.status === 'ended', 'new host can end the screening', r.data)
}

console.log(fails === 0 ? 'ALL CINEMA CHECKS PASSED' : 'FAILURES: ' + fails)
process.exit(fails ? 1 : 0)
