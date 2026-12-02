import { buildPushPayload, type PushSubscription } from '@block65/webcrypto-web-push'
import type { Env } from './env'

export interface WaitUntil {
  waitUntil(promise: Promise<unknown>): void
}

export type NotificationKind = 'entry' | 'reaction' | 'watchlist' | 'member' | 'club' | 'cinema' | 'comment' | 'invite' | 'reminder'

export interface ClubNotification {
  clubId: string
  actorId: string
  kind: NotificationKind
  title: string
  body?: string
  link: string
  entityId?: string
  dedupeKey?: string
}

interface PushRow {
  endpoint: string
  p256dh: string
  auth: string
}

const nowISO = () => new Date().toISOString()
const PUSH_TTL = 60 * 60 * 24

export function pushPublicKey(env: Env) {
  const key = (env.VAPID_PUBLIC_KEY ?? '').trim()
  return key || null
}

function vapidConfig(env: Env) {
  const publicKey = pushPublicKey(env)
  const privateKey = (env.VAPID_PRIVATE_KEY ?? '').trim()
  if (!publicKey || !privateKey) return null
  return {
    subject: (env.VAPID_SUBJECT ?? 'https://reelmates.freebuff.page').trim(),
    publicKey,
    privateKey,
  }
}

export function pushEnabled(env: Env) {
  return Boolean(vapidConfig(env))
}

async function pushEligible(env: Env, userIds: string[], clubId: string | null, kind: NotificationKind) {
  if (userIds.length === 0 || !clubId) return userIds
  const placeholders = userIds.map(() => '?').join(', ')
  const [muted, cinemaOff] = await Promise.all([
    env.DB.prepare(
      `SELECT user_id FROM notification_mutes WHERE club_id = ? AND user_id IN (${placeholders})`,
    )
      .bind(clubId, ...userIds)
      .all<{ user_id: string }>(),
    kind === 'comment'
      ? env.DB.prepare(
          `SELECT id FROM users WHERE cinema_chat_alerts = 0 AND id IN (${placeholders})`,
        )
          .bind(...userIds)
          .all<{ id: string }>()
      : Promise.resolve({ results: [] as { id: string }[] }),
  ])
  const blocked = new Set(muted.results.map((row) => row.user_id))
  for (const row of cinemaOff.results) blocked.add(row.id)
  return userIds.filter((id) => !blocked.has(id))
}

async function subscriptionsForUsers(env: Env, userIds: string[]): Promise<PushRow[]> {
  if (userIds.length === 0) return []
  const placeholders = userIds.map(() => '?').join(', ')
  const rows = await env.DB.prepare(
    `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${placeholders})`,
  )
    .bind(...userIds)
    .all<PushRow>()
  return rows.results
}

/** Add the owning club to an internal notification link when it is missing. */
export function withClubContext(link: string, clubId: string | null | undefined) {
  if (!clubId || !link.startsWith('/')) return link
  try {
    const url = new URL(link, 'https://reelmates.local')
    if (!url.searchParams.has('club')) url.searchParams.set('club', clubId)
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return link
  }
}

function endpointHost(endpoint: string) {
  try {
    return new URL(endpoint).hostname
  } catch {
    return 'unknown endpoint'
  }
}

async function deliverPush(endpoint: string, message: RequestInit) {
  let lastStatus = 0
  let lastError: unknown = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(endpoint, message)
      lastStatus = response.status
      if (response.ok || response.status === 404 || response.status === 410) return response
      if (response.status < 500) return response
    } catch (error) {
      lastError = error
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 250))
  }
  if (lastError) throw lastError
  return new Response(null, { status: lastStatus || 500 })
}

/** Send one payload to every browser subscription belonging to these users. */
export async function sendPushToUsers(
  env: Env,
  userIds: string[],
  payload: { title: string; body: string; url: string; tag?: string },
): Promise<{ sent: number; failed: number; removed: number }> {
  const config = vapidConfig(env)
  if (!config || userIds.length === 0) return { sent: 0, failed: 0, removed: 0 }
  const subscriptions = await subscriptionsForUsers(env, [...new Set(userIds)])
  const result = { sent: 0, failed: 0, removed: 0 }
  await Promise.all(
    subscriptions.map(async (row) => {
      const subscription: PushSubscription = {
        endpoint: row.endpoint,
        expirationTime: null,
        keys: { p256dh: row.p256dh, auth: row.auth },
      }
      try {
        const message = await buildPushPayload(
          {
            data: {
              title: payload.title.slice(0, 120),
              body: payload.body.slice(0, 240),
              url: payload.url,
              tag: payload.tag ?? 'reelmates',
            },
            options: { ttl: PUSH_TTL, urgency: 'high' },
          },
          subscription,
          config,
        )
        const response = await deliverPush(row.endpoint, message)
        if (response.status === 404 || response.status === 410) {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(row.endpoint).run()
          result.removed += 1
        } else if (response.ok) {
          result.sent += 1
        } else {
          result.failed += 1
          console.error('Push delivery failed', endpointHost(row.endpoint), response.status)
        }
      } catch (error) {
        result.failed += 1
        console.error('Push delivery failed', endpointHost(row.endpoint), error instanceof Error ? error.message : 'unknown error')
      }
    }),
  )
  return result
}

