import type { D1Database, Env, SessionUser } from './env'

/**
 * The personal movie diary lives beside the club data, but never inside it:
 * every row is keyed by the signed-in user so two members of the same club
 * keep entirely separate journals.
 */

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })
const fail = (message: string, status = 400) => json({ error: message }, status)
const now = () => new Date().toISOString()

const MOODS = new Set([
  'Inspired',
  'Happy',
  'Sad',
  'Mind-blown',
  'Nostalgic',
  'Cozy',
  'Tense',
  'Hopeful',
  'Melancholy',
  'Excited',
])
const COLORS = new Set(['cream', 'yellow', 'pink', 'green'])
const MEDIA = new Set(['movie', 'tv'])
const DATE = /^\d{4}-\d{2}-\d{2}$/

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function optionalText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

function dateValue(value: unknown): string | null {
  if (typeof value !== 'string' || !DATE.test(value)) return null
  const parsed = Date.parse(`${value}T00:00:00Z`)
  if (!Number.isFinite(parsed)) return null
  return value
}

function intValue(value: unknown, min: number, max: number): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(number)) return null
  const rounded = Math.round(number)
  if (rounded < min || rounded > max) return null
  return rounded
}

function ratingValue(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  return intValue(value, 1, 10)
}

function floatValue(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number * 100) / 100))
}

function tagList(value: unknown): string {
  if (!Array.isArray(value)) return '[]'
  const seen = new Set<string>()
  const tags: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const cleaned = item.trim().replace(/^#/, '').slice(0, 24)
    const key = cleaned.toLowerCase()
    if (!cleaned || seen.has(key)) continue
    seen.add(key)
    tags.push(cleaned)
    if (tags.length >= 8) break
  }
  return JSON.stringify(tags)
}

