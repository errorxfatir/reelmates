// End-to-end API smoke test against the local Worker (wrangler dev on 8787).
// Run with: node scripts/smoke.mjs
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
  const set = (response.headers.getSetCookie?.() ?? [])[0] ?? ''
  return { status: response.status, data, cookie: set.split(';')[0] }
}

const movie = (title, id, year) => ({
  movie_id: id,
  title,
  year,
  poster: null,
  backdrop: null,
  overview: 'A test film.',
  runtime: 120,
  genres: ['Drama'],
  rating: 8.1,
  release_date: year + '-01-01',
})

let r = await call('/api/bootstrap')
check(r.status === 401, 'signed-out bootstrap is 401', r.data)

const stamp = Date.now().toString(36)
const mayaName = 'maya_' + stamp
r = await call('/api/auth/register', { method: 'POST', body: { username: mayaName, password: 'cinema-pass-1' } })
const maya = r.cookie
check(r.status === 200 && r.data.user.username === mayaName, 'registration creates an account and session', r.data)

r = await call('/api/auth/register', { method: 'POST', body: { username: mayaName, password: 'another-pass-1' } })
check(r.status === 409, 'duplicate username rejected', r.data)

r = await call('/api/auth/login', { method: 'POST', body: { username: mayaName, password: 'not-the-password' } })
check(r.status === 401, 'wrong password rejected', r.data)

r = await call('/api/auth/login', { method: 'POST', body: { username: mayaName.toUpperCase(), password: 'cinema-pass-1' } })
check(r.status === 200 && Boolean(r.cookie), 'login works and usernames are case-insensitive', r.data)

r = await call('/api/bootstrap', { cookie: maya })
check(r.status === 200 && r.data.clubs.length === 0, 'new account has no clubs', r.data)

r = await call('/api/habits', { cookie: maya })
check(
  r.status === 200 && typeof r.data.from === 'string' && Array.isArray(r.data.days) && typeof r.data.current_streak === 'number',
  'habit history endpoint returns a yearly activity window',
  r.data,
)

r = await call('/api/clubs', { method: 'POST', cookie: maya, body: { name: 'Sunday Cinema', emoji: '🍿' } })
const clubId = r.data.club?.id
const code = r.data.club?.invite_code
check(r.status === 200 && Boolean(clubId) && Boolean(code), 'club created with an invite code', r.data)

r = await call('/api/clubs/' + clubId + '/entries', {
  method: 'POST',
  cookie: maya,
  body: { movie: movie('Inception', 27205, 2010), date: '2026-11-20', time: '19:30', notes: 'Bring popcorn', status: 'upcoming' },
})
const entryId = r.data.entries?.[0]?.id
check(r.status === 200 && r.data.entries.length === 1 && Boolean(entryId), 'movie scheduled with metadata', r.data)

r = await call('/api/clubs/' + clubId + '/entries', { method: 'POST', cookie: maya, body: { movie: movie('Inception', 27205, 2010), date: '2026-11-20' } })
check(r.status === 409, 'duplicate entry blocked', r.data)

r = await call('/api/clubs/' + clubId + '/watchlist', { method: 'POST', cookie: maya, body: { movie: movie('Dune: Part Two', 693134, 2024) } })
const watchId = r.data.watchlist?.[0]?.id
check(r.status === 200 && Boolean(watchId), 'watchlist item added', r.data)

r = await call('/api/clubs/' + clubId + '/watchlist', { method: 'POST', cookie: maya, body: { movie: movie('Dune: Part Two', 693134, 2024) } })
check(r.status === 409, 'duplicate watchlist item blocked', r.data)

r = await call('/api/watchlist/' + watchId + '/schedule', { method: 'POST', cookie: maya, body: { date: '2026-11-27', time: '20:00' } })
check(r.status === 200 && r.data.entries.length === 2 && r.data.watchlist.length === 0, 'watchlist item moved onto the calendar', r.data)

