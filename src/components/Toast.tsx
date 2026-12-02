import { useEffect } from 'react'
import { Icon } from './Icons'

export function Toast({
  message,
  tone,
  onDone,
}: {
  message: string
  tone: 'info' | 'success' | 'error'
  onDone: () => void
}) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, 3200)
    return () => window.clearTimeout(timer)
  }, [onDone])

  return (
    <div className={`toast toast-${tone}`} role="status">
      <span className="toast-icon">
        <Icon name={tone === 'error' ? 'x' : tone === 'success' ? 'check' : 'sparkles'} size={14} />
      </span>
      <span>{message}</span>
      <button type="button" className="toast-close" onClick={onDone} aria-label="Dismiss">
        <Icon name="x" size={13} />
      </button>
    </div>
  )
}
