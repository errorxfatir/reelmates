import { useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import { PageHeader } from '../components/Shell'
import { Avatar, AvatarStack, Modal } from '../components/ui'
import { Icon } from '../components/Icons'

const EMOJIS = ['🎬', '🍿', '🌙', '✨', '🕯️', '🎭', '🎟️', '🦇', '🌹', '🔮', '🪩', '🌵']
const TIMEZONE_OPTIONS = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Africa/Cairo',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
]

function timezoneGroups(current: string) {
  const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone')
  const zones = Array.from(new Set([...(supported?.length ? supported : TIMEZONE_OPTIONS), current, 'UTC'].filter(Boolean))).sort()
  const groups = new Map<string, string[]>()
  for (const zone of zones) {
    const area = zone === 'UTC' ? 'UTC' : zone.includes('/') ? zone.split('/')[0] : 'Other'
    const list = groups.get(area) ?? []
    list.push(zone)
    groups.set(area, list)
  }
  return [...groups.entries()].sort(([a], [b]) => (a === 'UTC' ? -1 : b === 'UTC' ? 1 : a.localeCompare(b)))
}

interface SchedulerStatus {
  last_run_at: string | null
  scheduler_age_seconds: number | null
  scheduler_stale: boolean
  cron_requires_secret: boolean
}

function schedulerLabel(status: SchedulerStatus | null) {
  if (!status) return 'Reminder scheduler status unavailable.'
  if (status.scheduler_age_seconds === null) return 'The reminder scheduler has not checked in yet.'
  const minutes = Math.max(0, Math.round(status.scheduler_age_seconds / 60))
  if (status.scheduler_stale) return `The reminder scheduler last checked in ${minutes} min ago. Check the external cron job.`
  return `Reminder scheduler healthy · checked ${minutes} min ago.`
}

