import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import type { Entry, Reaction, WatchStatus } from './types'

/** Class merge helper used by the shadcn/ui components in src/components/ui. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function toISO(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function todayISO() {
  return toISO(new Date())
}

export function parseISO(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

export function ymOf(value: string | Date) {
  if (value instanceof Date) return `${value.getFullYear()}-${pad(value.getMonth() + 1)}`
  return value.slice(0, 7)
}

export function ymParts(ym: string) {
  const [year, month] = ym.split('-').map(Number)
  return { year, month }
}

export function monthLabel(ym: string) {
  const { year, month } = ymParts(ym)
  return `${MONTHS[month - 1]} ${year}`
}

export function shortMonth(ym: string) {
  const { month } = ymParts(ym)
  return MONTHS[month - 1].slice(0, 3)
}

export function addMonths(ym: string, delta: number) {
  const { year, month } = ymParts(ym)
  const date = new Date(year, month - 1 + delta, 1)
  return ymOf(date)
}

/** Six weeks of cells, Monday first, covering the whole month. */
export function monthCells(ym: string): string[] {
  const { year, month } = ymParts(ym)
  const first = new Date(year, month - 1, 1)
  const offset = (first.getDay() + 6) % 7
  const start = new Date(year, month - 1, 1 - offset)
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    return toISO(date)
  })
}

export function weekCells(anchor: string): string[] {
  const date = parseISO(anchor)
  const offset = (date.getDay() + 6) % 7
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset)
  return Array.from({ length: 7 }, (_, index) => toISO(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index)))
}

export function formatDay(iso: string, options: { weekday?: boolean; month?: boolean; year?: boolean } = {}) {
  const date = parseISO(iso)
  const parts: string[] = []
  if (options.weekday !== false) parts.push(WEEKDAYS[(date.getDay() + 6) % 7])
  parts.push(`${MONTHS[date.getMonth()].slice(0, 3)} ${date.getDate()}`)
  if (options.year) parts.push(String(date.getFullYear()))
  return parts.join(' ')
}

export function formatLongDate(iso: string) {
  const date = parseISO(iso)
  return `${WEEKDAYS[(date.getDay() + 6) % 7]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`
}

export function formatTime(time: string | null) {
  if (!time) return ''
  const [hours, minutes] = time.split(':').map(Number)
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const hour = hours % 12 === 0 ? 12 : hours % 12
  return `${hour}:${pad(minutes)} ${suffix}`
}

export function relativeDay(iso: string) {
  const today = todayISO()
  if (iso === today) return 'Tonight'
  const target = parseISO(iso).getTime()
  const base = parseISO(today).getTime()
  const diff = Math.round((target - base) / 86400000)
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  if (diff > 1 && diff < 7) return `In ${diff} days`
  return formatDay(iso)
}

export function monthDays(ym: string) {
  const { year, month } = ymParts(ym)
  return new Date(year, month, 0).getDate()
}

export function isWeekend(iso: string) {
  const day = parseISO(iso).getDay()
  return day === 0 || day === 6
}

export function groupByDate(entries: Entry[]) {
  const map = new Map<string, Entry[]>()
  for (const entry of entries) {
    const list = map.get(entry.date) ?? []
    list.push(entry)
    map.set(entry.date, list)
  }
  for (const list of map.values()) {
    list.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'))
  }
  return map
}

export function posterUrl(path: string | null | undefined, size = 'w342') {
  if (!path) return null
  if (path.startsWith('http')) return path
  return `https://image.tmdb.org/t/p/${size}${path}`
}

export function backdropUrl(path: string | null | undefined) {
  return posterUrl(path, 'w1280')
}

export function runtimeLabel(minutes: number | null | undefined) {
  if (!minutes) return null
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `${rest}m`
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

export function reactionScore(reactions: Reaction[]) {
  const rated = reactions.filter((reaction) => typeof reaction.rating === 'number')
  if (!rated.length) return null
  return Math.round((rated.reduce((total, reaction) => total + (reaction.rating ?? 0), 0) / rated.length) * 10) / 10
}

export const STATUS_LABEL: Record<WatchStatus, string> = {
  upcoming: 'Upcoming',
  watching: 'Now watching',
  watched: 'Watched',
}

export function monthStats(entries: Entry[], ym: string) {
  const inMonth = entries.filter((entry) => entry.date.startsWith(ym))
  const watched = inMonth.filter((entry) => entry.status === 'watched')
  const ratings = watched.flatMap((entry) => entry.reactions.filter((reaction) => reaction.rating !== null))
  const genreCounts = new Map<string, number>()
  for (const entry of inMonth) for (const genre of entry.genres) genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1)
  const topGenre = [...genreCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  const minutes = watched.reduce((total, entry) => total + (entry.runtime ?? 0), 0)
  const nights = new Set(inMonth.map((entry) => entry.date)).size
  return {
    scheduled: inMonth.length,
    watched: watched.length,
    upcoming: inMonth.filter((entry) => entry.status !== 'watched').length,
    avgRating: ratings.length
      ? Math.round((ratings.reduce((total, reaction) => total + (reaction.rating ?? 0), 0) / ratings.length) * 10) / 10
      : null,
    minutes,
    topGenre,
    nights,
  }
}

export function sortByDate(entries: Entry[], direction: 'asc' | 'desc' = 'asc') {
  const copy = [...entries]
  copy.sort((a, b) => {
    const value = (a.date + (a.time ?? '99:99')).localeCompare(b.date + (b.time ?? '99:99'))
    return direction === 'asc' ? value : -value
  })
  return copy
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}
