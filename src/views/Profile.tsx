import { useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useApp } from '../lib/app-context'
import { PageHeader } from '../components/Shell'
import { Avatar, Poster } from '../components/ui'
import { Icon } from '../components/Icons'
import { posterUrl, runtimeLabel } from '../lib/utils'
import { SecurityPanel } from '../components/SecurityPanel'
import { WatchHabit } from '../components/WatchHabit'
import type { Movie } from '../lib/types'

const AVATARS = ['🍿', '🎬', '🌙', '✨', '🎟️', '🎭', '🦇', '🕯️', '🎞️', '🍒', '🌹', '🔮', '🎧', '☕', '🌵', '🦊']
const ACCENTS = ['#e50914', '#d97757', '#c084fc', '#38bdf8', '#f59e0b', '#34d399', '#fb7185', '#a3a3a3']
const GENRES = ['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller']

function favoriteKey(movie: Movie | null) {
  return movie ? `${movie.media_type ?? 'movie'}:${movie.movie_id ?? movie.title}:${movie.title}` : ''
}

export function ProfileView() {
  const { me, boot, members, activity, watchlist, entries, club, refreshBoot, signOut, toast, navigate } = useApp()
  const [name, setName] = useState(me.name)
  const [avatar, setAvatar] = useState(me.avatar)
  const [accent, setAccent] = useState(me.accent)
  const [bio, setBio] = useState(me.bio ?? '')
  const [favoriteGenres, setFavoriteGenres] = useState<string[]>(me.favorite_genres ?? [])
  const [favorite, setFavorite] = useState<Movie | null>(me.favorite_movie ?? null)
  const [saving, setSaving] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [movieQuery, setMovieQuery] = useState('')
  const [movieResults, setMovieResults] = useState<Movie[]>([])
  const [movieSearching, setMovieSearching] = useState(false)

  const watched = useMemo(() => entries.filter((entry) => entry.status === 'watched'), [entries])
  const minutes = watched.reduce((total, entry) => total + (entry.runtime ?? 0), 0)
  const reactions = entries.reduce((total, entry) => total + entry.reactions.filter((reaction) => reaction.user_id === me.id).length, 0)
  const myActivities = activity.filter((item) => item.user?.id === me.id).length
  const dirty =
    name.trim() !== me.name ||
    avatar !== me.avatar ||
    accent !== me.accent ||
    bio.trim() !== (me.bio ?? '') ||
    favoriteGenres.join('|') !== (me.favorite_genres ?? []).join('|') ||
    favoriteKey(favorite) !== favoriteKey(me.favorite_movie ?? null)

  useEffect(() => {
    const trimmed = movieQuery.trim()
    if (!pickerOpen || trimmed.length < 2) {
      setMovieResults([])
      setMovieSearching(false)
      return
    }
    let cancelled = false
    setMovieSearching(true)
    const timer = window.setTimeout(async () => {
      try {
        const data = await api.searchMovies(trimmed)
        if (!cancelled) setMovieResults(data.items.slice(0, 6))
      } catch {
        if (!cancelled) setMovieResults([])
      } finally {
        if (!cancelled) setMovieSearching(false)
      }
    }, 280)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [movieQuery, pickerOpen])

  function toggleGenre(genre: string) {
    setFavoriteGenres((current) => {
      if (current.includes(genre)) return current.filter((item) => item !== genre)
      if (current.length >= 3) return current
      return [...current, genre]
    })
  }

  function chooseFavorite(movie: Movie) {
    setFavorite(movie)
    setPickerOpen(false)
    setMovieQuery('')
    setMovieResults([])
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      toast('A display name is required.', 'error')
      return
    }
    setSaving(true)
    try {
      const updated = await api.updateMe({
        name: name.trim(),
        avatar,
        accent,
        bio: bio.trim(),
        favorite_genres: favoriteGenres,
        favorite_movie: favorite,
      })
      await refreshBoot()
      const saved = updated.user
      setName(saved.name)
      setAvatar(saved.avatar)
      setAccent(saved.accent)
      setBio(saved.bio ?? '')
      setFavoriteGenres(saved.favorite_genres ?? [])
      setFavorite(saved.favorite_movie ?? null)
      setPickerOpen(false)
      toast('Profile updated.', 'success')
    } catch (problem) {
      toast(problem instanceof ApiError ? problem.message : 'Could not save your profile.', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="view">
      <PageHeader eyebrow="Your corner of the cinema" title="Profile" subtitle="How you show up beside every movie you add." />

      <WatchHabit />

      <div className="profile-layout">
        <section className="panel profile-card">
          <div className="profile-head">
            <Avatar user={{ ...me, name, avatar, accent }} size={88} />
            <div className="profile-head-copy">
              <h2>{name || me.name}</h2>
              <p className="muted small">@{me.username ?? me.name.toLowerCase()}</p>
              {bio.trim() && <p className="profile-bio-preview">{bio.trim()}</p>}
              {favoriteGenres.length > 0 && (
                <div className="profile-genre-tags">
                  {favoriteGenres.map((genre) => (
                    <span className="chip chip-plain" key={genre}>{genre}</span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <form className="form-stack" onSubmit={save}>
            <label className="field">
              <span className="field-label">Display name</span>
              <input className="input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
            </label>

            <label className="field">
              <span className="bio-field-head">
                <span className="field-label">Bio</span>
                <span className="bio-count">{bio.length}/200</span>
              </span>
              <textarea
                className="input textarea"
                rows={3}
                maxLength={200}
                value={bio}
                onChange={(event) => setBio(event.target.value)}
                placeholder="A line about the films you love…"
              />
            </label>

            <div className="field">
              <span className="field-label">Favourite genres <span className="muted small">up to 3</span></span>
              <div className="genre-picker">
                {GENRES.map((genre) => {
                  const active = favoriteGenres.includes(genre)
                  return (
                    <button
                      key={genre}
                      type="button"
                      className={`genre-option ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      disabled={!active && favoriteGenres.length >= 3}
                      onClick={() => toggleGenre(genre)}
                    >
                      {genre}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="field">
              <span className="field-label">Your emblem</span>
              <div className="emoji-row emoji-row-wide">
                {AVATARS.map((option) => (
                  <button key={option} type="button" className={`emoji-chip ${avatar === option ? 'is-active' : ''}`} onClick={() => setAvatar(option)}>
                    {option}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="field-label">Your colour</span>
              <div className="swatch-row">
                {ACCENTS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`swatch ${accent === option ? 'is-active' : ''}`}
                    style={{ background: option }}
                    onClick={() => setAccent(option)}
                    aria-label={`Use ${option}`}
                  />
                ))}
              </div>
            </div>

            <button type="submit" className="btn btn-primary btn-small" disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          </form>
        </section>

        <div className="profile-side">
          <section className="panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Your record</p>
                <h2 className="section-title">In this club</h2>
              </div>
            </div>
            <div className="profile-stats">
              <div>
                <strong>{watched.length}</strong>
                <span>watched</span>
              </div>
              <div>
                <strong>{watchlist.length ? watchlist.filter((item) => item.added_by?.id === me.id).length : 0}</strong>
                <span>on the watchlist</span>
              </div>
              <div>
                <strong>{reactions}</strong>
                <span>reactions</span>
              </div>
              <div>
                <strong>{Math.round(minutes / 60)}</strong>
                <span>hours {minutes ? `(${runtimeLabel(minutes)})` : ''}</span>
              </div>
            </div>
            <p className="panel-note">{myActivities} contributions logged in the club activity feed.</p>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">House favourite</p>
                <h2 className="section-title">Desert-island title</h2>
              </div>
            </div>
            {favorite ? (
              <div className="favorite-film">
                <div className="favorite-film-poster">
                  <Poster movie={favorite} size="w185" />
                </div>
                <div className="favorite-film-copy">
                  <strong>{favorite.title}</strong>
                  <span>{favorite.media_type === 'tv' ? 'Series · ' : ''}{favorite.year ?? 'TBA'}{favorite.rating ? ` · ★ ${favorite.rating}` : ''}</span>
                  <div className="favorite-film-actions">
                    <button type="button" className="btn btn-quiet btn-small" onClick={() => setPickerOpen(true)}>Change</button>
                    <button type="button" className="btn btn-quiet btn-small" onClick={() => setFavorite(null)}>Remove</button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="panel-body">Choose the one title you would take to a desert island.</p>
            )}
            {!favorite && !pickerOpen && (
              <button type="button" className="btn btn-quiet btn-small" onClick={() => setPickerOpen(true)}>
                <Icon name="film" size={14} /> Choose a title
              </button>
            )}
            {pickerOpen && (
              <div className="favorite-picker">
                <div className="search-field search-field-small">
                  <Icon name="search" size={16} />
                  <input
                    className="search-input"
                    value={movieQuery}
                    onChange={(event) => setMovieQuery(event.target.value)}
                    placeholder="Search films or series…"
                    autoFocus
                  />
                  {movieSearching && <span className="spinner spinner-inline" />}
                </div>
                <div className="favorite-results">
                  {movieResults.map((movie) => {
                    const thumb = posterUrl(movie.poster, 'w92')
                    return (
                      <button
                        key={`${movie.media_type ?? 'movie'}:${movie.movie_id ?? movie.title}`}
                        type="button"
                        className="favorite-result"
                        onClick={() => chooseFavorite(movie)}
                      >
                        {thumb ? <img src={thumb} alt="" /> : <span className="favorite-empty-poster" />}
                        <span>
                          <strong>{movie.title}</strong>
                          <small>{movie.media_type === 'tv' ? 'Series · ' : ''}{movie.year ?? 'TBA'}</small>
                        </span>
                      </button>
                    )
                  })}
                  {!movieSearching && movieQuery.trim().length >= 2 && movieResults.length === 0 && (
                    <p className="panel-note">No titles found.</p>
                  )}
                </div>
                <button type="button" className="btn btn-quiet btn-small" onClick={() => setPickerOpen(false)}>
                  Cancel
                </button>
              </div>
            )}
            <p className="panel-note">Saved with your profile.</p>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Your clubs</p>
                <h2 className="section-title">{boot.clubs.length} membership{boot.clubs.length === 1 ? '' : 's'}</h2>
              </div>
            </div>
            <ul className="profile-clubs">
              {boot.clubs.map((item) => (
                <li key={item.id}>
                  <button type="button" className="profile-club" onClick={() => navigate('/clubs')}>
                    <span className="club-menu-emoji">{item.emoji}</span>
                    <span>
                      <strong>{item.name}</strong>
                      <small>{item.member_count} member{item.member_count === 1 ? '' : 's'} · {item.role}</small>
                    </span>
                    <Icon name="right" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <SecurityPanel />

          <section className="panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Account</p>
                <h2 className="section-title">Signed in</h2>
              </div>
            </div>
            <p className="panel-body">
              You are signed in as <strong>@{me.username ?? me.name.toLowerCase()}</strong>. Your clubs, calendar
              and watch history follow this account on every device.
            </p>
            <button type="button" className="btn btn-quiet btn-small profile-signout" onClick={() => void signOut()}>
              <Icon name="logout" size={14} /> Sign out
            </button>
          </section>

          {club && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <p className="eyebrow">Invite a friend</p>
                  <h2 className="section-title">{club.name}</h2>
                </div>
              </div>
              <p className="panel-body">Send the invitation link from My Movie Clubs to bring someone into this calendar.</p>
              <button type="button" className="btn btn-quiet btn-small" onClick={() => navigate('/clubs')}>
                <Icon name="users" size={14} /> Manage members
              </button>
              <p className="panel-note">{members.length} member{members.length === 1 ? '' : 's'} can plan, edit and react.</p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