r = await call('/api/entries/' + entryId, { method: 'PATCH', cookie: maya, body: { date: '2026-11-21' } })
check(r.data.entries?.find((entry) => entry.id === entryId)?.date === '2026-11-21', 'drag reschedule persists', r.data)

r = await call('/api/entries/' + entryId + '/reactions', { method: 'POST', cookie: maya, body: { rating: 5, note: 'Still perfect.' } })
check(r.data.entries?.find((entry) => entry.id === entryId)?.reactions.length === 1, 'reaction stored', r.data)

r = await call('/api/clubs/' + clubId + '/picks', { method: 'POST', cookie: maya, body: { ym: '2026-11', entryId } })
check(r.data.picks?.length === 1, 'movie of the month picked', r.data)

r = await call('/api/clubs', { method: 'POST', cookie: maya, origin: 'https://evil.example', body: { name: 'Nope' } })
check(r.status === 403, 'foreign-origin mutation rejected', r.data)

const samName = 'sam_' + stamp
const samResult = await call('/api/auth/register', { method: 'POST', body: { username: samName, password: 'cinema-pass-2' } })
const sam = samResult.cookie
r = await call('/api/clubs/join', { method: 'POST', cookie: sam, body: { code } })
check(r.status === 200, 'second friend joins by code', r.data)

r = await call('/api/clubs/' + clubId, { cookie: sam })
check(r.status === 200 && r.data.entries.length === 2 && r.data.members.length === 2, 'second friend sees the shared calendar', {
  entries: r.data.entries?.length,
  members: r.data.members?.length,
})

r = await call('/api/clubs/' + clubId + '/entries', { method: 'POST', cookie: sam, body: { movie: movie('Past Lives', 666277, 2023), date: '2026-11-28' } })
check(r.status === 200, 'second friend can add a movie', r.data)

r = await call('/api/clubs/' + clubId, { cookie: maya })
check(r.data.entries?.length === 3, "first friend sees the partner's addition", r.data.entries?.length)
const samId = r.data.members.find((member) => member.username === samName)?.id

r = await call('/api/clubs/' + clubId + '/members/' + samId, { method: 'PATCH', cookie: maya, body: { role: 'admin' } })
check(r.status === 200, 'admin promotes a member', r.data)

r = await call('/api/clubs/' + clubId, { cookie: maya })
check(r.data.members.find((member) => member.id === samId)?.role === 'admin', 'role persisted', r.data.members)

r = await call('/api/notifications', { cookie: maya })
const mayaItems = Array.isArray(r.data.items) ? r.data.items : []
const joinNotice = mayaItems.find((item) => item.kind === 'member')
check(
  r.status === 200 && r.data.unread > 0 && Boolean(joinNotice?.club_id) && typeof r.data.push_enabled === 'boolean',
  'club activity appears in the notification feed',
  r.data,
)
const entryNotice = mayaItems.find((item) => item.kind === 'entry')
check(
  Boolean(entryNotice?.link?.startsWith('/calendar?entry=')),
  'movie-night notifications deep link to the scheduled event',
  entryNotice,
)

r = await call('/api/notifications', { cookie: sam })
const activityNotice = Array.isArray(r.data.items) ? r.data.items.find((item) => item.kind === 'member') : null
check(r.status === 200 && Boolean(activityNotice), 'members receive each other\'s club activity', r.data)

r = await call('/api/notifications/read', { method: 'POST', cookie: maya, body: { all: true } })
check(r.status === 200 && r.data.unread === 0, 'notifications can be marked read', r.data)

r = await call('/api/realtime/ticket', { method: 'POST', cookie: maya, body: { room: 'club:' + clubId } })
check(
  r.status === 200 && typeof r.data.websocketUrl === 'string' && r.data.websocketUrl.includes('/.well-known/freebuff/realtime'),
  'realtime ticket issued',
  r.data,
)

