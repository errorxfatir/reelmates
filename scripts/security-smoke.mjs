// Security and account-recovery checks against a running Worker.
// Run with: node scripts/security-smoke.mjs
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
  return {
    status: response.status,
    data,
    cookie: ((response.headers.getSetCookie?.() ?? [])[0] ?? '').split(';')[0],
    headers: response.headers,
  }
}

async function register(label, password = 'security-pass-1') {
  const username = `${label}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`
  const result = await call('/api/auth/register', { method: 'POST', body: { username, password } })
  if (result.status !== 200) throw new Error(`Could not register ${label}: ${JSON.stringify(result.data)}`)
  return { username, password, cookie: result.cookie, recovery: result.data.recovery_code, data: result.data }
}

/* ------------------------------------------------------------- headers ---- */

let r = await call('/api/health')
const csp = r.headers.get('content-security-policy') ?? ''
check(csp.includes("default-src 'self'") && csp.includes("object-src 'none'"), 'API responses carry a content security policy', csp)
check(r.headers.get('x-content-type-options') === 'nosniff', 'nosniff header is present')
check(Boolean(r.headers.get('referrer-policy')), 'referrer policy is present')
check((r.headers.get('permissions-policy') ?? '').includes('camera=()'), 'camera/microphone permissions are restricted')

const home = await fetch(base + '/', { headers: { Origin: origin } })
const homeCsp = home.headers.get('content-security-policy') ?? ''
check(home.status === 200 && homeCsp.includes('frame-ancestors') && homeCsp.includes('script-src'), 'SPA document carries a restrictive CSP', homeCsp)
check(home.headers.get('x-robots-tag')?.includes('noindex'), 'private app is marked noindex')

/* --------------------------------------------------------------- CSRF ---- */

r = await call('/api/auth/register', {
  method: 'POST',
  origin: 'https://evil.example',
  body: { username: 'csrf_' + Date.now().toString(36), password: 'security-pass-1' },
})
check(r.status === 403, 'cross-origin registration is rejected', r.data)

const raw = await fetch(base + '/api/auth/login', {
  method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'text/plain' },
  body: '{"username":"someone","password":"whatever"}',
})
check(raw.status === 415, 'non-JSON mutation bodies are rejected', await raw.text())

/* ---------------------------------------------------------- public APIs ---- */

r = await call('/api/movies/search?q=inception')
check(r.status === 401, 'catalogue search requires an authenticated session', r.status)
r = await call('/api/movies/discover')
check(r.status === 401, 'discover requires an authenticated session', r.status)

/* ------------------------------------------------------------- password ---- */

r = await call('/api/auth/register', {
  method: 'POST',
  body: { username: 'short_' + Date.now().toString(36), password: 'short' },
})
check(r.status === 400, 'short passwords are rejected at registration', r.data)

const rateUser = await register('ratelimit')
let rateLimited = false
for (let index = 0; index < 9; index += 1) {
  r = await call('/api/auth/login', {
    method: 'POST',
    body: { username: rateUser.username, password: 'definitely-wrong' },
  })
  if (r.status === 429) {
    rateLimited = true
    check(Boolean(r.headers.get('retry-after')), 'rate-limited login returns Retry-After')
    break
  }
}
check(rateLimited, 'repeated failed logins are rate limited')

/* ------------------------------------------------------------- recovery ---- */

const recoveryUser = await register('recovery')
check(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(recoveryUser.recovery ?? ''), 'registration issues a recovery code', recoveryUser.recovery)

r = await call('/api/auth/logout', { method: 'POST', cookie: recoveryUser.cookie, body: {} })
check(r.status === 200, 'recovery account signs out')

r = await call('/api/auth/recover', {
  method: 'POST',
  body: { username: recoveryUser.username, code: 'AAAA-BBBB-CCCC-DDDD', new_password: 'recovered-pass-2' },
})
check(r.status === 401, 'wrong recovery code is rejected', r.data)

