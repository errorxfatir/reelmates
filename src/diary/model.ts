import type { DiaryEntry, DiaryMemo, DiaryPage } from '../lib/types'

export type DiaryMode = 'closed' | 'opening' | 'open' | 'turning' | 'writing' | 'closing'
export type TurnDirection = 'next' | 'prev'

export interface Spread {
  key: string
  kind: 'index' | 'entry' | 'page' | 'notes'
  entry: DiaryEntry | null
  page: DiaryPage | null
  memos: DiaryMemo[]
}

export const MEMO_GROUP = 4

export function buildSpreads(entries: DiaryEntry[], pages: DiaryPage[], memos: DiaryMemo[]): Spread[] {
  const byDate = (a: { date: string; created_at: string }, b: { date: string; created_at: string }) =>
    b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)

  const spreads: Spread[] = [
    { key: 'index', kind: 'index', entry: null, page: null, memos: [] },
    ...entries
      .slice()
      .sort(byDate)
      .map((entry) => ({
        key: `entry:${entry.id}`,
        kind: 'entry' as const,
        entry,
        page: null,
        memos: memos.filter((memo) => memo.entry_id === entry.id),
      })),
    ...pages
      .slice()
      .sort(byDate)
      .map((page) => ({
        key: `page:${page.id}`,
        kind: 'page' as const,
        entry: null,
        page,
        memos: memos.filter((memo) => memo.page_id === page.id),
      })),
  ]

  const loose = memos.filter((memo) => !memo.entry_id && !memo.page_id)
  for (let i = 0; i < loose.length; i += MEMO_GROUP) {
    spreads.push({
      key: `notes:${i}`,
      kind: 'notes',
      entry: null,
      page: null,
      memos: loose.slice(i, i + MEMO_GROUP),
    })
  }
  return spreads
}

export function posterUrl(poster: string | null | undefined, size = 'w500') {
  if (!poster) return null
  if (poster.startsWith('http')) return poster
  return `https://image.tmdb.org/t/p/${size}${poster}`
}

export function niceDate(iso: string) {
  const date = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}

export function shortDate(iso: string) {
  const date = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

export function yearMonth(iso: string) {
  return iso.slice(0, 7)
}

export function monthMatrix(ym: string) {
  const [y, m] = ym.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const start = new Date(first)
  start.setDate(1 - first.getDay())
  const cells: { iso: string; day: number; inMonth: boolean }[] = []
  for (let i = 0; i < 42; i += 1) {
    const day = new Date(start)
    day.setDate(start.getDate() + i)
    const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    cells.push({ iso, day: day.getDate(), inMonth: day.getMonth() === m - 1 && day.getFullYear() === y })
  }
  return cells
}

export function monthLabel(ym: string) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

export function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split('-').map(Number)
  const date = new Date(y, m - 1 + delta, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function onThisDay(entries: DiaryEntry[]) {
  const now = new Date()
  return entries.filter((entry) => {
    const date = new Date(`${entry.date}T12:00:00`)
    return date.getMonth() === now.getMonth() && date.getDate() === now.getDate() && date.getFullYear() < now.getFullYear()
  })
}

export function forgotten(entries: DiaryEntry[]) {
  if (entries.length < 4) return []
  return entries
    .slice()
    .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
    .slice(0, 3)
}

export function milestones(entries: DiaryEntry[]) {
  const count = entries.length
  const stamps: { key: string; label: string; earned: boolean }[] = [
    { key: 'first', label: 'First memory', earned: count >= 1 },
    { key: 'ten', label: '10 films', earned: count >= 10 },
    { key: 'fifty', label: '50 films', earned: count >= 50 },
    { key: 'hundred', label: '100 films', earned: count >= 100 },
  ]
  const dates = entries.map((entry) => entry.date).sort()
  const first = dates[0]
  const yearEarned =
    Boolean(first) && Date.now() - new Date(`${first}T12:00:00`).getTime() > 365 * 24 * 60 * 60 * 1000
  stamps.push({ key: 'year', label: 'One year', earned: yearEarned })
  return stamps
}