function parseList(value: string | null | undefined): string[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

interface DiaryEntryRow {
  id: string
  user_id: string
  movie_id: number | null
  media_type: string
  title: string
  year: number | null
  poster: string | null
  backdrop: string | null
  overview: string
  runtime: number | null
  genres: string
  release_date: string | null
  date: string
  rating: number | null
  mood: string
  thoughts: string
  quote: string
  memory: string
  tags: string
  poster_rot: number | null
  created_at: string
  updated_at: string
}

interface DiaryPageRow {
  id: string
  user_id: string
  title: string
  date: string
  body: string
  tags: string
  image: string | null
  created_at: string
  updated_at: string
}

interface DiarySettingsRow {
  user_id: string
  settings: string
  updated_at: string
}

interface DiaryMemoRow {
  id: string
  user_id: string
  entry_id: string | null
  page_id: string | null
  body: string
  color: string
  x: number
  y: number
  pinned: number
  created_at: string
  updated_at: string
}

const entryCard = (row: DiaryEntryRow) => ({
  id: row.id,
  movie_id: row.movie_id,
  media_type: row.media_type === 'tv' ? 'tv' : 'movie',
  title: row.title,
  year: row.year,
  poster: row.poster,
  backdrop: row.backdrop,
  overview: row.overview,
  runtime: row.runtime,
  genres: parseList(row.genres),
  release_date: row.release_date,
  date: row.date,
  rating: row.rating,
  mood: row.mood,
  thoughts: row.thoughts,
  quote: row.quote,
  memory: row.memory,
  tags: parseList(row.tags),
  poster_rot: row.poster_rot ?? 0,
  created_at: row.created_at,
  updated_at: row.updated_at,
})

const pageCard = (row: DiaryPageRow) => ({
  id: row.id,
  title: row.title,
  date: row.date,
  body: row.body,
  tags: parseList(row.tags),
  image: row.image,
  created_at: row.created_at,
  updated_at: row.updated_at,
})

const LEATHERS = new Set(['brown', 'black', 'burgundy', 'green'])
const RIBBONS = new Set(['crimson', 'gold', 'emerald', 'navy'])
const PAPERS = new Set(['cream', 'ivory', 'aged'])
const FONTS = new Set(['caveat', 'kalam'])

export const DEFAULT_SETTINGS = {
  coverTitle: 'My Movie Diary',
  inscription: 'Some stories stay with us.',
  leather: 'brown',
  ribbon: 'crimson',
  paper: 'cream',
  font: 'caveat',
  sound: true,
  volume: 0.55,
}

function settingsCard(row: DiarySettingsRow | null) {
  const stored = (() => {
    if (!row) return {} as Record<string, unknown>
    try {
      const parsed = JSON.parse(row.settings)
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
    } catch {
      return {} as Record<string, unknown>
    }
  })()
  return {
    coverTitle: optionalText(stored.coverTitle, 60) ?? DEFAULT_SETTINGS.coverTitle,
    inscription: optionalText(stored.inscription, 90) ?? DEFAULT_SETTINGS.inscription,
    leather: LEATHERS.has(String(stored.leather)) ? String(stored.leather) : DEFAULT_SETTINGS.leather,
    ribbon: RIBBONS.has(String(stored.ribbon)) ? String(stored.ribbon) : DEFAULT_SETTINGS.ribbon,
    paper: PAPERS.has(String(stored.paper)) ? String(stored.paper) : DEFAULT_SETTINGS.paper,
    font: FONTS.has(String(stored.font)) ? String(stored.font) : DEFAULT_SETTINGS.font,
    sound: typeof stored.sound === 'boolean' ? stored.sound : DEFAULT_SETTINGS.sound,
    volume: floatValue(stored.volume, 0, 1, DEFAULT_SETTINGS.volume),
  }
}

const memoCard = (row: DiaryMemoRow) => ({
  id: row.id,
  entry_id: row.entry_id,
  page_id: row.page_id,
  body: row.body,
  color: COLORS.has(row.color) ? row.color : 'cream',
  x: row.x,
  y: row.y,
  pinned: Boolean(row.pinned),
  created_at: row.created_at,
  updated_at: row.updated_at,
})

async function diaryPayload(db: D1Database, userId: string) {
  const [entries, pages, memos, settings] = await Promise.all([
    db
      .prepare('SELECT * FROM diary_entries WHERE user_id = ? ORDER BY date DESC, created_at DESC')
      .bind(userId)
      .all<DiaryEntryRow>(),
    db
      .prepare('SELECT * FROM diary_pages WHERE user_id = ? ORDER BY date DESC, created_at DESC')
      .bind(userId)
      .all<DiaryPageRow>(),
    db
      .prepare('SELECT * FROM diary_memos WHERE user_id = ? ORDER BY created_at ASC')
      .bind(userId)
      .all<DiaryMemoRow>(),
    db.prepare('SELECT * FROM diary_settings WHERE user_id = ?').bind(userId).first<DiarySettingsRow>(),
  ])
  return {
    entries: entries.results.map(entryCard),
    pages: pages.results.map(pageCard),
    memos: memos.results.map(memoCard),
    settings: settingsCard(settings),
  }
}

async function ownedEntry(db: D1Database, userId: string, id: string) {
  return await db
    .prepare('SELECT * FROM diary_entries WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<DiaryEntryRow>()
}

async function ownedPage(db: D1Database, userId: string, id: string) {
  return await db
    .prepare('SELECT * FROM diary_pages WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<DiaryPageRow>()
}

async function ownedMemo(db: D1Database, userId: string, id: string) {
  return await db
    .prepare('SELECT * FROM diary_memos WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<DiaryMemoRow>()
}

function movieFrom(body: Record<string, unknown>) {
  const movie = (body.movie && typeof body.movie === 'object' ? body.movie : body) as Record<string, unknown>
  const title = optionalText(movie.title, 200)
  if (!title) return null
  const mediaType = MEDIA.has(String(movie.media_type)) ? String(movie.media_type) : 'movie'
  return {
    movie_id: intValue(movie.movie_id, 0, 2_000_000_000),
    media_type: mediaType,
    title,
    year: intValue(movie.year, 1880, 2200),
    poster: optionalText(movie.poster, 500),
    backdrop: optionalText(movie.backdrop, 500),
    overview: text(movie.overview, 4000),
    runtime: intValue(movie.runtime, 1, 1440),
    genres: Array.isArray(movie.genres)
      ? JSON.stringify(
          movie.genres
            .filter((genre): genre is string => typeof genre === 'string')
            .map((genre) => genre.trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 8),
        )
      : '[]',
    release_date: dateValue(movie.release_date),
  }
}

export async function diaryApi(request: Request, env: Env, user: SessionUser): Promise<Response | null> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '') || '/api'
  const method = request.method.toUpperCase()
  if (path !== '/api/diary' && !path.startsWith('/api/diary/')) return null
  const db = env.DB

  if (path === '/api/diary' && method === 'GET') {
    return json(await diaryPayload(db, user.id))
  }

  const body = async (): Promise<Record<string, unknown>> => {
    const parsed = (await request.json().catch(() => null)) as Record<string, unknown> | null
    return parsed && typeof parsed === 'object' ? parsed : {}
  }

  if (path === '/api/diary/settings' && method === 'PATCH') {
    const input = await body()
    const existing = settingsCard(
      await db.prepare('SELECT * FROM diary_settings WHERE user_id = ?').bind(user.id).first<DiarySettingsRow>(),
    )
    const next = settingsCard({
      user_id: user.id,
      updated_at: now(),
      settings: JSON.stringify({ ...existing, ...input }),
    })
    await db
      .prepare(
        `INSERT INTO diary_settings (user_id, settings, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at`,
      )
      .bind(user.id, JSON.stringify(next), now())
      .run()
    return json({ settings: next })
  }

  /* ----------------------------------------------------------- entries --- */

  if (path === '/api/diary/entries' && method === 'POST') {
    const input = await body()
    const movie = movieFrom(input)
    if (!movie) return fail('Pick a movie for this entry.')
    const date = dateValue(input.date)
    if (!date) return fail('Choose the day you watched it.')
    const id = 'de_' + crypto.randomUUID()
    const stamp = now()
    const mood = typeof input.mood === 'string' && MOODS.has(input.mood) ? input.mood : ''
    await db
      .prepare(
        `INSERT INTO diary_entries (
           id, user_id, movie_id, media_type, title, year, poster, backdrop, overview, runtime,
           genres, release_date, date, rating, mood, thoughts, quote, memory, tags, poster_rot, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        user.id,
        movie.movie_id,
        movie.media_type,
        movie.title,
        movie.year,
        movie.poster,
        movie.backdrop,
        movie.overview,
        movie.runtime,
        movie.genres,
        movie.release_date,
        date,
        ratingValue(input.rating),
        mood,
        text(input.thoughts, 8000),
        text(input.quote, 800),
        text(input.memory, 2000),
        tagList(input.tags),
        intValue(input.poster_rot, -12, 12) ?? 0,
        stamp,
        stamp,
      )
      .run()
    const row = await ownedEntry(db, user.id, id)
    return row ? json({ entry: entryCard(row) }, 201) : fail('Could not save this entry.', 500)
  }

  const entryMatch = path.match(/^\/api\/diary\/entries\/([A-Za-z0-9_-]{6,64})$/)
  if (entryMatch) {
    const id = entryMatch[1]
    const existing = await ownedEntry(db, user.id, id)
    if (!existing) return fail('Entry not found', 404)
    if (method === 'PATCH') {
      const input = await body()
      const date = input.date === undefined ? existing.date : dateValue(input.date)
      if (!date) return fail('Choose the day you watched it.')
      const mood =
        input.mood === undefined
          ? existing.mood
          : typeof input.mood === 'string' && MOODS.has(input.mood)
            ? input.mood
            : ''
      await db
        .prepare(
          `UPDATE diary_entries SET date = ?, rating = ?, mood = ?, thoughts = ?, quote = ?, memory = ?,
             tags = ?, poster_rot = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
        )
        .bind(
          date,
          input.rating === undefined ? existing.rating : ratingValue(input.rating),
          mood,
          input.thoughts === undefined ? existing.thoughts : text(input.thoughts, 8000),
          input.quote === undefined ? existing.quote : text(input.quote, 800),
          input.memory === undefined ? existing.memory : text(input.memory, 2000),
          input.tags === undefined ? existing.tags : tagList(input.tags),
          input.poster_rot === undefined ? existing.poster_rot ?? 0 : intValue(input.poster_rot, -12, 12) ?? 0,
          now(),
          id,
          user.id,
        )
        .run()
      return json({ ok: true })
    }
    if (method === 'DELETE') {
      await db.batch([
        db.prepare('DELETE FROM diary_memos WHERE user_id = ? AND entry_id = ?').bind(user.id, id),
        db.prepare('DELETE FROM diary_entries WHERE id = ? AND user_id = ?').bind(id, user.id),
      ])
      return json({ ok: true })
    }
  }

  /* ------------------------------------------------------------- pages --- */

  if (path === '/api/diary/pages' && method === 'POST') {
    const input = await body()
    const date = dateValue(input.date) ?? now().slice(0, 10)
    const id = 'dp_' + crypto.randomUUID()
    const stamp = now()
    await db
      .prepare(
        `INSERT INTO diary_pages (id, user_id, title, date, body, tags, image, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        user.id,
        optionalText(input.title, 120) ?? 'Untitled page',
        date,
        text(input.body, 20000),
        tagList(input.tags),
        optionalText(input.image, 500),
        stamp,
        stamp,
      )
      .run()
    const row = await ownedPage(db, user.id, id)
    return row ? json({ page: pageCard(row) }, 201) : fail('Could not save this page.', 500)
  }

  const pageMatch = path.match(/^\/api\/diary\/pages\/([A-Za-z0-9_-]{6,64})$/)
  if (pageMatch) {
    const id = pageMatch[1]
    const existing = await ownedPage(db, user.id, id)
    if (!existing) return fail('Page not found', 404)
    if (method === 'PATCH') {
      const input = await body()
      const date = input.date === undefined ? existing.date : dateValue(input.date)
      if (!date) return fail('Choose a date for this page.')
      await db
        .prepare('UPDATE diary_pages SET title = ?, date = ?, body = ?, tags = ?, image = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .bind(
          input.title === undefined ? existing.title : optionalText(input.title, 120) ?? 'Untitled page',
          date,
          input.body === undefined ? existing.body : text(input.body, 20000),
          input.tags === undefined ? existing.tags : tagList(input.tags),
          input.image === undefined ? existing.image : optionalText(input.image, 500),
          now(),
          id,
          user.id,
        )
        .run()
      return json({ ok: true })
    }
    if (method === 'DELETE') {
      await db.batch([
        db.prepare('DELETE FROM diary_memos WHERE user_id = ? AND page_id = ?').bind(user.id, id),
        db.prepare('DELETE FROM diary_pages WHERE id = ? AND user_id = ?').bind(id, user.id),
      ])
      return json({ ok: true })
    }
  }

  /* ------------------------------------------------------------- memos --- */

  if (path === '/api/diary/memos' && method === 'POST') {
    const input = await body()
    const entryId = optionalText(input.entry_id, 64)
    const pageId = optionalText(input.page_id, 64)
    if (entryId && !(await ownedEntry(db, user.id, entryId))) return fail('Entry not found', 404)
    if (pageId && !(await ownedPage(db, user.id, pageId))) return fail('Page not found', 404)
    const id = 'dm_' + crypto.randomUUID()
    const stamp = now()
    await db
      .prepare(
        `INSERT INTO diary_memos (id, user_id, entry_id, page_id, body, color, x, y, pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        user.id,
        entryId,
        pageId,
        text(input.body, 1000),
        COLORS.has(String(input.color)) ? String(input.color) : 'cream',
        floatValue(input.x, 0, 92, 14),
        floatValue(input.y, 0, 92, 14),
        input.pinned ? 1 : 0,
        stamp,
        stamp,
      )
      .run()
    const row = await ownedMemo(db, user.id, id)
    return row ? json({ memo: memoCard(row) }, 201) : fail('Could not save this note.', 500)
  }

  const memoMatch = path.match(/^\/api\/diary\/memos\/([A-Za-z0-9_-]{6,64})$/)
  if (memoMatch) {
    const id = memoMatch[1]
    const existing = await ownedMemo(db, user.id, id)
    if (!existing) return fail('Note not found', 404)
    if (method === 'PATCH') {
      const input = await body()
      await db
        .prepare('UPDATE diary_memos SET body = ?, color = ?, x = ?, y = ?, pinned = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .bind(
          input.body === undefined ? existing.body : text(input.body, 1000),
          input.color === undefined
            ? existing.color
            : COLORS.has(String(input.color))
              ? String(input.color)
              : 'cream',
          input.x === undefined ? existing.x : floatValue(input.x, 0, 92, existing.x),
          input.y === undefined ? existing.y : floatValue(input.y, 0, 92, existing.y),
          input.pinned === undefined ? existing.pinned : input.pinned ? 1 : 0,
          now(),
          id,
          user.id,
        )
        .run()
      return json({ ok: true })
    }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM diary_memos WHERE id = ? AND user_id = ?').bind(id, user.id).run()
      return json({ ok: true })
    }
  }

  return fail('Not found', 404)
}
