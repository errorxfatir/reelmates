import { useState } from 'react'
import { api, ApiError } from '../lib/api'
import { BrandMark, Icon } from '../components/Icons'
import { Poster } from '../components/ui'
import { SHOWCASE } from '../lib/showcase'

type Mode = 'signin' | 'register' | 'recover'

function normalizeCode(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)
}

export function Welcome({ inviteCode, onSignedIn }: { inviteCode?: string; onSignedIn: () => Promise<void> }) {
  const [mode, setMode] = useState<Mode>('signin')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [issuedCode, setIssuedCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function switchMode(next: Mode) {
    if (next === mode) return
    setMode(next)
    setError(null)
    setPassword('')
    setConfirm('')
    setRecoveryCode('')
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(issuedCode)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      setError('Select the code and copy it somewhere safe.')
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const name = username.trim()
    if (!name) return setError('Enter your username.')
    if ((mode === 'register' || mode === 'recover') && !/^[a-zA-Z0-9_]{3,20}$/.test(name)) {
      return setError('Usernames are 3–20 letters, numbers or underscores.')
    }
    if (mode === 'recover' && normalizeCode(recoveryCode).length !== 16) {
      return setError('Enter the 16-character recovery code you saved.')
    }
    if (!password) return setError('Enter your password.')
    if (mode !== 'signin' && password.length < 10) {
      return setError('Choose a password with at least 10 characters.')
    }
    if (mode !== 'signin' && password !== confirm) {
      return setError('Those passwords do not match.')
    }
    setBusy(true)
    setError(null)
    try {
      if (mode === 'signin') {
        await api.login({ username: name, password })
        await onSignedIn()
      } else if (mode === 'recover') {
        const result = await api.recover({ username: name, code: recoveryCode, new_password: password })
        if (result.recovery_code) setIssuedCode(result.recovery_code)
        else await onSignedIn()
      } else {
        const result = await api.register({ username: name, password })
        if (result.recovery_code) setIssuedCode(result.recovery_code)
        else await onSignedIn()
      }
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Could not reach the cinema. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="welcome auth-page">
      <div className="welcome-glow" aria-hidden="true" />

      <section className="welcome-left auth-hero">
        <div className="brand brand-large">
          <BrandMark size={40} />
          <span>
            <strong>REELMATES</strong>
            <small>your private cinema</small>
          </span>
        </div>

        {inviteCode && (
          <div className="invite-banner">
            <Icon name="sparkles" size={16} />
            <span>
              You were invited to a movie club · <strong>{inviteCode}</strong>
            </span>
          </div>
        )}

        <p className="eyebrow">Members’ entrance</p>
        <h1 className="welcome-title">
          Your people.
          <br />
          Your movies.
          <br />
          <em>Your next movie night.</em>
        </h1>
        <p className="welcome-body">
          A shared movie calendar, a watchlist you build together, and a quiet record of every night in
          the dark. Invitation only, and always yours.
        </p>

        <div className="auth-proof">
          <span>
            <Icon name="users" size={14} /> Private clubs
          </span>
          <span>
            <Icon name="calendar" size={14} /> Shared calendar
          </span>
          <span>
            <Icon name="eye" size={14} /> Watch history
          </span>
        </div>

        <div className="auth-posters" aria-hidden="true">
          <div className="poster-stack">
            {SHOWCASE.map((movie, index) => (
              <div
                className="poster-stack-item"
                key={movie.title}
                style={{
                  transform: `translate(-50%, -50%) translate(${(index - 2) * 46}px, ${Math.abs(index - 2) * 16}px) rotate(${(index - 2) * 4}deg)`,
                }}
              >
                <Poster movie={movie} size="w342" />
              </div>
            ))}
          </div>
        </div>

        <div className="welcome-art-caption">
          <span className="welcome-art-line" />
          <p>“What are we watching tonight?”</p>
          <span className="welcome-art-line" />
        </div>
      </section>

      <section className="auth-side">
        <div className="auth-card">
          <header className="auth-card-head">
            <p className="eyebrow">
              {mode === 'signin' ? 'Welcome back' : mode === 'register' ? 'First time here' : 'Account recovery'}
            </p>
            <h2>
              {mode === 'signin'
                ? 'Sign in to your cinema'
                : mode === 'register'
                  ? 'Create your account'
                  : 'Reset your password'}
            </h2>
            <p>
              {mode === 'signin'
                ? 'Your clubs, calendar and watch history are waiting.'
                : mode === 'register'
                  ? 'One account for every club you belong to.'
                  : 'Use the recovery code you saved when you joined.'}
            </p>
          </header>

          {mode !== 'recover' && (
            <div className="auth-tabs" role="tablist" aria-label="Account access">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                className={mode === 'signin' ? 'is-active' : ''}
                onClick={() => switchMode('signin')}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={mode === 'register' ? 'is-active' : ''}
                onClick={() => switchMode('register')}
              >
                Create account
              </button>
            </div>
          )}

          <form className="auth-form" onSubmit={submit} noValidate>
            <div className="field">
              <label className="field-label" htmlFor="auth-username">
                Username
              </label>
              <input
                id="auth-username"
                className="input"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="maya"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={20}
                autoFocus
              />
            </div>

            {mode === 'recover' && (
              <div className="field">
                <label className="field-label" htmlFor="auth-recovery">
                  Recovery code
                </label>
                <input
                  id="auth-recovery"
                  className="input input-code"
                  value={recoveryCode}
                  onChange={(event) => setRecoveryCode(event.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX-XXXX-XXXX"
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={19}
                />
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="auth-password">
                {mode === 'recover' ? 'New password' : 'Password'}
              </label>
              <div className="auth-field">
                <input
                  id="auth-password"
                  className="input"
                  type={reveal ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={mode === 'signin' ? 'Your password' : 'At least 10 characters'}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  maxLength={128}
                />
                <button
                  type="button"
                  className={`auth-reveal ${reveal ? 'is-on' : ''}`}
                  onClick={() => setReveal((current) => !current)}
                  aria-label={reveal ? 'Hide password' : 'Show password'}
                  title={reveal ? 'Hide password' : 'Show password'}
                >
                  <Icon name="eye" size={15} />
                </button>
              </div>
            </div>

            {mode === 'signin' && (
              <button type="button" className="auth-forgot" onClick={() => switchMode('recover')}>
                Forgot your password?
              </button>
            )}

            {mode !== 'signin' && (
              <div className="field">
                <label className="field-label" htmlFor="auth-confirm">
                  Confirm {mode === 'recover' ? 'new password' : 'password'}
                </label>
                <input
                  id="auth-confirm"
                  className="input"
                  type={reveal ? 'text' : 'password'}
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="Again, just to be sure"
                  autoComplete="new-password"
                  maxLength={128}
                />
              </div>
            )}

            {error && (
              <p className="form-error auth-error" role="alert">
                {error}
              </p>
            )}

            <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
              {busy
                ? mode === 'signin'
                  ? 'Signing in…'
                  : mode === 'recover'
                    ? 'Resetting…'
                    : 'Creating account…'
                : mode === 'signin'
                  ? 'Sign in'
                  : mode === 'recover'
                    ? 'Reset password'
                    : 'Create account'}
            </button>
          </form>

          <p className="auth-switch">
            {mode === 'signin' ? 'New here?' : mode === 'recover' ? 'Remembered it?' : 'Already have an account?'}{' '}
            <button
              type="button"
              onClick={() => switchMode(mode === 'signin' ? 'register' : 'signin')}
            >
              {mode === 'signin' ? 'Create an account' : 'Sign in instead'}
            </button>
          </p>

          <p className="auth-fine">Private by design. Only people with an invite can see a club.</p>
        </div>
      </section>

      {issuedCode && (
        <div className="auth-code-overlay" role="dialog" aria-modal="true" aria-label="Save your recovery code">
          <div className="auth-code-card">
            <span className="auth-code-emblem">🔑</span>
            <p className="eyebrow">One last thing</p>
            <h2>Save your recovery code</h2>
            <p>
              This is the only way back into your account if you forget your password. It is shown
              once. Store it somewhere private.
            </p>
            <code className="auth-code-value">{issuedCode}</code>
            <div className="auth-code-actions">
              <button type="button" className="btn btn-quiet btn-small" onClick={() => void copyCode()}>
                {copied ? 'Copied' : 'Copy code'}
              </button>
              <button type="button" className="btn btn-primary btn-small" onClick={() => void onSignedIn()}>
                I saved it — enter REELMATES
              </button>
            </div>
            <p className="auth-fine">You can create a new code later in Profile → Account security.</p>
          </div>
        </div>
      )}
    </div>
  )
}