function queuePush(
  env: Env,
  ctx: WaitUntil | undefined,
  userIds: string[],
  payload: { title: string; body: string; url: string; tag?: string },
) {
  if (!pushEnabled(env) || userIds.length === 0) return
  const task = sendPushToUsers(env, userIds, payload)
  if (ctx) ctx.waitUntil(task)
  else void task
}

/** Fan an activity out to every other member of a club. */
export async function notifyClub(env: Env, ctx: WaitUntil | undefined, input: ClubNotification) {
  const { clubId, actorId } = input
  const members = await env.DB.prepare('SELECT user_id FROM members WHERE club_id = ? AND user_id <> ?')
    .bind(clubId, actorId)
    .all<{ user_id: string }>()
  const recipients = members.results.map((row) => row.user_id)
  if (recipients.length === 0) return

  const stamp = nowISO()
  const body = (input.body ?? '').slice(0, 280)
  const link = withClubContext(input.link, clubId)
  await env.DB.batch(
    recipients.map((userId) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO notifications
         (id, user_id, club_id, kind, title, body, link, actor_id, entity_id, dedupe_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        userId,
        clubId,
        input.kind,
        input.title.slice(0, 140),
        body,
        link.slice(0, 500),
        actorId,
        input.entityId ?? null,
        input.dedupeKey ?? null,
        stamp,
      ),
    ),
  )
  const pushRecipients = await pushEligible(env, recipients, clubId, input.kind)
  queuePush(env, ctx, pushRecipients, {
    title: input.title,
    body,
    url: link,
    tag: `${input.clubId}:${input.entityId ?? input.kind}`,
  })
}

