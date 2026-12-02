import { useEffect, useMemo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Movie, User } from '../lib/types'
import { initials, posterUrl } from '../lib/utils'
import { Icon } from './Icons'

/* ----------------------------------------------------------------- avatar */

export function Avatar({
  user,
  size = 28,
  online = false,
  title,
  className = '',
}: {
  user: Pick<User, 'name' | 'avatar' | 'accent'> | null | undefined
  size?: number
  online?: boolean
  title?: string
  className?: string
}) {
  const name = user?.name ?? 'Guest'
  const style = {
    width: size,
    height: size,
    background: `linear-gradient(145deg, ${user?.accent ?? '#e50914'}33, ${user?.accent ?? '#e50914'}0f)`,
    borderColor: `${user?.accent ?? '#e50914'}55`,
    fontSize: Math.round(size * 0.46),
  }
  return (
    <span className={`avatar ${className}`} style={style} title={title ?? name}>
      {user?.avatar ? <span aria-hidden="true">{user.avatar}</span> : <span className="avatar-initials">{initials(name)}</span>}
      {online && <span className="avatar-online" />}
    </span>
  )
}

export function AvatarStack({ users, size = 26, max = 4, onlineIds }: { users: Pick<User, 'id' | 'name' | 'avatar' | 'accent'>[]; size?: number; max?: number; onlineIds?: Set<string> }) {
  const visible = users.slice(0, max)
  const extra = users.length - visible.length
  return (
    <div className="avatar-stack">
      {visible.map((user) => (
        <Avatar key={user.id} user={user} size={size} online={onlineIds?.has(user.id)} />
      ))}
      {extra > 0 && (
        <span className="avatar avatar-more" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>
          +{extra}
        </span>
      )}
    </div>
  )
}

/* ----------------------------------------------------------------- poster */

const PALETTES = [
  ['#3d1418', '#12090b', '#e5796b'],
  ['#14212e', '#080d12', '#7fb4d6'],
  ['#2b2416', '#0d0b07', '#d8b46a'],
  ['#241733', '#0b0810', '#b79cff'],
  ['#122a24', '#070f0d', '#7fd6b4'],
  ['#331a1f', '#0f0809', '#e08a9b'],
]

function paletteFor(title: string) {
  let h = 0
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0
  return PALETTES[h % PALETTES.length]
}

export function Poster({
  movie,
  size = 'w342',
  className = '',
  rounded = true,
  priority = false,
}: {
  movie: Pick<Movie, 'title' | 'poster' | 'year' | 'genres'> & { rating?: number | null }
  size?: string
  className?: string
  rounded?: boolean
  priority?: boolean
}) {
  const src = useMemo(() => posterUrl(movie.poster, size), [movie.poster, size])
  const [base, shade, ink] = paletteFor(movie.title)
  return (
    <div className={`poster ${rounded ? 'poster-rounded' : ''} ${className}`} style={{ background: `linear-gradient(160deg, ${base}, ${shade})` }}>
      {src ? (
        <img
          src={src}
          alt={`${movie.title} poster`}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          draggable={false}
        />
      ) : (
        <div className="poster-fallback" style={{ color: ink }}>
          <span className="poster-fallback-rule" />
          <span className="poster-fallback-title">{movie.title}</span>
          <span className="poster-fallback-meta">
            {movie.year ?? '—'}
            {movie.genres?.[0] ? ` · ${movie.genres[0]}` : ''}
          </span>
          <span className="poster-fallback-rule" />
        </div>
      )}
      <div className="poster-sheen" />
    </div>
  )
}

export function Backdrop({ movie, className = '', priority = false }: { movie: Pick<Movie, 'title' | 'backdrop' | 'poster'>; className?: string; priority?: boolean }) {
  const src = posterUrl(movie.backdrop ?? movie.poster, 'w1280')
  const [base, shade] = paletteFor(movie.title)
  return (
    <div className={`backdrop-art ${className}`} style={{ background: `linear-gradient(135deg, ${base}, ${shade})` }}>
      {src && (
        <img
          src={src}
          alt=""
          aria-hidden="true"
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
        />
      )}
      <div className="backdrop-fade" />
    </div>
  )
}

/* ------------------------------------------------------------------ stars */

export function Stars({
  value,
  onChange,
  size = 16,
  readOnly = false,
}: {
  value: number | null
  onChange?: (value: number) => void
  size?: number
  readOnly?: boolean
}) {
  return (
    <div className={`stars ${readOnly ? 'stars-readonly' : ''}`} role={readOnly ? 'img' : 'radiogroup'} aria-label={value ? `${value} out of 5 stars` : 'No rating'}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          className={`star ${value && star <= value ? 'star-on' : ''}`}
          onClick={() => !readOnly && onChange?.(star)}
          disabled={readOnly}
          aria-label={`${star} star${star > 1 ? 's' : ''}`}
          aria-checked={value === star}
          role={readOnly ? undefined : 'radio'}
        >
          <Icon name="star" size={size} filled={Boolean(value && star <= value)} strokeWidth={1.4} />
        </button>
      ))}
    </div>
  )
}

export function RatingBadge({ value }: { value: number | null }) {
  if (value === null) return null
  return (
    <span className="rating-badge">
      <Icon name="star" size={12} filled />
      {value.toFixed(1)}
    </span>
  )
}

/* ------------------------------------------------------------------ modal */

export function Modal({
  open,
  onClose,
  children,
  title,
  subtitle,
  width = 760,
  variant = 'center',
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
  title?: ReactNode
  subtitle?: ReactNode
  width?: number
  variant?: 'center' | 'drawer'
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    document.body.classList.add('modal-open')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('modal-open')
    }
  }, [open, onClose])

  if (!open) return null
  // Modals live at the document root so no page animation, transform or
  // scroll container can reposition or clip them.
  return createPortal(
    <div className={`overlay ${variant === 'drawer' ? 'overlay-drawer' : ''}`} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className={`modal ${variant === 'drawer' ? 'drawer' : ''}`}
        style={variant === 'drawer' ? undefined : { maxWidth: width }}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Dialog'}
      >
        {(title || subtitle) && (
          <header className="modal-head">
            <div>
              {title && <h2 className="modal-title">{title}</h2>}
              {subtitle && <p className="modal-subtitle">{subtitle}</p>}
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
              <Icon name="x" size={18} />
            </button>
          </header>
        )}
        {children}
      </div>
    </div>,
    document.body,
  )
}

/* ------------------------------------------------------------ misc pieces */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: { value: T; label: string; icon?: ReactNode }[]
  value: T
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div className={`segmented ${className}`} role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={value === option.value ? 'segmented-item is-active' : 'segmented-item'}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status">
      <span className="spinner" />
      {label && <span className="spinner-label">{label}</span>}
    </div>
  )
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">{icon}</span>
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  )
}

export function SectionTitle({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="section-head">
      <div>
        <h2 className="section-title">{title}</h2>
        {hint && <p className="section-hint">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

export function InlineMeta({ children }: { children: ReactNode }) {
  return <span className="inline-meta">{children}</span>
}

export function Chip({ children, tone = 'plain', onClick }: { children: ReactNode; tone?: 'plain' | 'red' | 'gold' | 'green'; onClick?: () => void }) {
  const Wrapper = onClick ? 'button' : 'span'
  return (
    <Wrapper type={onClick ? 'button' : undefined} className={`chip chip-${tone}`} onClick={onClick}>
      {children}
    </Wrapper>
  )
}
