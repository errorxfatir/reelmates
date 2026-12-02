import { useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import { BrandMark, Icon } from '../components/Icons'

export function JoinView({ code }: { code: string }) {
  const { refreshBoot, navigate, toast, clubs } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [entered, setEntered] = useState(code)

  async function join(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await api.joinClub(entered.trim().toUpperCase())
      await refreshBoot()
      toast(`You joined ${result.club.name}.`, 'success')
      navigate('/')
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'That invitation did not work.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="join-page">
      <div className="brand brand-large">
        <BrandMark size={38} />
        <span>
          <strong>REELMATES</strong>
          <small>your private cinema</small>
        </span>
      </div>
      <div className="join-card">
        <span className="join-emblem">🎟️</span>
        <p className="eyebrow">An invitation</p>
        <h1 className="onboarding-title">Come plan movie nights with us.</h1>
        <p className="onboarding-body">
          You have been invited to a private movie club. Joining gives you the shared calendar, the
          watchlist and every reaction after the credits roll.
        </p>
        <form className="form-stack" onSubmit={join}>
          <label className="field">
            <span className="field-label">Invitation code</span>
            <input
              className="input input-code"
              value={entered}
              onChange={(event) => setEntered(event.target.value.toUpperCase())}
              maxLength={12}
              autoCapitalize="characters"
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Joining…' : 'Join the club'}
          </button>
        </form>
        {error && <p className="form-error">{error}</p>}
        {clubs.length > 0 && (
          <button type="button" className="btn btn-quiet join-back" onClick={() => navigate('/')}>
            <Icon name="left" size={15} /> Back to my clubs
          </button>
        )}
      </div>
    </div>
  )
}
