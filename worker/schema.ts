import type { D1Database } from './env'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT,
  password_hash TEXT,
  password_salt TEXT,
  avatar TEXT NOT NULL DEFAULT '🎬',
  accent TEXT NOT NULL DEFAULT '#e50914',
  picture TEXT,
  bio TEXT NOT NULL DEFAULT '',
  favorite_genres TEXT NOT NULL DEFAULT '[]',
  favorite_movie TEXT,
  is_guest INTEGER NOT NULL DEFAULT 0,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  cinema_chat_alerts INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clubs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  emoji TEXT NOT NULL DEFAULT '🎬',
  invite_code TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  club_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL,
  PRIMARY KEY (club_id, user_id)
);
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL,
  movie_id INTEGER,
  media_type TEXT NOT NULL DEFAULT 'movie',
  title TEXT NOT NULL,
  year INTEGER,
  poster TEXT,
  backdrop TEXT,
  overview TEXT NOT NULL DEFAULT '',
  runtime INTEGER,
  genres TEXT NOT NULL DEFAULT '[]',
  rating REAL,
  release_date TEXT,
  date TEXT NOT NULL,
  time TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'upcoming',
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS watchlist (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL,
  movie_id INTEGER,
  media_type TEXT NOT NULL DEFAULT 'movie',
  title TEXT NOT NULL,
  year INTEGER,
  poster TEXT,
  backdrop TEXT,
  overview TEXT NOT NULL DEFAULT '',
  runtime INTEGER,
  genres TEXT NOT NULL DEFAULT '[]',
  rating REAL,
  release_date TEXT,
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reactions (
  entry_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  rating INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, user_id)
);
CREATE TABLE IF NOT EXISTS picks (
  club_id TEXT NOT NULL,
  ym TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  picked_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (club_id, ym)
);
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cinema_sessions (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  movie TEXT NOT NULL DEFAULT '{}',
  source_url TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'sync',
  status TEXT NOT NULL DEFAULT 'lobby',
  position REAL NOT NULL DEFAULT 0,
  playback_rate REAL NOT NULL DEFAULT 1,
  anchor_at TEXT NOT NULL,
  host_seen_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE TABLE IF NOT EXISTS cinema_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  club_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  reactions TEXT NOT NULL DEFAULT '{}',
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entries_club_date ON entries (club_id, date);
CREATE INDEX IF NOT EXISTS watchlist_club ON watchlist (club_id, created_at);
CREATE INDEX IF NOT EXISTS activity_club ON activity (club_id, created_at);
CREATE INDEX IF NOT EXISTS members_user ON members (user_id);
CREATE TABLE IF NOT EXISTS recovery_codes (
  user_id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  code_salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  club_id TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL,
  actor_id TEXT,
  entity_id TEXT,
  dedupe_key TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE TABLE IF NOT EXISTS notification_mutes (
  user_id TEXT NOT NULL,
  club_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, club_id)
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS notification_mutes_club ON notification_mutes (club_id);
CREATE TABLE IF NOT EXISTS diary_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  movie_id INTEGER,
  media_type TEXT NOT NULL DEFAULT 'movie',
  title TEXT NOT NULL,
  year INTEGER,
  poster TEXT,
  backdrop TEXT,
  overview TEXT NOT NULL DEFAULT '',
  runtime INTEGER,
  genres TEXT NOT NULL DEFAULT '[]',
  release_date TEXT,
  date TEXT NOT NULL,
  rating INTEGER,
  mood TEXT NOT NULL DEFAULT '',
  thoughts TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL DEFAULT '',
  memory TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  poster_rot INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS diary_pages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  image TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS diary_memos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  entry_id TEXT,
  page_id TEXT,
  body TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'cream',
  x REAL NOT NULL DEFAULT 14,
  y REAL NOT NULL DEFAULT 14,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS diary_settings (
  user_id TEXT PRIMARY KEY,
  settings TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS diary_entries_user_date ON diary_entries (user_id, date);
CREATE INDEX IF NOT EXISTS diary_pages_user_date ON diary_pages (user_id, date);
CREATE INDEX IF NOT EXISTS diary_memos_user ON diary_memos (user_id, created_at);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS system_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS cinema_active_club ON cinema_sessions (club_id) WHERE status <> 'ended';
CREATE INDEX IF NOT EXISTS cinema_messages_session ON cinema_messages (session_id, created_at);
`

// D1's exec() parses one statement per line, so every DDL statement is sent
// separately and flattened onto a single line. The schema has no semicolons
// or meaningful whitespace inside literals.
const STATEMENTS = SCHEMA.split(';')
  .map((statement) => statement.replace(/\s+/g, ' ').trim())
  .filter(Boolean)

let ready: Promise<void> | null = null

/** Lazily create the schema on first use so a fresh D1 database just works. */
export function ensureSchema(db: D1Database): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const statement of STATEMENTS) {
        await db.exec(statement)
      }
      // Databases created before username/password accounts existed need the
      // new columns added in place rather than recreated.
      const columns = await db.prepare('PRAGMA table_info(users)').all<{ name: string }>()
      const names = new Set(columns.results.map((column) => column.name))
      const additions = [
        ['username', 'TEXT'],
        ['password_hash', 'TEXT'],
        ['password_salt', 'TEXT'],
        ['bio', "TEXT NOT NULL DEFAULT ''"],
        ['favorite_genres', "TEXT NOT NULL DEFAULT '[]'"],
        ['favorite_movie', 'TEXT'],
        ['timezone', "TEXT NOT NULL DEFAULT 'UTC'"],
        ['cinema_chat_alerts', 'INTEGER NOT NULL DEFAULT 1'],
      ] as const
      for (const [name, type] of additions) {
        if (!names.has(name)) await db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`)
      }
      await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users (username)')

      // Clubs created before timezone support inherit the creator's timezone
      // once. A club that later intentionally chooses UTC keeps it.
      const clubColumns = await db.prepare('PRAGMA table_info(clubs)').all<{ name: string }>()
      if (!clubColumns.results.some((column) => column.name === 'timezone')) {
        await db.exec("ALTER TABLE clubs ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC'")
      }
      const backfilled = await db
        .prepare("SELECT value FROM system_state WHERE key = 'club_timezone_backfill'")
        .first()
      if (!backfilled) {
        await db.exec(
          "UPDATE clubs SET timezone = COALESCE((SELECT timezone FROM users WHERE users.id = clubs.created_by), 'UTC') WHERE timezone = 'UTC'",
        )
        await db
          .prepare("INSERT INTO system_state (key, value, updated_at) VALUES ('club_timezone_backfill', '1', ?)")
          .bind(new Date().toISOString())
          .run()
      }
      // Journals created before photograph placement existed get the column now.
      const diaryColumns = await db.prepare('PRAGMA table_info(diary_entries)').all<{ name: string }>()
      if (!diaryColumns.results.some((column) => column.name === 'poster_rot')) {
        await db.exec('ALTER TABLE diary_entries ADD COLUMN poster_rot INTEGER NOT NULL DEFAULT 0')
      }
      // Existing entries and watchlist rows predate TV support and stay movies.
      for (const table of ['entries', 'watchlist']) {
        const info = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
        if (!info.results.some((column) => column.name === 'media_type')) {
          await db.exec(`ALTER TABLE ${table} ADD COLUMN media_type TEXT NOT NULL DEFAULT 'movie'`)
        }
      }
    })().catch((error) => {
      ready = null
      throw error
    })
  }
  return ready
}