/** A targeted notification (used for invitations and reminders). */
export async function notifyUser(
  env: Env,
  ctx: WaitUntil | undefined,
  input: {
    userId: string
    clubId?: string | null
    actorId?: string | null
    kind: NotificationKind
    title: string
    body?: string
    link: string
    entityId?: string
    dedupeKey?: string
  },
) {
  const existing = input.dedupeKey
    ? await env.DB.prepare('SELECT id FROM notifications WHERE user_id = ? AND dedupe_key = ?')
        .bind(input.userId, input.dedupeKey)
        .first()
    : null
  if (existing) return false
  const link = withClubContext(input.link, input.clubId)
  await env.DB.prepare(
    `INSERT OR IGNORE INTO notifications
     (id, user_id, club_id, kind, title, body, link, actor_id, entity_id, dedupe_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      input.userId,
      input.clubId ?? null,
      input.kind,
      input.title.slice(0, 140),
      (input.body ?? '').slice(0, 280),
      link.slice(0, 500),
      input.actorId ?? null,
      input.entityId ?? null,
      input.dedupeKey ?? null,
      nowISO(),
    )
    .run()
  const pushRecipients = await pushEligible(
    env,
    [input.userId],
    input.clubId ?? null,
    input.kind,
  )
  queuePush(env, ctx, pushRecipients, {
    title: input.title,
    body: input.body ?? '',
    url: link,
    tag: `${input.clubId ?? 'reelmates'}:${input.entityId ?? input.kind}`,
  })
  return true
}

export function validTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date())
    return value
  } catch {
    return null
  }
}

function localClock(timezone: string, at = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(at)
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
    return {
      date: `${value('year')}-${value('month')}-${value('day')}`,
      minutes: Number(value('hour')) * 60 + Number(value('minute')),
    }
  } catch {
    const date = at.toISOString().slice(0, 10)
    return { date, minutes: at.getUTCHours() * 60 + at.getUTCMinutes() }
  }
}

function dayOrdinal(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return Date.UTC(year, month - 1, day) / 86_400_000
}

function reminderIsDue(entry: { date: string; time: string | null }, timezone: string, at: Date) {
  const local = localClock(timezone, at)
  const dayOffset = dayOrdinal(local.date) - dayOrdinal(entry.date)
  if (!entry.time) return dayOffset === 0 && local.minutes >= 9 * 60
  const [hours, minutes] = entry.time.split(':').map(Number)
  const eventMinutes = hours * 60 + minutes
  if (!Number.isFinite(eventMinutes)) return dayOffset === 0 && local.minutes >= 9 * 60
  // Compare against the event's local clock, allowing the window to cross
  // midnight. Two hours before the advertised start, with a three-hour
  // catch-up window for a delayed scheduler invocation.
  const relativeMinutes = dayOffset * 24 * 60 + local.minutes
  return relativeMinutes >= eventMinutes - 120 && relativeMinutes <= eventMinutes + 180
}

/**
 * Reminders are delivered by the Worker's scheduled trigger every five
 * minutes. The authenticated notification poll also calls this as a fallback
 * for local development, but nobody has to be logged in for the cron path.
 * Movie-night times belong to the club's timezone, so every member is
 * reminded at the same real-world moment.
 */
export async function runReminders(env: Env, ctx: WaitUntil | undefined) {
  const now = new Date()
  const utcDate = now.toISOString().slice(0, 10)
  const from = new Date(`${utcDate}T00:00:00Z`)
  from.setUTCDate(from.getUTCDate() - 2)
  const to = new Date(`${utcDate}T00:00:00Z`)
  to.setUTCDate(to.getUTCDate() + 2)

  const entries = await env.DB.prepare(
    `SELECT e.id, e.club_id, e.title, e.date, e.time, c.name AS club_name,
            COALESCE(c.timezone, 'UTC') AS club_timezone
     FROM entries e
     JOIN clubs c ON c.id = e.club_id
     WHERE e.date BETWEEN ? AND ? AND e.status <> 'watched'
     ORDER BY e.date ASC, COALESCE(e.time, '') ASC`,
  )
    .bind(from.toISOString().slice(0, 10), to.toISOString().slice(0, 10))
    .all<{
      id: string
      club_id: string
      title: string
      date: string
      time: string | null
      club_name: string
      club_timezone: string
    }>()

  let created = 0
  for (const entry of entries.results) {
    if (!reminderIsDue(entry, entry.club_timezone, now)) continue
    const dedupeKey = `reminder:${entry.id}:${entry.date}`
    const members = await env.DB.prepare(
      'SELECT user_id FROM members WHERE club_id = ?',
    )
      .bind(entry.club_id)
      .all<{ user_id: string }>()
    const userIds = members.results.map((row) => row.user_id)
    if (userIds.length === 0) continue

    const placeholders = userIds.map(() => '?').join(', ')
    const existing = await env.DB.prepare(
      `SELECT user_id FROM notifications WHERE dedupe_key = ? AND user_id IN (${placeholders})`,
    )
      .bind(dedupeKey, ...userIds)
      .all<{ user_id: string }>()
    const done = new Set(existing.results.map((row) => row.user_id))
    const recipients = userIds.filter((id) => !done.has(id))
    if (recipients.length === 0) continue

    const title = `Tonight: ${entry.title}`
    const body = `${entry.club_name}${entry.time ? ` · ${entry.time}` : ' · time still open'} · ${entry.club_timezone}`
    const link = `/calendar?entry=${entry.id}&club=${entry.club_id}`
    const stamp = nowISO()
    await env.DB.batch(
      recipients.map((recipient) =>
        env.DB.prepare(
          `INSERT OR IGNORE INTO notifications
           (id, user_id, club_id, kind, title, body, link, actor_id, entity_id, dedupe_key, created_at)
           VALUES (?, ?, ?, 'reminder', ?, ?, ?, NULL, ?, ?, ?)`,
        ).bind(
          crypto.randomUUID(),
          recipient,
          entry.club_id,
          title,
          body,
          link,
          entry.id,
          dedupeKey,
          stamp,
        ),
      ),
    )
    created += recipients.length
    queuePush(env, ctx, recipients, {
      title,
      body,
      url: link,
      tag: `reminder:${entry.id}`,
    })
  }
  return created
}

/** Kept for the notification-poll fallback and existing callers. */
export async function ensureReminders(env: Env, ctx: WaitUntil | undefined, _userId: string) {
  // The cron endpoint is the primary path. If no external scheduler is
  // configured, opening the app still catches up, but at most every four
  // minutes instead of on every 30-second notification poll.
  const last = await env.DB.prepare("SELECT value FROM system_state WHERE key = 'last_reminder_poll'")
    .first<{ value: string }>()
  if (last && Date.now() - Date.parse(last.value) < 4 * 60 * 1000) return
  const stamp = nowISO()
  await env.DB.prepare(
    `INSERT INTO system_state (key, value, updated_at) VALUES ('last_reminder_poll', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(stamp, stamp)
    .run()
  await runReminders(env, ctx)
}