const outsiderName = 'outsider_' + stamp
const outsider = (await call('/api/auth/register', { method: 'POST', body: { username: outsiderName, password: 'cinema-pass-3' } })).cookie
r = await call('/api/realtime/ticket', { method: 'POST', cookie: outsider, body: { room: 'club:' + clubId } })
check(r.status === 403, 'nonmember cannot get a club ticket', r.data)

r = await call('/api/clubs/' + clubId + '/invitations', { method: 'POST', cookie: maya, body: { username: outsiderName } })
check(r.status === 200, 'a member can invite someone by username', r.data)

r = await call('/api/notifications', { cookie: outsider })
const inviteNotice = r.data.items?.find((item) => item.kind === 'invite')
check(
  Boolean(inviteNotice && inviteNotice.link.startsWith('/join/') && inviteNotice.club_id === null),
  'invitation notification opens the invitation link',
  inviteNotice,
)

r = await call('/api/notifications/read', { method: 'POST', cookie: outsider, body: { ids: [inviteNotice?.id] } })
check(r.status === 200 && r.data.unread === 0, 'individual notification marked read', r.data)

r = await call('/api/notifications/push', {
  method: 'POST', cookie: maya,
  body: { subscription: { endpoint: 'https://127.0.0.1/push', keys: { p256dh: 'x'.repeat(80), auth: 'y'.repeat(20) } } },
})
check(r.status === 400, 'push subscription to a private host is rejected', r.data)

const endpoint = 'https://push.example.com/subscription/' + stamp
r = await call('/api/notifications/push', {
  method: 'POST', cookie: maya,
  body: { subscription: { endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } } },
})
check(r.status === 200, 'push subscription is stored', r.data)

r = await call('/api/notifications/push', { method: 'DELETE', cookie: maya, body: { endpoint } })
check(r.status === 200, 'push subscription can be removed', r.data)

const home = await fetch(base + '/', { headers: { Origin: origin } })
const html = await home.text()
check(home.status === 200 && html.includes('REELMATES'), 'worker serves the SPA', home.status)

const deep = await fetch(base + '/calendar', { headers: { Origin: origin } })
const deepHtml = await deep.text()
check(deep.status === 200 && deepHtml.includes('REELMATES'), 'deep links fall back to the SPA', deep.status)

r = await call('/api/auth/logout', { method: 'POST', cookie: sam })
check(r.status === 200, 'sign-out clears the session', r.data)

r = await call('/api/bootstrap', { cookie: sam })
check(r.status === 401, 'session invalidated after sign-out', r.data)

const search = await call('/api/movies/search?q=inception', { cookie: maya })
check(search.status === 200 && Array.isArray(search.data.items) && search.data.items.length > 0, 'catalogue search returns results', search.data)

const discover = await call('/api/movies/discover', { cookie: maya })
check(discover.status === 200 && Array.isArray(discover.data.rows) && discover.data.rows.length > 0, 'discover rows available', {
  rows: discover.data.rows?.length,
})

const series = { ...movie('Severance', 95396, 2022), media_type: 'tv' }
r = await call('/api/clubs/' + clubId + '/watchlist', { method: 'POST', cookie: maya, body: { movie: series } })
check(
  r.status === 200 && r.data.watchlist?.some((item) => item.movie_id === 95396 && item.media_type === 'tv'),
  'series saved to watchlist with its media type',
  r.data,
)

r = await call('/api/clubs/' + clubId + '/watchlist', { method: 'POST', cookie: maya, body: { movie: series } })
check(r.status === 409, 'duplicate series watchlist item blocked', r.data)

r = await call('/api/clubs/' + clubId + '/entries', { method: 'POST', cookie: maya, body: { movie: series, date: '2026-12-09' } })
check(
  r.status === 200 && r.data.entries?.some((entry) => entry.movie_id === 95396 && entry.media_type === 'tv'),
  'series scheduled with its media type',
  r.data,
)

console.log(fails === 0 ? 'ALL CHECKS PASSED' : 'FAILURES: ' + fails)
process.exit(fails ? 1 : 0)
