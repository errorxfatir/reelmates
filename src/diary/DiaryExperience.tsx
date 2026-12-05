import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../lib/app-context'
import { api } from '../lib/api'
import type { DiaryEntry, DiaryMemo, DiaryPage, DiaryPayload, DiarySettings, MemoColor, Movie } from '../lib/types'
import { Icon } from '../components/Icons'
import { DiaryScene } from './DiaryScene'
import type { TurnState } from './DiaryBook'
import { buildSpreads, shortDate, todayISO, yearMonth, type TurnDirection } from './model'
import { CalendarPage, EntryLeft, EntryRight, FreePageLeft, FreePageRight, IndexPage, LooseNotesPage, type MemoLayerProps } from './pages'
import { NewEntryFlow, SettingsSheet, WritingSheet } from './sheets'
import { diaryAudio } from './audio'

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'
type Sheet = { kind: 'new-entry' } | { kind: 'write-entry'; id: string } | { kind: 'write-page'; id: string } | { kind: 'settings' }

export const DEFAULT_DIARY_SETTINGS: DiarySettings = {
  coverTitle: 'My Movie Diary',
  inscription: 'Some stories stay with us.',
  leather: 'brown',
  ribbon: 'crimson',
  paper: 'cream',
  font: 'caveat',
  sound: true,
  volume: 0.55,
}

function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9.5v5h3.5L13 19V5L7.5 9.5H4Z" />
      {on ? (
        <>
          <path d="M16.5 8.5a5 5 0 0 1 0 7" />
          <path d="M19 5.5a9 9 0 0 1 0 13" />
        </>
      ) : (
        <>
          <path d="m17 9.5 4 5" />
          <path d="m21 9.5-4 5" />
        </>
      )}
    </svg>
  )
}

