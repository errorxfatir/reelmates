import { useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import { BrandMark, Icon } from '../components/Icons'

const EMOJIS = ['🎬', '🍿', '🌙', '✨', '🕯️', '🎭', '🎟️', '🦇', '🌹', '🔮']

export function Onboarding() {
  const { me, refreshBoot, navigate, toast, signOut } = useApp()
  const [name, setName] = useState('Our movie club')
  const [emoji, setEmoji] = useState('🎬')
  const [description, setDescription] = useState('')
  const [code, setCode] = useState('')
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Give your club a name.')
    setBusy(true)
    setError(null)
    try {
      await api.createClub({ name: name.trim(), emoji, description: description.trim() })
      await refreshBoot()
      toast('Your movie club is ready.', 'success')
      navigate('/')
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Could not create the club.')
    } finally {
      setBusy(false)
    }
  }

  async function join(event: React.FormEvent) {
    event.preventDefault()
    if (!code.trim()) return setError('Paste the invitation code you received.')
    setBusy(true)
    setError(null)
    try {
      await api.joinClub(code.trim().toUpperCase())
      await refreshBoot()
      toast('You are in. Welcome to the club.', 'success')
      navigate('/')
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'That code did not work.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="onboarding">
      <div className="onboarding-head">
        <div className="brand brand-large">
          <BrandMark size={36} />
          <span>
            <strong>REELMATES</strong>
            <small>your private cinema</small>
          </span>
        </div>
        <button type="button" className="btn btn-quiet" onClick={() => void signOut()}>
          <Icon name="logout" size={15} /> Sign out
        </button>
      </div>

      <div className="onboarding-card">
        <p className="eyebrow">Welcome, {me.name}</p>
        <h1 className="onboarding-title">
          Start a club, or join <em>theirs</em>.
        </h1>
        <p className="onboarding-body">
          Every club gets its own shared calendar, watchlist, watched history and movie of the month.
          You can belong to as many as you like.
        </p>

        <div className="segmented onboarding-tabs">
          <button type="button" className={`segmented-item ${mode === 'create' ? 'is-active' : ''}`} onClick={() => setMode('create')}>
            Create a club
          </button>
          <button type="button" className={`segmented-item ${mode === 'join' ? 'is-active' : ''}`} onClick={() => setMode('join')}>
            Join with a code
          </button>
        </div>

        {mode === 'create' ? (
          <form className="form-stack" onSubmit={create}>
            <label className="field">
              <span className="field-label">Club name</span>
              <input className="input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder="Our movie club" />
            </label>
            <div className="field">
              <span className="field-label">Pick a little emblem</span>
              <div className="emoji-row">
                {EMOJIS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`emoji-chip ${emoji === option ? 'is-active' : ''}`}
                    onClick={() => setEmoji(option)}
                    aria-label={`Use ${option}`}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              <span className="field-label">A line about the club (optional)</span>
              <input
                className="input"
                value={description}
                maxLength={160}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Sunday nights, one film, no phones."
              />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Setting up…' : 'Create the club'}
            </button>
          </form>
        ) : (
          <form className="form-stack" onSubmit={join}>
            <label className="field">
              <span className="field-label">Invitation code</span>
              <input
                className="input input-code"
                value={code}
                maxLength={12}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="AB12CD"
                autoCapitalize="characters"
              />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Joining…' : 'Join the club'}
            </button>
          </form>
        )}
        {error && <p className="form-error">{error}</p>}
      </div>
    </div>
  )
}