r = await call('/api/auth/recover', {
  method: 'POST',
  body: { username: recoveryUser.username, code: recoveryUser.recovery, new_password: 'recovered-pass-2' },
})
const recoveredCookie = r.cookie
const secondRecovery = r.data.recovery_code
check(r.status === 200 && Boolean(recoveredCookie) && /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(secondRecovery ?? ''), 'correct recovery code resets the password and issues a new code', r.data)
check(r.headers.get('set-cookie')?.includes('HttpOnly') && r.headers.get('set-cookie')?.includes('SameSite=Lax'), 'recovery session cookie is HttpOnly and SameSite=Lax', r.headers.get('set-cookie'))

r = await call('/api/bootstrap', { cookie: recoveryUser.cookie })
check(r.status === 401, 'recovery revokes the old session', r.status)
r = await call('/api/bootstrap', { cookie: recoveredCookie })
check(r.status === 200, 'recovery signs the user in on a fresh session', r.status)

r = await call('/api/auth/recover', {
  method: 'POST',
  body: { username: recoveryUser.username, code: recoveryUser.recovery, new_password: 'another-pass-3' },
})
check(r.status === 401, 'consumed recovery code cannot be reused', r.data)

r = await call('/api/auth/login', {
  method: 'POST',
  body: { username: recoveryUser.username, password: recoveryUser.password },
})
check(r.status === 401, 'old password no longer works after recovery', r.status)
r = await call('/api/auth/login', {
  method: 'POST',
  body: { username: recoveryUser.username, password: 'recovered-pass-2' },
})
check(r.status === 200, 'new password works after recovery', r.status)

/* ------------------------------------------------------- password change ---- */

const changeUser = await register('change')
const other = await call('/api/auth/login', {
  method: 'POST',
  body: { username: changeUser.username, password: changeUser.password },
})
check(other.status === 200 && Boolean(other.cookie), 'second session created for password-change test')

r = await call('/api/auth/password', {
  method: 'PATCH',
  cookie: changeUser.cookie,
  body: { current_password: 'not-current', new_password: 'changed-pass-9' },
})
check(r.status === 401, 'password change requires the current password', r.data)

r = await call('/api/auth/password', {
  method: 'PATCH',
  cookie: changeUser.cookie,
  body: { current_password: changeUser.password, new_password: 'changed-pass-9' },
})
check(r.status === 200, 'password change succeeds', r.data)

r = await call('/api/bootstrap', { cookie: other.cookie })
check(r.status === 401, 'password change revokes other sessions', r.status)
r = await call('/api/bootstrap', { cookie: changeUser.cookie })
check(r.status === 200, 'password change keeps the current session', r.status)

r = await call('/api/auth/login', {
  method: 'POST',
  body: { username: changeUser.username, password: changeUser.password },
})
check(r.status === 401, 'old password fails after password change', r.status)
r = await call('/api/auth/login', {
  method: 'POST',
  body: { username: changeUser.username, password: 'changed-pass-9' },
})
check(r.status === 200, 'new password works after password change', r.status)

/* ------------------------------------------------------ recovery rotation ---- */

r = await call('/api/auth/recovery', {
  method: 'POST',
  cookie: changeUser.cookie,
  body: { password: 'not-current' },
})
check(r.status === 401, 'recovery-code creation requires the current password', r.data)

r = await call('/api/auth/recovery', {
  method: 'POST',
  cookie: changeUser.cookie,
  body: { password: 'changed-pass-9' },
})
const rotated = r.data.recovery_code
check(r.status === 200 && /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(rotated ?? ''), 'a new recovery code can be generated', r.data)

r = await call('/api/auth/recover', {
  method: 'POST',
  body: { username: changeUser.username, code: changeUser.recovery, new_password: 'rotated-pass-4' },
})
check(r.status === 401, 'rotating a recovery code invalidates the previous one', r.data)
r = await call('/api/auth/recover', {
  method: 'POST',
  body: { username: changeUser.username, code: rotated, new_password: 'rotated-pass-4' },
})
check(r.status === 200, 'rotated recovery code works', r.data)

console.log(fails === 0 ? 'ALL SECURITY CHECKS PASSED' : 'FAILURES: ' + fails)
process.exit(fails ? 1 : 0)