export function ClubsView() {
  const { clubs, club, clubInfo, me, members, online, refreshBoot, refresh, navigate, selectClub, toast, loading } = useApp()
  const [showCreate, setShowCreate] = useState(false)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('🎬')
  const [description, setDescription] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [inviteUsername, setInviteUsername] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [settingsName, setSettingsName] = useState(clubInfo?.name ?? '')
  const [settingsEmoji, setSettingsEmoji] = useState(clubInfo?.emoji ?? '🎬')
  const [settingsDescription, setSettingsDescription] = useState(clubInfo?.description ?? '')
  const [settingsTimezone, setSettingsTimezone] = useState(clubInfo?.timezone ?? 'UTC')
  const [scheduler, setScheduler] = useState<SchedulerStatus | null>(null)
  const timezoneOptions = useMemo(() => timezoneGroups(settingsTimezone), [settingsTimezone])

  useEffect(() => {
    setSettingsName(clubInfo?.name ?? '')
    setSettingsEmoji(clubInfo?.emoji ?? '🎬')
    setSettingsDescription(clubInfo?.description ?? '')
    setSettingsTimezone(clubInfo?.timezone ?? 'UTC')
  }, [clubInfo?.id, clubInfo?.name, clubInfo?.emoji, clubInfo?.description, clubInfo?.timezone])

  useEffect(() => {
    if (clubInfo?.role !== 'admin') {
      setScheduler(null)
      return
    }
    let cancelled = false
    const load = () => {
      void api
        .status()
        .then((status) => {
          if (!cancelled) setScheduler(status)
        })
        .catch(() => undefined)
    }
    load()
    const interval = window.setInterval(load, 60_000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [clubInfo?.id, clubInfo?.role])

  const inviteLink = useMemo(
    () => (clubInfo ? `${window.location.origin}/join/${clubInfo.invite_code}` : ''),
    [clubInfo],
  )
  const isAdmin = clubInfo?.role === 'admin'

  async function createClub(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      toast('Give the club a name first.', 'error')
      return
    }
    setBusy('create')
    try {
      const result = await api.createClub({ name: name.trim(), emoji, description: description.trim() })
      await refreshBoot()
      toast(`${result.club.name} is ready.`, 'success')
      setShowCreate(false)
      setName('')
      setDescription('')
      navigate('/')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not create the club.', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function joinClub(event: React.FormEvent) {
    event.preventDefault()
    if (!joinCode.trim()) return
    setBusy('join')
    try {
      const result = await api.joinClub(joinCode.trim().toUpperCase())
      await refreshBoot()
      toast(`You joined ${result.club.name}.`, 'success')
      setJoinCode('')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'That invitation code did not work.', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function copyInvite() {
    if (!inviteLink) return
    try {
      await navigator.clipboard.writeText(inviteLink)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
      toast('Invitation link copied.', 'success')
    } catch {
      toast('Copy failed — select the link manually.', 'error')
    }
  }

  async function inviteByUsername(event: React.FormEvent) {
    event.preventDefault()
    if (!clubInfo || !inviteUsername.trim()) return
    setBusy('invite')
    try {
      await api.inviteByUsername(clubInfo.id, inviteUsername.trim())
      toast(`Invitation sent to @${inviteUsername.trim().replace(/^@/, '')}.`, 'success')
      setInviteUsername('')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not send that invitation.', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function rotate() {
    if (!clubInfo) return
    setBusy('rotate')
    try {
      await api.rotateInvite(clubInfo.id)
      await refresh()
      await refreshBoot()
      toast('A fresh invitation code is ready.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not create a new code.', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function changeRole(userId: string, role: 'admin' | 'member') {
    if (!clubInfo) return
    setBusy(userId)
    try {
      await api.setRole(clubInfo.id, userId, role)
      await refresh()
      toast(role === 'admin' ? 'Promoted to admin.' : 'Now a member.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not change that role.', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function removeMember(userId: string, displayName: string) {
    if (!clubInfo) return
    setBusy(userId)
    try {
      await api.removeMember(clubInfo.id, userId)
      await refresh()
      await refreshBoot()
      toast(`${displayName} is no longer in the club.`, 'info')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not remove that member.', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function leave() {
    if (!clubInfo) return
    setBusy('leave')
    try {
      await api.removeMember(clubInfo.id, 'me')
      await refreshBoot()
      toast('You left the club.', 'info')
      setConfirmLeave(false)
      navigate('/')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not leave the club.', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault()
    if (!clubInfo) return
    setBusy('settings')
    try {
      await api.updateClub(clubInfo.id, {
        name: settingsName,
        emoji: settingsEmoji,
        description: settingsDescription,
        timezone: settingsTimezone.trim(),
      })
      await refresh()
      await refreshBoot()
      toast('Club details saved.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not save the club.', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="view">
      <PageHeader
        eyebrow="Your people"
        title="My movie clubs"
        subtitle="Private rooms for the films you plan together. Each one has its own calendar, watchlist and history."
        actions={
          <button type="button" className="btn btn-primary btn-small" onClick={() => setShowCreate(true)}>
            <Icon name="plus" size={15} /> New club
          </button>
        }
      />

      <div className="club-grid">
        {clubs.map((item) => (
          <article key={item.id} className={`club-card ${item.id === club?.id ? 'is-active' : ''}`}>
            <div className="club-card-head">
              <span className="club-card-emoji">{item.emoji}</span>
              <div>
                <h2>{item.name}</h2>
                <p className="muted small">{item.role === 'admin' ? 'You are an admin' : 'You are a member'}</p>
              </div>
            </div>
            {item.description && <p className="club-card-description">{item.description}</p>}
            <div className="club-card-members">
              <AvatarStack users={item.members} size={24} max={4} onlineIds={online} />
              <span className="muted small">{item.member_count} member{item.member_count === 1 ? '' : 's'} · {item.entry_count} films</span>
            </div>
            <button
              type="button"
              className={`btn btn-small ${item.id === club?.id ? 'btn-ghost' : 'btn-quiet'}`}
              onClick={() => {
                selectClub(item.id)
                navigate('/')
              }}
            >
              {item.id === club?.id ? 'Open club' : 'Switch to club'} <Icon name="arrow" size={14} />
            </button>
          </article>
        ))}

        <button type="button" className="club-card club-card-create" onClick={() => setShowCreate(true)}>
          <Icon name="plus" size={22} />
          <strong>Create a club</strong>
          <span>Invite a friend by link, then plan the month.</span>
        </button>
      </div>

      {clubInfo && club && (
        <div className="club-panels">
          <section className="panel invite-panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Invite your people</p>
                <h2 className="section-title">{clubInfo.emoji} {clubInfo.name}</h2>
              </div>
              <span className="role-badge">{clubInfo.role}</span>
            </div>
            <p className="panel-body">
              Share this private link. Whoever opens it joins this club and sees the same calendar in real
              time.
            </p>
            <div className="invite-link">
              <input className="input input-readonly" readOnly value={inviteLink} onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="btn btn-primary btn-small" onClick={() => void copyInvite()}>
                <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <div className="invite-code-row">
              <div>
                <span className="muted small">Or share the code</span>
                <strong className="invite-code">{clubInfo.invite_code}</strong>
              </div>
              {isAdmin && (
                <button type="button" className="btn btn-quiet btn-small" onClick={() => void rotate()} disabled={busy === 'rotate'}>
                  <Icon name="shuffle" size={14} /> New code
                </button>
              )}
            </div>
            <form className="invite-username" onSubmit={(event) => void inviteByUsername(event)}>
              <label className="field">
                <span className="field-label">Invite by username</span>
                <span className="invite-username-row">
                  <input
                    className="input"
                    value={inviteUsername}
                    onChange={(event) => setInviteUsername(event.target.value)}
                    placeholder="@username"
                    maxLength={40}
                    aria-label="Username to invite"
                  />
                  <button type="submit" className="btn btn-ghost btn-small" disabled={busy === 'invite' || !inviteUsername.trim()}>
                    <Icon name="sparkles" size={14} /> {busy === 'invite' ? 'Sending…' : 'Send invite'}
                  </button>
                </span>
              </label>
              <p className="panel-note">They get an in-app notification and a browser alert that opens this invitation.</p>
            </form>
            <p className="panel-note">Only people with this link or code can enter. Everything else stays private.</p>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Members</p>
                <h2 className="section-title">{members.length} in this club</h2>
              </div>
            </div>
            <ul className="member-list">
              {members.map((member) => (
                <li key={member.id} className="member-row">
                  <Avatar user={member} size={34} online={online.has(member.id)} />
                  <div className="member-copy">
                    <strong>{member.name}{member.id === me.id ? ' (you)' : ''}</strong>
                    <small>
                      {member.role === 'admin' ? 'Admin' : 'Member'} · joined {new Date(member.joined_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </small>
                    {member.bio && <small className="member-bio" title={member.bio}>{member.bio}</small>}
                  </div>
                  {isAdmin && member.id !== me.id && (
                    <div className="member-controls">
                      <button type="button" className="icon-button" title={member.role === 'admin' ? 'Make member' : 'Make admin'} onClick={() => void changeRole(member.id, member.role === 'admin' ? 'member' : 'admin')} disabled={busy === member.id}>
                        <Icon name="crown" size={15} />
                      </button>
                      <button type="button" className="icon-button icon-danger" title="Remove from club" onClick={() => void removeMember(member.id, member.name)} disabled={busy === member.id}>
                        <Icon name="x" size={15} />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {confirmLeave ? (
              <div className="confirm-row">
                <span className="muted small">Leave {clubInfo.name}? You can rejoin with the link.</span>
                <button type="button" className="btn btn-danger btn-small" onClick={() => void leave()} disabled={busy === 'leave'}>
                  Leave
                </button>
                <button type="button" className="btn btn-quiet btn-small" onClick={() => setConfirmLeave(false)}>
                  Stay
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-quiet btn-small leave-button" onClick={() => setConfirmLeave(true)}>
                <Icon name="logout" size={14} /> Leave this club
              </button>
            )}
          </section>

          {isAdmin && (
            <section className="panel settings-panel">
              <div className="panel-head">
                <div>
                  <p className="eyebrow">Admin</p>
                  <h2 className="section-title">Club settings</h2>
                </div>
              </div>
              <form className="form-stack" onSubmit={saveSettings}>
                <label className="field">
                  <span className="field-label">Name</span>
                  <input className="input" value={settingsName} maxLength={60} onChange={(event) => setSettingsName(event.target.value)} />
                </label>
                <div className="field">
                  <span className="field-label">Emblem</span>
                  <div className="emoji-row">
                    {EMOJIS.map((option) => (
                      <button key={option} type="button" className={`emoji-chip ${settingsEmoji === option ? 'is-active' : ''}`} onClick={() => setSettingsEmoji(option)}>
                        {option}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="field">
                  <span className="field-label">Description</span>
                  <input className="input" value={settingsDescription} maxLength={160} onChange={(event) => setSettingsDescription(event.target.value)} placeholder="Sunday nights, one film, no phones." />
                </label>
                <label className="field">
                  <span className="field-label">Movie night timezone</span>
                  <select
                    className="input select-input"
                    value={settingsTimezone}
                    onChange={(event) => setSettingsTimezone(event.target.value)}
                  >
                    {timezoneOptions.map(([area, zones]) => (
                      <optgroup key={area} label={area}>
                        {zones.map((zone) => (
                          <option key={zone} value={zone}>
                            {zone}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <span className="panel-note">Times and the two-hour reminder use this timezone, wherever each member is.</span>
                </label>
                <button type="submit" className="btn btn-primary btn-small" disabled={busy === 'settings'}>
                  {busy === 'settings' ? 'Saving…' : 'Save club details'}
                </button>
              </form>
              <p className={`panel-note scheduler-note ${scheduler?.scheduler_stale ? 'is-warning' : ''}`}>
                {schedulerLabel(scheduler)}
                {scheduler?.cron_requires_secret ? ' The scheduler must send the configured secret header.' : ''}
              </p>
            </section>
          )}

          <section className="panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Have an invitation?</p>
                <h2 className="section-title">Join another club</h2>
              </div>
            </div>
            <form className="join-inline" onSubmit={joinClub}>
              <input
                className="input input-code"
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                placeholder="AB12CD"
                maxLength={12}
              />
              <button type="submit" className="btn btn-ghost btn-small" disabled={busy === 'join' || !joinCode.trim()}>
                {busy === 'join' ? 'Joining…' : 'Join'}
              </button>
            </form>
            <p className="panel-note">You can belong to as many clubs as you like — switch between them from the sidebar.</p>
          </section>
        </div>
      )}

      {loading && !clubInfo && <p className="panel-empty">Loading your club…</p>}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create a movie club" subtitle="A private room for one more friend and a lot of films." width={580}>
        <form className="form-stack" onSubmit={createClub}>
          <label className="field">
            <span className="field-label">Club name</span>
            <input className="input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder="Our movie club" autoFocus />
          </label>
          <div className="field">
            <span className="field-label">Emblem</span>
            <div className="emoji-row">
              {EMOJIS.map((option) => (
                <button key={option} type="button" className={`emoji-chip ${emoji === option ? 'is-active' : ''}`} onClick={() => setEmoji(option)}>
                  {option}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            <span className="field-label">A line about the club (optional)</span>
            <input className="input" value={description} maxLength={160} onChange={(event) => setDescription(event.target.value)} placeholder="Sunday nights, one film, no phones." />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy === 'create'}>
            {busy === 'create' ? 'Setting up…' : 'Create the club'}
          </button>
        </form>
      </Modal>
    </div>
  )
}
