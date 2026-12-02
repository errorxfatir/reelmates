import { useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import { Icon } from './Icons'

export function SecurityPanel() {
  const { toast } = useApp()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [recoveryPassword, setRecoveryPassword] = useState('')
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [changing, setChanging] = useState(false)
  const [creating, setCreating] = useState(false)

  async function changePassword(event: React.FormEvent) {
    event.preventDefault()
    if (next.length < 10) return toast('Use at least 10 characters.', 'error')
    if (next !== confirm) return toast('Those new passwords do not match.', 'error')
    setChanging(true)
    try {
      await api.changePassword({ current_password: current, new_password: next })
      setCurrent('')
      setNext('')
      setConfirm('')
      toast('Password changed. Other devices were signed out.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not change your password.', 'error')
    } finally {
      setChanging(false)
    }
  }

  async function createRecovery(event: React.FormEvent) {
    event.preventDefault()
    if (!recoveryPassword) return toast('Confirm your password first.', 'error')
    setCreating(true)
    try {
      const result = await api.createRecovery({ password: recoveryPassword })
      setCode(result.recovery_code)
      setRecoveryPassword('')
      toast('New recovery code created. Save it now.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not create a recovery code.', 'error')
    } finally {
      setCreating(false)
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      toast('Select the code and copy it somewhere safe.', 'error')
    }
  }

  return (
    <section className="panel security-panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Account security</p>
          <h2 className="section-title">Password & recovery</h2>
        </div>
        <span className="security-lock"><Icon name="lock" size={16} /></span>
      </div>

      {code && (
        <div className="security-code">
          <div>
            <p className="field-label">Your new recovery code</p>
            <code>{code}</code>
          </div>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => void copyCode()}>
            {copied ? 'Copied' : 'Copy'}
          </button>
          <p className="panel-note">Shown once. It replaces any earlier recovery code.</p>
        </div>
      )}

      <form className="form-stack security-form" onSubmit={changePassword}>
        <h3>Change password</h3>
        <label className="field">
          <span className="field-label">Current password</span>
          <input
            className="input"
            type="password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            autoComplete="current-password"
            maxLength={128}
          />
        </label>
        <div className="security-password-row">
          <label className="field">
            <span className="field-label">New password</span>
            <input
              className="input"
              type="password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
              autoComplete="new-password"
              placeholder="At least 10 characters"
              maxLength={128}
            />
          </label>
          <label className="field">
            <span className="field-label">Confirm</span>
            <input
              className="input"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              maxLength={128}
            />
          </label>
        </div>
        <button type="submit" className="btn btn-quiet btn-small" disabled={changing}>
          {changing ? 'Changing…' : 'Change password'}
        </button>
        <p className="panel-note">Changing it signs out every other device and keeps this one signed in.</p>
      </form>

      <form className="form-stack security-form security-recovery" onSubmit={createRecovery}>
        <h3>Recovery code</h3>
        <p className="panel-body">
          A recovery code is the only way back in if you forget your password. It is shown once and
          stored hashed.
        </p>
        <label className="field">
          <span className="field-label">Confirm password to create a code</span>
          <input
            className="input"
            type="password"
            value={recoveryPassword}
            onChange={(event) => setRecoveryPassword(event.target.value)}
            autoComplete="current-password"
            maxLength={128}
          />
        </label>
        <button type="submit" className="btn btn-quiet btn-small" disabled={creating}>
          {creating ? 'Creating…' : 'Create new recovery code'}
        </button>
      </form>
    </section>
  )
}
