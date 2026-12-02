import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import type { NotificationItem, NotificationsPayload } from '../lib/types'
import {
  currentPushSubscription,
  iosNeedsHomeScreen,
  notificationPermission,
  pushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from '../lib/push'
import { Icon, type IconName } from './Icons'

type PushState = 'checking' | 'unsupported' | 'blocked' | 'install' | 'off' | 'on'

const KIND_ICON: Record<string, IconName> = {
  entry: 'calendar',
  reminder: 'clock',
  reaction: 'star',
  watchlist: 'bookmark',
  member: 'users',
  club: 'users',
  cinema: 'film',
  comment: 'message',
  invite: 'sparkles',
}

function timeAgo(iso: string) {
  const seconds = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return 'now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function NotificationBell({ compact = false }: { compact?: boolean }) {
  const { activeClubId, clubs, selectClub, navigate, toast } = useApp()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<NotificationsPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [pushState, setPushState] = useState<PushState>('checking')
  const [pushBusy, setPushBusy] = useState(false)
  const [pushTesting, setPushTesting] = useState(false)
  const [prefsBusy, setPrefsBusy] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const baseTitleRef = useRef(document.title)

  const load = useCallback(async (quiet = false, offset = 0) => {
    if (!quiet) setLoading(true)
    try {
      const next = await api.notifications(offset)
      setData((current) => {
        if (offset > 0) {
          return { ...next, items: [...(current?.items ?? []), ...next.items] }
        }
        if (quiet && current) {
          const freshIds = new Set(next.items.map((item) => item.id))
          return { ...next, items: [...next.items, ...current.items.filter((item) => !freshIds.has(item.id))] }
        }
        return next
      })
    } catch (problem) {
      if (!quiet && problem instanceof ApiError) toast(problem.message, 'error')
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [toast])

  const refreshPushState = useCallback(async () => {
    if (iosNeedsHomeScreen()) {
      setPushState('install')
      return
    }
    if (!pushSupported()) {
      setPushState('unsupported')
      return
    }
    if (notificationPermission() === 'denied') {
      setPushState('blocked')
      return
    }
    try {
      setPushState((await currentPushSubscription()) ? 'on' : 'off')
    } catch {
      setPushState('off')
    }
  }, [])

  useEffect(() => {
    void load()
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true)
    }, 30000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [load])

  useEffect(() => {
    const unread = data?.unread ?? 0
    document.title = unread > 0 ? `(${unread > 99 ? '99+' : unread}) ${baseTitleRef.current}` : baseTitleRef.current
    const nav = navigator as Navigator & {
      setAppBadge?: (count: number) => Promise<void>
      clearAppBadge?: () => Promise<void>
    }
    try {
      if (unread > 0 && nav.setAppBadge) void nav.setAppBadge(unread).catch(() => undefined)
      if (unread === 0 && nav.clearAppBadge) void nav.clearAppBadge().catch(() => undefined)
    } catch {
      /* app badges are optional */
    }
  }, [data?.unread])

  useEffect(() => {
    return () => {
      document.title = baseTitleRef.current
      const nav = navigator as Navigator & { clearAppBadge?: () => Promise<void> }
      try {
        if (nav.clearAppBadge) void nav.clearAppBadge().catch(() => undefined)
      } catch {
        /* app badges are optional */
      }
    }
  }, [])

  useEffect(() => {
    if (!open) return
    void load(true)
    void refreshPushState()
    const onDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, load, refreshPushState])

  async function markAllRead() {
    if (!data || data.unread === 0) return
    setData({ ...data, items: data.items.map((item) => ({ ...item, read: true })), unread: 0 })
    try {
      await api.markNotificationsRead({ all: true })
    } catch {
      void load(true)
    }
  }

  async function openNotification(item: NotificationItem) {
    if (!item.read) {
      setData((current) =>
        current
          ? {
              ...current,
              unread: Math.max(0, current.unread - 1),
              items: current.items.map((entry) => (entry.id === item.id ? { ...entry, read: true } : entry)),
            }
          : current,
      )
      void api.markNotificationsRead({ ids: [item.id] }).catch(() => undefined)
    }
    setOpen(false)
    if (item.club_id && item.club_id !== activeClubId && clubs.some((club) => club.id === item.club_id)) {
      selectClub(item.club_id)
    }
    navigate(item.link)
  }

  async function loadMore() {
    if (!data?.has_more || loadingMore) return
    setLoadingMore(true)
    try {
      await load(true, data.items.length)
    } finally {
      setLoadingMore(false)
    }
  }

  async function toggleClubMute(clubId: string) {
    if (!data || prefsBusy) return
    const muted = new Set(data.muted_club_ids)
    const nextMuted = !muted.has(clubId)
    setPrefsBusy(true)
    try {
      const result = await api.setNotificationPreferences({ club_id: clubId, muted: nextMuted })
      setData((current) => (current ? { ...current, muted_club_ids: result.muted_club_ids } : current))
      toast(nextMuted ? 'Browser alerts muted for this club.' : 'Browser alerts restored for this club.', 'info')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not change alert preferences.', 'error')
    } finally {
      setPrefsBusy(false)
    }
  }

  async function toggleCinemaAlerts() {
    if (!data || prefsBusy) return
    setPrefsBusy(true)
    try {
      const result = await api.setNotificationPreferences({ cinema_chat_alerts: !data.cinema_chat_alerts })
      setData((current) => (current ? { ...current, cinema_chat_alerts: result.cinema_chat_alerts } : current))
      toast(result.cinema_chat_alerts ? 'Cinema chat alerts are on.' : 'Cinema chat alerts are off.', 'info')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not change alert preferences.', 'error')
    } finally {
      setPrefsBusy(false)
    }
  }

  async function testPush() {
    if (pushTesting || pushState !== 'on') return
    setPushTesting(true)
    try {
      const result = await api.testPush()
      if (result.sent === 0) {
        toast(
          result.failed > 0
            ? `The browser rejected the test alert (${result.failed} failed). Try turning alerts off and on again.`
            : 'No subscribed device was found. Turn browser alerts off and on again.',
          'error',
        )
      } else {
        toast(`Test alert sent to ${result.sent} device${result.sent === 1 ? '' : 's'}.`, 'success')
      }
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not send the test alert.', 'error')
    } finally {
      setPushTesting(false)
    }
  }

  async function togglePush() {
    if (!data || pushBusy) return
    if (pushState === 'on') {
      setPushBusy(true)
      try {
        const endpoint = await unsubscribeFromPush()
        if (endpoint) await api.unsubscribePush(endpoint)
        setPushState('off')
        toast('Browser alerts are off on this device.', 'info')
      } catch {
        toast('Could not turn off browser alerts.', 'error')
      } finally {
        setPushBusy(false)
      }
      return
    }
    if (!data.push_public_key || !data.push_enabled) {
      toast('Browser alerts are still being configured. In-app notifications are already live.', 'info')
      return
    }
    setPushBusy(true)
    try {
      const subscription = await subscribeToPush(data.push_public_key)
      await api.subscribePush(subscription)
      setPushState('on')
      toast('Browser alerts are on for this device.', 'success')
    } catch (problem) {
      if (notificationPermission() === 'denied') setPushState('blocked')
      toast(problem instanceof Error ? problem.message : 'Could not turn on browser alerts.', 'error')
    } finally {
      setPushBusy(false)
    }
  }

  const unread = data?.unread ?? 0
  return (
    <div className={`notification-wrap ${compact ? 'is-compact' : ''}`} ref={wrapRef}>
      <button
        type="button"
        className={`notification-trigger ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <span className="notification-trigger-icon">
          <Icon name="bell" size={compact ? 18 : 18} />
          {unread > 0 && <span className="notification-badge">{unread > 9 ? '9+' : unread}</span>}
        </span>
        {!compact && <span>Notifications</span>}
      </button>

      {open && (
        <section className="notification-panel" aria-label="Notifications">
          <header className="notification-head">
            <div>
              <p className="eyebrow">Your club, live</p>
              <h2>Notifications</h2>
            </div>
            <button
              type="button"
              className="notification-mark-all"
              onClick={() => void markAllRead()}
              disabled={!data || data.unread === 0}
            >
              Mark all read
            </button>
          </header>

          <div className={`notification-push ${pushState === 'on' ? 'is-on' : ''}`}>
            <span className="notification-push-icon">
              <Icon name={pushState === 'blocked' ? 'lock' : 'bolt'} size={15} />
            </span>
            <div className="notification-push-copy">
              <strong>
                {pushState === 'install'
                  ? 'Add REELMATES to your Home Screen'
                  : pushState === 'on'
                    ? 'Browser alerts are on'
                    : 'Get alerts when you are away'}
              </strong>
              <small>
                {pushState === 'unsupported'
                  ? 'This browser cannot receive push notifications.'
                  : pushState === 'blocked'
                    ? 'Allow notifications for this site in your browser settings.'
                    : pushState === 'install'
                      ? 'Tap Share, then Add to Home Screen. Open REELMATES from that icon to enable alerts.'
                      : pushState === 'on'
                        ? 'New club activity will reach this device.'
                        : 'Movie nights, invitations, comments and cinema chat.'}
              </small>
            </div>
            {pushState !== 'unsupported' && pushState !== 'blocked' && pushState !== 'install' && (
              <span className="notification-push-actions">
                {pushState === 'on' && (
                  <button
                    type="button"
                    className="notification-push-test"
                    onClick={() => void testPush()}
                    disabled={pushTesting || pushBusy}
                  >
                    {pushTesting ? '…' : 'Test'}
                  </button>
                )}
                <button
                  type="button"
                  className={`notification-push-toggle ${pushState === 'on' ? 'is-on' : ''}`}
                  onClick={() => void togglePush()}
                  disabled={pushBusy || pushTesting || pushState === 'checking'}
                >
                  {pushBusy ? '…' : pushState === 'on' ? 'Turn off' : 'Enable'}
                </button>
              </span>
            )}
          </div>

          {data && (
            <details className="notification-preferences">
              <summary>Alert preferences</summary>
              <div className="notification-pref-row">
                <span>
                  <strong>Cinema chat</strong>
                  <small>Messages while a screening is open</small>
                </span>
                <button
                  type="button"
                  className={`notification-pref-toggle ${data.cinema_chat_alerts ? 'is-on' : ''}`}
                  onClick={() => void toggleCinemaAlerts()}
                  disabled={prefsBusy}
                >
                  {data.cinema_chat_alerts ? 'On' : 'Off'}
                </button>
              </div>
              {clubs.map((club) => {
                const muted = data.muted_club_ids.includes(club.id)
                return (
                  <div key={club.id} className="notification-pref-row">
                    <span>
                      <strong>{club.emoji} {club.name}</strong>
                      <small>{muted ? 'Browser alerts muted' : 'Browser alerts on'}</small>
                    </span>
                    <button
                      type="button"
                      className={`notification-pref-toggle ${muted ? '' : 'is-on'}`}
                      onClick={() => void toggleClubMute(club.id)}
                      disabled={prefsBusy}
                    >
                      {muted ? 'Unmute' : 'Mute'}
                    </button>
                  </div>
                )
              })}
              <p className="notification-pref-note">Muted clubs still show activity in this panel.</p>
            </details>
          )}

          <div className="notification-list">
            {loading && !data ? (
              <p className="notification-empty">Checking for activity…</p>
            ) : !data || data.items.length === 0 ? (
              <div className="notification-empty">
                <span>🍿</span>
                <p>Nothing yet. New movie nights, invitations and comments will land here.</p>
              </div>
            ) : (
              data.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`notification-item ${item.read ? '' : 'is-unread'}`}
                  onClick={() => void openNotification(item)}
                >
                  <span className={`notification-kind kind-${item.kind}`}>
                    <Icon name={KIND_ICON[item.kind] ?? 'bell'} size={15} />
                  </span>
                  <span className="notification-copy">
                    <span className="notification-title">{item.title}</span>
                    {item.body && <span className="notification-body">{item.body}</span>}
                    <span className="notification-time">{timeAgo(item.created_at)}</span>
                  </span>
                  {!item.read && <i className="notification-dot" aria-label="Unread" />}
                </button>
              ))
            )}
            {data?.has_more && (
              <button
                type="button"
                className="notification-load-more"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading…' : 'Load older notifications'}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