export function DiaryExperience() {
  const { me, navigate } = useApp()
  const [payload, setPayload] = useState<DiaryPayload | null>(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState<'closed' | 'opening' | 'open' | 'turning' | 'closing'>('closed')
  const [index, setIndex] = useState(0)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [hint, setHint] = useState('')
  const [celebrate, setCelebrate] = useState('')
  const [chrome, setChromeState] = useState(true)
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 860px)').matches)
  const [mobileSide, setMobileSide] = useState<'left' | 'right'>('right')
  const [calm, setCalm] = useState(() => {
    if (typeof window === 'undefined') return false
    try {
      if (window.localStorage.getItem('reelmates:diary:calm') === '1') return true
    } catch {
      /* private mode */
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const [month, setMonth] = useState(() => yearMonth(todayISO()))
  const [selected, setSelected] = useState(() => todayISO())

  const turnRef = useRef<TurnState>({ active: false, progress: 0, dir: 'next', dragging: false })
  const animRef = useRef<number | null>(null)
  const turnBusy = useRef(false)
  const chromeRef = useRef(true)
  const chromeTimer = useRef<number | null>(null)
  const payloadRef = useRef<DiaryPayload | null>(null)
  payloadRef.current = payload
  const settings = payload?.settings ?? DEFAULT_DIARY_SETTINGS
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const spreads = useMemo(
    () => (payload ? buildSpreads(payload.entries, payload.pages, payload.memos) : []),
    [payload],
  )
  const safeIndex = Math.min(index, Math.max(0, spreads.length - 1))
  const spread = spreads[safeIndex]

  /* ------------------------------------------------------------- saving --- */

  const timers = useRef(new Map<string, number>())
  const tasks = useRef(new Map<string, () => Promise<unknown>>())
  const savedTimer = useRef<number | null>(null)

  const settleStatus = useCallback(() => {
    if (timers.current.size || tasks.current.size) return
    setStatus('saved')
    if (savedTimer.current) window.clearTimeout(savedTimer.current)
    savedTimer.current = window.setTimeout(() => setStatus('idle'), 2200)
  }, [])

  const runTask = useCallback(
    async (task: () => Promise<unknown>) => {
      setStatus('saving')
      try {
        await task()
        settleStatus()
      } catch {
        setStatus('error')
      }
    },
    [settleStatus],
  )

  const queue = useCallback(
    (key: string, task: () => Promise<unknown>, delay = 650) => {
      setStatus('saving')
      const existing = timers.current.get(key)
      if (existing) window.clearTimeout(existing)
      tasks.current.set(key, task)
      const timer = window.setTimeout(() => {
        timers.current.delete(key)
        const job = tasks.current.get(key)
        if (!job) return
        tasks.current.delete(key)
        void runTask(job)
      }, delay)
      timers.current.set(key, timer)
    },
    [runTask],
  )

  const flush = useCallback(async () => {
    timers.current.forEach((timer) => window.clearTimeout(timer))
    timers.current.clear()
    const jobs = [...tasks.current.values()]
    tasks.current.clear()
    if (!jobs.length) return
    setStatus('saving')
    try {
      await Promise.all(jobs.map((job) => job()))
      setStatus('saved')
    } catch {
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      if (animRef.current) cancelAnimationFrame(animRef.current)
      void flush()
    }
  }, [flush])

  /* --------------------------------------------------------------- load --- */

  const load = useCallback(() => {
    setLoadError('')
    api
      .diary()
      .then((data) => {
        setPayload({ ...data, settings: { ...DEFAULT_DIARY_SETTINGS, ...(data.settings ?? {}) } })
        diaryAudio.configure({ enabled: data.settings?.sound ?? true, volume: data.settings?.volume ?? 0.55 })
      })
      .catch((error: unknown) => setLoadError(error instanceof Error ? error.message : 'Your journal could not be opened.'))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!payload) return
    diaryAudio.configure({ enabled: settings.sound, volume: settings.volume })
  }, [payload, settings.sound, settings.volume])

  useEffect(() => {
    try {
      window.localStorage.setItem('reelmates:diary:calm', calm ? '1' : '0')
    } catch {
      /* private mode */
    }
  }, [calm])

  // The book owns the viewport; the page behind it must not scroll.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  const showHint = useCallback((message: string) => {
    setHint(message)
    window.setTimeout(() => setHint((current) => (current === message ? '' : current)), 2600)
  }, [])

  /* ------------------------------------------------------------ layout --- */

  useEffect(() => {
    const query = window.matchMedia('(max-width: 860px)')
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (spreads.length === 0) return
    if (index > spreads.length - 1) setIndex(spreads.length - 1)
  }, [index, spreads.length])

  useEffect(() => {
    if (!mobile) return
    setMobileSide(spread?.kind === 'index' ? 'left' : 'right')
  }, [mobile, spread?.key, spread?.kind])

  const wakeChrome = useCallback(() => {
    if (!chromeRef.current) {
      chromeRef.current = true
      setChromeState(true)
    }
    if (chromeTimer.current) window.clearTimeout(chromeTimer.current)
    if (mode === 'open' && !sheet) {
      chromeTimer.current = window.setTimeout(() => {
        chromeRef.current = false
        setChromeState(false)
      }, 4200)
    }
  }, [mode, sheet])

  useEffect(() => {
    wakeChrome()
    window.addEventListener('pointermove', wakeChrome)
    window.addEventListener('pointerdown', wakeChrome)
    return () => {
      window.removeEventListener('pointermove', wakeChrome)
      window.removeEventListener('pointerdown', wakeChrome)
      if (chromeTimer.current) window.clearTimeout(chromeTimer.current)
    }
  }, [wakeChrome])

  /* -------------------------------------------------------------- turns --- */

  const beginTurn = useCallback(
    (dir: TurnDirection, nextIndex: number) => {
      if (turnBusy.current) return
      if (!spreads.length) return
      if (nextIndex < 0 || nextIndex > spreads.length - 1) {
        turnBusy.current = true
        turnRef.current = { active: true, progress: 0, dir, dragging: false }
        const start = performance.now()
        const duration = calm ? 120 : 320
        const nudge = (now: number) => {
          const t = Math.min(1, (now - start) / duration)
          turnRef.current.progress = Math.sin(t * Math.PI) * 0.09
          if (t < 1) {
            animRef.current = requestAnimationFrame(nudge)
          } else {
            turnRef.current = { active: false, progress: 0, dir, dragging: false }
            turnBusy.current = false
            showHint(nextIndex < 0 ? 'This is the first page.' : 'This is the last page — for now.')
          }
        }
        animRef.current = requestAnimationFrame(nudge)
        return
      }
      turnBusy.current = true
      setMode('turning')
      turnRef.current = { active: true, progress: 0.001, dir, dragging: false }
      diaryAudio.play('flip')
      const start = performance.now()
      const duration = calm ? 220 : 900
      let swapped = false
      const frame = (now: number) => {
        const raw = Math.min(1, (now - start) / duration)
        const eased = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2
        turnRef.current.progress = eased
        if (!swapped && eased >= 0.5) {
          swapped = true
          setIndex(nextIndex)
          if (mobile) setMobileSide(spreads[nextIndex]?.kind === 'index' ? 'left' : 'right')
        }
        if (raw < 1) {
          animRef.current = requestAnimationFrame(frame)
        } else {
          turnRef.current = { active: false, progress: 0, dir, dragging: false }
          turnBusy.current = false
          animRef.current = null
          setMode('open')
        }
      }
      animRef.current = requestAnimationFrame(frame)
    },
    [calm, mobile, showHint, spreads],
  )

  const go = useCallback(
    (dir: TurnDirection) => {
      if (mode !== 'open' || turnBusy.current) return
      const delta = dir === 'next' ? 1 : -1
      beginTurn(dir, safeIndex + delta)
    },
    [beginTurn, mode, safeIndex],
  )

  const jumpTo = useCallback(
    (target: number) => {
      if (mode === 'turning' || turnBusy.current || target === safeIndex) return
      beginTurn(target > safeIndex ? 'next' : 'prev', target)
    },
    [beginTurn, mode, safeIndex],
  )

  /* --------------------------------------------------------------- drag --- */

  const drag = useRef<{ startX: number; dir: TurnDirection; width: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const draggedRef = useRef(false)

  const onEdgeDown = (dir: TurnDirection) => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (mode !== 'open' || turnBusy.current) return
    event.preventDefault()
    draggedRef.current = false
    drag.current = { startX: event.clientX, dir, width: Math.max(240, window.innerWidth * 0.28) }
    turnRef.current = { active: true, progress: 0.001, dir, dragging: true }
    setMode('turning')
    setDragging(true)
    diaryAudio.unlock()
  }

  // A drag is tracked on the window, not on the 8px-wide page edge, so the
  // sheet keeps following the cursor even when the pointer runs past it.
  useEffect(() => {
    if (!dragging) return
    const move = (event: PointerEvent) => {
      const state = drag.current
      if (!state) return
      const delta = state.dir === 'next' ? state.startX - event.clientX : event.clientX - state.startX
      const progress = Math.max(0.001, Math.min(1, delta / state.width))
      if (progress > 0.02) draggedRef.current = true
      turnRef.current.progress = progress
    }
    const up = () => {
      const state = drag.current
      drag.current = null
      setDragging(false)
      if (!state) return
      const progress = turnRef.current.progress
      const target = safeIndex + (state.dir === 'next' ? 1 : -1)
      if (!draggedRef.current && progress < 0.05) {
        turnRef.current = { active: false, progress: 0, dir: state.dir, dragging: false }
        setMode('open')
        if (target >= 0 && target < spreads.length) beginTurn(state.dir, target)
        return
      }
      if (progress > 0.3 && target >= 0 && target < spreads.length) {
        turnBusy.current = true
        diaryAudio.play('flip')
        const start = performance.now()
        const from = progress
        const duration = Math.max(160, (1 - from) * (calm ? 220 : 720))
        let swapped = false
        const frame = (now: number) => {
          const raw = Math.min(1, (now - start) / duration)
          const value = from + (1 - from) * raw
          turnRef.current.progress = Math.min(1, value)
          if (!swapped && value >= 0.5) {
            swapped = true
            setIndex(target)
            diaryAudio.play('page')
          }
          if (raw < 1) {
            animRef.current = requestAnimationFrame(frame)
          } else {
            turnRef.current = { active: false, progress: 0, dir: state.dir, dragging: false }
            setMode('open')
            turnBusy.current = false
            animRef.current = null
          }
        }
        animRef.current = requestAnimationFrame(frame)
      } else {
        const start = performance.now()
        const from = Math.max(0.001, progress)
        const back = (now: number) => {
          const t = Math.min(1, (now - start) / 260)
          turnRef.current.progress = from * (1 - t)
          if (t < 1) {
            animRef.current = requestAnimationFrame(back)
          } else {
            turnRef.current = { active: false, progress: 0, dir: state.dir, dragging: false }
            setMode('open')
            animRef.current = null
          }
        }
        animRef.current = requestAnimationFrame(back)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [beginTurn, calm, dragging, safeIndex, spreads.length])

  /* ------------------------------------------------------------ keyboard --- */

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (event.key === 'Escape') {
        if (sheet) {
          setSheet(null)
          return
        }
        if (mode === 'open') {
          diaryAudio.play('close')
          setMode('closing')
        }
        return
      }
      if (sheet) return
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        go('next')
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        go('prev')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, mode, sheet])

  /* ---------------------------------------------------------------- exit --- */

  const leave = useCallback(() => {
    void flush()
    if (mode === 'closed' || mode === 'closing') {
      navigate('/')
      return
    }
    diaryAudio.play('close')
    setMode('closing')
  }, [flush, mode, navigate])

  const onClosed = useCallback(() => {
    void flush()
    navigate('/')
  }, [flush, navigate])

  // If the cover animation is interrupted (tab hidden, WebGL context loss),
  // never trap the reader inside the diary: finish the exit on a timer.
  useEffect(() => {
    if (mode !== 'closing') return
    const timer = window.setTimeout(() => {
      void flush()
      navigate('/')
    }, 1600)
    return () => window.clearTimeout(timer)
  }, [mode, flush, navigate])

  /* --------------------------------------------------------------- memos --- */

  const addMemo = useCallback(
    async (input: { entry_id?: string | null; page_id?: string | null }) => {
      const siblings = (payloadRef.current?.memos ?? []).filter((memo) =>
        input.entry_id ? memo.entry_id === input.entry_id : memo.page_id === input.page_id,
      )
      const count = siblings.length
      try {
        const { memo } = await api.createDiaryMemo({
          ...input,
          body: '',
          color: (['yellow', 'pink', 'green', 'cream'] as MemoColor[])[count % 4],
          x: 5 + (count % 3) * 25,
          y: 44 + (count % 3) * 12,
        })
        setPayload((current) => (current ? { ...current, memos: [...current.memos, memo] } : current))
        diaryAudio.play('tap')
      } catch {
        setStatus('error')
        showHint('That note slipped away. Try again.')
      }
    },
    [showHint],
  )

  const patchMemo = useCallback(
    (id: string, patch: Partial<Pick<DiaryMemo, 'body' | 'color' | 'x' | 'y' | 'pinned'>>, persist = true) => {
      setPayload((current) =>
        current ? { ...current, memos: current.memos.map((memo) => (memo.id === id ? { ...memo, ...patch } : memo)) } : current,
      )
      if (persist) queue(`memo:${id}`, () => api.updateDiaryMemo(id, patch), 600)
    },
    [queue],
  )

  const deleteMemo = useCallback(
    async (id: string) => {
      setPayload((current) => (current ? { ...current, memos: current.memos.filter((memo) => memo.id !== id) } : current))
      diaryAudio.play('tap')
      try {
        await api.deleteDiaryMemo(id)
      } catch {
        setStatus('error')
        showHint('Could not remove that note.')
      }
    },
    [showHint],
  )

  const memoHandlers: Omit<MemoLayerProps, 'memos'> = useMemo(
    () => ({
      onBody: (id, body) => patchMemo(id, { body }),
      onMove: (id, x, y) => patchMemo(id, { x, y }, false),
      onColor: (id, color) => patchMemo(id, { color }),
      onPin: (id, pinned) => patchMemo(id, { pinned }),
      onDelete: (id) => void deleteMemo(id),
      onPaint: (id) => {
        diaryAudio.play('slide')
        const memo = payloadRef.current?.memos.find((item) => item.id === id)
        if (memo) queue(`memo:${id}`, () => api.updateDiaryMemo(id, { x: memo.x, y: memo.y }), 120)
      },
    }),
    [deleteMemo, patchMemo, queue],
  )

  /* -------------------------------------------------------------- writes --- */

  const patchEntry = useCallback(
    (id: string, patch: Partial<DiaryEntry>) => {
      setPayload((current) =>
        current ? { ...current, entries: current.entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)) } : current,
      )
      const allowed: Partial<Pick<DiaryEntry, 'date' | 'rating' | 'mood' | 'thoughts' | 'quote' | 'memory' | 'tags' | 'poster_rot'>> = {}
      if (patch.date !== undefined) allowed.date = patch.date
      if (patch.rating !== undefined) allowed.rating = patch.rating
      if (patch.mood !== undefined) allowed.mood = patch.mood
      if (patch.thoughts !== undefined) allowed.thoughts = patch.thoughts
      if (patch.quote !== undefined) allowed.quote = patch.quote
      if (patch.memory !== undefined) allowed.memory = patch.memory
      if (patch.tags !== undefined) allowed.tags = patch.tags
      if (patch.poster_rot !== undefined) allowed.poster_rot = patch.poster_rot
      queue(`entry:${id}`, () => api.updateDiaryEntry(id, allowed))
    },
    [queue],
  )

  const patchPage = useCallback(
    (id: string, patch: Partial<DiaryPage>) => {
      setPayload((current) =>
        current ? { ...current, pages: current.pages.map((page) => (page.id === id ? { ...page, ...patch } : page)) } : current,
      )
      const allowed: Partial<Pick<DiaryPage, 'title' | 'date' | 'body' | 'tags' | 'image'>> = {}
      if (patch.title !== undefined) allowed.title = patch.title
      if (patch.date !== undefined) allowed.date = patch.date
      if (patch.body !== undefined) allowed.body = patch.body
      if (patch.tags !== undefined) allowed.tags = patch.tags
      if (patch.image !== undefined) allowed.image = patch.image
      queue(`page:${id}`, () => api.updateDiaryPage(id, allowed))
    },
    [queue],
  )

  const pendingSettings = useRef<Partial<DiarySettings>>({})
  const patchSettings = useCallback(
    (patch: Partial<DiarySettings>) => {
      // Several swatches can be tapped in a row. Keep one pending patch map so
      // an earlier choice is never dropped by a later save.
      pendingSettings.current = { ...pendingSettings.current, ...patch }
      const next = { ...settingsRef.current, ...pendingSettings.current }
      settingsRef.current = next
      setPayload((current) => (current ? { ...current, settings: next } : current))
      if (patch.sound !== undefined || patch.volume !== undefined) {
        diaryAudio.configure({ enabled: next.sound, volume: next.volume })
      }
      queue(
        'settings',
        () => {
          const body = pendingSettings.current
          pendingSettings.current = {}
          return api.updateDiarySettings(body)
        },
        450,
      )
    },
    [queue],
  )

  const createEntry = useCallback(
    async (input: {
      movie: Movie
      date: string
      rating: number | null
      mood: string
      thoughts: string
      quote: string
      memory: string
      tags: string[]
      poster_rot: number
    }) => {
      const { entry } = await api.createDiaryEntry({ ...input.movie, ...input })
      const current = payloadRef.current
      const entries = [entry, ...(current?.entries ?? [])]
      const pages = current?.pages ?? []
      const memos = current?.memos ?? []
      setPayload(current ? { ...current, entries } : current)
      setSheet(null)
      const nextSpreads = buildSpreads(entries, pages, memos)
      const target = Math.max(0, nextSpreads.findIndex((item) => item.key === `entry:${entry.id}`))
      const count = entries.length
      const stamp = count === 1 ? 'The first memory is pressed in.' : count === 10 ? 'Ten films live in these pages.' : count === 50 ? 'Fifty films. Half a life of watching.' : count === 100 ? 'A hundred memories. This diary has a spine now.' : ''
      diaryAudio.play('stamp')
      if (stamp) {
        setCelebrate(stamp)
        window.setTimeout(() => setCelebrate(''), 4200)
      }
      setMode('open')
      turnRef.current = { active: false, progress: 0, dir: 'next', dragging: false }
      setIndex(target)
      setMonth(yearMonth(entry.date))
      setSelected(entry.date)
      showHint(`${entry.title} is pressed into the diary.`)
      turnBusy.current = false
      // Let the new page settle into the book instead of appearing abruptly.
      const start = performance.now()
      const duration = calm ? 140 : 620
      turnRef.current = { active: true, progress: 0.18, dir: 'next', dragging: false }
      const settle = (now: number) => {
        const t = Math.min(1, (now - start) / duration)
        turnRef.current.progress = 0.18 + 0.82 * t
        if (t < 1) {
          animRef.current = requestAnimationFrame(settle)
        } else {
          turnRef.current = { active: false, progress: 0, dir: 'next', dragging: false }
        }
      }
      diaryAudio.play('page')
      animRef.current = requestAnimationFrame(settle)
    },
    [calm, showHint],
  )

  const createPage = useCallback(async () => {
    try {
      const { page } = await api.createDiaryPage({ date: selected || todayISO(), title: 'A new page', body: '', tags: [] })
      const current = payloadRef.current
      const entries = current?.entries ?? []
      const pages = [page, ...(current?.pages ?? [])]
      const memos = current?.memos ?? []
      setPayload(current ? { ...current, pages } : current)
      const nextSpreads = buildSpreads(entries, pages, memos)
      const target = Math.max(0, nextSpreads.findIndex((item) => item.key === `page:${page.id}`))
      setIndex(target)
      setMode('open')
      setSheet({ kind: 'write-page', id: page.id })
      diaryAudio.play('page')
    } catch {
      showHint('The page would not open. Try again.')
    }
  }, [selected, showHint])

  const removeEntry = useCallback(
    async (id: string) => {
      try {
        await api.deleteDiaryEntry(id)
        setPayload((current) =>
          current
            ? {
                ...current,
                entries: current.entries.filter((entry) => entry.id !== id),
                memos: current.memos.filter((memo) => memo.entry_id !== id),
              }
            : current,
        )
        setSheet(null)
        setIndex((value) => Math.max(0, value - 1))
        diaryAudio.play('close')
        showHint('The memory was lifted out of the diary.')
      } catch {
        setStatus('error')
      }
    },
    [showHint],
  )

  const removePage = useCallback(
    async (id: string) => {
      try {
        await api.deleteDiaryPage(id)
        setPayload((current) =>
          current
            ? {
                ...current,
                pages: current.pages.filter((page) => page.id !== id),
                memos: current.memos.filter((memo) => memo.page_id !== id),
              }
            : current,
        )
        setSheet(null)
        setIndex((value) => Math.max(0, value - 1))
        diaryAudio.play('close')
        showHint('The page was torn out.')
      } catch {
        setStatus('error')
      }
    },
    [showHint],
  )

  /* -------------------------------------------------------------- actions --- */

  const openBook = useCallback(() => {
    diaryAudio.unlock()
    diaryAudio.play('leather')
    setMode('opening')
  }, [])

  const openEntry = useCallback(
    (entry: DiaryEntry) => {
      const target = spreads.findIndex((item) => item.key === `entry:${entry.id}`)
      if (target >= 0) {
        setSelected(entry.date)
        setMonth(yearMonth(entry.date))
        jumpTo(target)
      }
    },
    [jumpTo, spreads],
  )

  const randomMemory = useCallback(() => {
    const entries = payloadRef.current?.entries ?? []
    if (!entries.length) {
      showHint('Write your first memory and there will be something to find.')
      return
    }
    const entry = entries[Math.floor(Math.random() * entries.length)]
    const target = spreads.findIndex((item) => item.key === `entry:${entry.id}`)
    if (target < 0) return
    setSelected(entry.date)
    setMonth(yearMonth(entry.date))
    if (target === safeIndex) {
      showHint(`You are already on ${entry.title}.`)
      return
    }
    diaryAudio.play('page')
    beginTurn(target > safeIndex ? 'next' : 'prev', target)
    showHint(`${entry.title} — ${shortDate(entry.date)}`)
  }, [beginTurn, safeIndex, showHint, spreads])

  const openNotes = useCallback(() => {
    const target = spreads.findIndex((item) => item.kind === 'notes')
    if (target >= 0) jumpTo(target)
  }, [jumpTo, spreads])

  const addLooseNote = useCallback(async () => {
    await addMemo({})
    const target = spreads.findIndex((item) => item.kind === 'notes')
    if (target >= 0) jumpTo(target)
  }, [addMemo, jumpTo, spreads])

  /* ---------------------------------------------------------------- swipe --- */

  const touch = useRef<{ x: number; y: number; target: EventTarget | null } | null>(null)
  const onTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length !== 1) return
    const target = event.target as HTMLElement
    if (target.closest('[data-no-swipe]')) return
    touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY, target: event.target }
  }
  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touch.current
    touch.current = null
    if (!start || sheet || mode !== 'open' || turnBusy.current) return
    const end = event.changedTouches[0]
    const dx = end.clientX - start.x
    const dy = end.clientY - start.y
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) return
    go(dx < 0 ? 'next' : 'prev')
  }

  /* ---------------------------------------------------------------- render --- */

  const writingEntry = sheet?.kind === 'write-entry' ? payload?.entries.find((entry) => entry.id === sheet.id) ?? null : null
  const writingPage = sheet?.kind === 'write-page' ? payload?.pages.find((page) => page.id === sheet.id) ?? null : null
  const bookOpen = mode !== 'closed' && mode !== 'closing'
  const twoPage = Boolean(spread)
  const pageLabel = spread
    ? spread.kind === 'index'
      ? 'The index'
      : spread.kind === 'entry'
        ? spread.entry?.title ?? 'A memory'
        : spread.kind === 'page'
          ? spread.page?.title ?? 'A page'
          : 'Loose notes'
    : ''

  return (
    <div
      className={`diary-immersive mode-${mode} ${mobile ? 'is-mobile' : ''} ${calm ? 'is-calm' : ''} ${chrome ? 'chrome-on' : 'chrome-off'} ${mobileSide === 'left' ? 'show-left' : 'show-right'}`}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      style={
        {
          '--diary-font': settings.font === 'kalam' ? '"Kalam", cursive' : '"Caveat", cursive',
          '--paper-base': settings.paper === 'aged' ? '#e9d9b9' : settings.paper === 'ivory' ? '#f6efdd' : '#f2e6cb',
        } as React.CSSProperties
      }
    >
      <DiaryScene
        settings={settings}
        open={bookOpen}
        mobile={mobile}
        calm={calm}
        turnRef={turnRef}
        onOpen={openBook}
        onOpened={() => setMode('open')}
        onClosed={onClosed}
      />

      <div className="diary-vignette" aria-hidden="true" />
      <div className="diary-grain" aria-hidden="true" />

      <header className="diary-chrome">
        <button type="button" className="diary-exit" onClick={leave} aria-label="Leave the diary">
          <Icon name="left" size={15} />
          <span>REELMATES</span>
        </button>
        <div className="diary-chrome-title">
          <span>{settings.coverTitle}</span>
          {payload && <small>{payload.entries.length} films · {payload.pages.length} pages</small>}
        </div>
        <div className="diary-chrome-tools">
          <span className={`diary-save is-${status}`} aria-live="polite">
            {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : status === 'error' ? 'Could not save' : ''}
          </span>
          <button
            type="button"
            className="diary-tool"
            aria-label={settings.sound ? 'Mute sound' : 'Unmute sound'}
            title={settings.sound ? 'Sound on' : 'Sound off'}
            onClick={() => patchSettings({ sound: !settings.sound })}
          >
            <SpeakerIcon on={settings.sound} />
          </button>
          <button
            type="button"
            className="diary-tool"
            aria-label="Journal settings"
            title="Journal settings"
            onClick={() => setSheet({ kind: 'settings' })}
          >
            <Icon name="sliders" size={16} />
          </button>
        </div>
      </header>

      {loadError && (
        <div className="diary-error">
          <p className="paper-kicker">The journal is stuck shut</p>
          <h2 className="hand-title">We could not open your diary.</h2>
          <p className="ink-note">{loadError}</p>
          <div className="diary-error-actions">
            <button type="button" className="ink-button is-primary" onClick={load}>
              Try again
            </button>
            <button type="button" className="ink-button" onClick={() => navigate('/')}>
              Back to REELMATES
            </button>
          </div>
        </div>
      )}

      {!payload && !loadError && (
        <div className="diary-loading" role="status">
          <span className="diary-loading-ring" aria-hidden="true" />
          <p>Opening your journal…</p>
        </div>
      )}

      {mode === 'closed' && payload && (
        <div className="diary-invite-wrap">
          <button type="button" className="diary-invite" onClick={openBook}>
            <span className="diary-invite-script">Open your diary</span>
            <span className="diary-invite-line" aria-hidden="true" />
            <small>press the cover · or click here</small>
          </button>
          <p className="diary-invite-name">{me.name}&rsquo;s journal</p>
        </div>
      )}

      {payload && spread && mode !== 'closed' && (
        <>
          <div className={`diary-overlay ${mode === 'turning' ? 'is-turning' : ''}`} aria-hidden={mode !== 'open'}>
            <div className={`diary-spread kind-${spread.kind}`}>
              <section className="diary-page diary-page-left" aria-label="Left page">
                <div className="page-sheet">
                  {spread.kind === 'index' && (
                    <CalendarPage
                      entries={payload.entries}
                      month={month}
                      selected={selected}
                      onMonth={setMonth}
                      onSelect={setSelected}
                      onOpenEntry={openEntry}
                    />
                  )}
                  {spread.kind === 'entry' && spread.entry && <EntryLeft entry={spread.entry} />}
                  {spread.kind === 'page' && spread.page && <FreePageLeft page={spread.page} />}
                  {spread.kind === 'notes' && (
                    <div className="paper-body notes-intro">
                      <p className="paper-kicker">Loose papers</p>
                      <h2 className="hand-title">Things I didn&rsquo;t want to forget</h2>
                      <p className="hand-copy">
                        Notes that don&rsquo;t belong to a film night. A name, a recommendation, a line someone said in the dark.
                      </p>
                      <button type="button" className="ink-button" onClick={() => void addLooseNote()} data-no-swipe>
                        <Icon name="plus" size={13} /> Tuck in a new note
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="page-turn-hit is-prev"
                  aria-label="Turn back a page"
                  onPointerDown={onEdgeDown('prev')}
                  data-no-swipe
                >
                  <span aria-hidden="true">‹</span>
                </button>
              </section>

              <section className="diary-page diary-page-right" aria-label="Right page">
                <div className="page-sheet">
                  {spread.kind === 'index' && (
                    <IndexPage
                      entries={payload.entries}
                      pages={payload.pages}
                      memos={payload.memos}
                      selected={selected}
                      onJumpEntry={openEntry}
                      onNewEntry={() => setSheet({ kind: 'new-entry' })}
                      onNewPage={() => void createPage()}
                      onRandom={randomMemory}
                      onLooseNotes={openNotes}
                    />
                  )}
                  {spread.kind === 'entry' && spread.entry && (
                    <EntryRight
                      entry={spread.entry}
                      memos={spread.memos}
                      onEdit={() => setSheet({ kind: 'write-entry', id: spread.entry?.id ?? '' })}
                      onAddMemo={() => void addMemo({ entry_id: spread.entry?.id })}
                      memo={memoHandlers}
                    />
                  )}
                  {spread.kind === 'page' && spread.page && (
                    <FreePageRight
                      page={spread.page}
                      memos={spread.memos}
                      onEdit={() => setSheet({ kind: 'write-page', id: spread.page?.id ?? '' })}
                      onAddMemo={() => void addMemo({ page_id: spread.page?.id })}
                      memo={memoHandlers}
                    />
                  )}
                  {spread.kind === 'notes' && (
                    <LooseNotesPage memos={spread.memos} onAdd={() => void addLooseNote()} memo={memoHandlers} />
                  )}
                </div>
                <button
                  type="button"
                  className="page-turn-hit is-next"
                  aria-label="Turn forward a page"
                  onPointerDown={onEdgeDown('next')}
                  data-no-swipe
                >
                  <span aria-hidden="true">›</span>
                </button>
              </section>
            </div>
          </div>

          <nav className={`diary-pager ${mode === 'turning' ? 'is-busy' : ''}`} aria-label="Diary pages">
            <button type="button" onClick={() => go('prev')} aria-label="Previous page" className="diary-pager-arrow">
              <Icon name="left" size={14} />
            </button>
            <div className="diary-pager-center">
              <span className="diary-pager-label">{pageLabel}</span>
              <span className="diary-pager-count">
                {safeIndex + 1} / {spreads.length}
              </span>
            </div>
            {mobile && twoPage && (
              <button
                type="button"
                className="diary-pager-toggle"
                onClick={() => setMobileSide(mobileSide === 'left' ? 'right' : 'left')}
                aria-label={mobileSide === 'left' ? 'Show right page' : 'Show left page'}
              >
                {mobileSide === 'left' ? 'Back page' : 'Front page'}
              </button>
            )}
            <button type="button" onClick={() => go('next')} aria-label="Next page" className="diary-pager-arrow">
              <Icon name="right" size={14} />
            </button>
          </nav>
        </>
      )}

      {mode === 'open' && !sheet && payload && (
        <p className="diary-gesture-hint">drag a page edge · ← → to turn · esc to leave</p>
      )}

      {hint && <div className="diary-hint" role="status">{hint}</div>}
      {celebrate && (
        <div className="diary-celebrate" role="status">
          <span className="celebration-stamp">{celebrate}</span>
        </div>
      )}

      {sheet?.kind === 'new-entry' && (
        <NewEntryFlow onClose={() => setSheet(null)} onCreate={createEntry} />
      )}

      {sheet?.kind === 'settings' && (
        <SettingsSheet
          settings={settings}
          status={status}
          calm={calm}
          onCalm={setCalm}
          onPatch={patchSettings}
          onClose={() => setSheet(null)}
        />
      )}

      {(writingEntry || writingPage) && (
        <WritingSheet
          entry={writingEntry}
          page={writingEntry ? null : writingPage}
          status={status}
          onPatchEntry={(patch) => writingEntry && patchEntry(writingEntry.id, patch)}
          onPatchPage={(patch) => writingPage && patchPage(writingPage.id, patch)}
          onAddMemo={() =>
            void addMemo(writingEntry ? { entry_id: writingEntry.id } : { page_id: writingPage?.id ?? null })
          }
          onClose={() => {
            void flush()
            setSheet(null)
          }}
          onDelete={() => (writingEntry ? void removeEntry(writingEntry.id) : void removePage(writingPage?.id ?? ''))}
        />
      )}
    </div>
  )
}

