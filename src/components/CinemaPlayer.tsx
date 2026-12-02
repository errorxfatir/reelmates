import { useCallback, useEffect, useRef, useState } from 'react'
import type Hls from 'hls.js'
import type { CinemaSession } from '../lib/types'
import { useCinema } from '../lib/cinema-context'
import { useCinemaMedia } from '../lib/cinema-media'
import { CinemaChat } from './CinemaChat'
import { Icon } from './Icons'
import { backdropUrl } from '../lib/utils'

type SyncQuality = 'auto' | '1080' | '720' | '480' | '360'

const SYNC_QUALITIES: { key: SyncQuality; label: string }[] = [
  { key: 'auto', label: 'Auto' },
  { key: '1080', label: '1080p' },
  { key: '720', label: '720p' },
  { key: '480', label: '480p' },
  { key: '360', label: '360p' },
]

function nearestLevel(levels: { height: number }[], target: number) {
  return levels.reduce((best, level, index) => {
    if (!level.height) return best
    if (best === -1) return index
    return Math.abs(level.height - target) < Math.abs(levels[best].height - target) ? index : best
  }, -1)
}

export function CinemaPlayer({
  session,
  compact = false,
}: {
  session: CinemaSession
  compact?: boolean
}) {
  const { control, targetPosition, reportPosition, serverNow } = useCinema()
  const media = useCinemaMedia()
  const wrapRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const [levels, setLevels] = useState<{ height: number; index: number }[]>([])
  const [quality, setQuality] = useState<SyncQuality>('auto')
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [needsGesture, setNeedsGesture] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [captions, setCaptions] = useState(false)
  const [ambience, setAmbience] = useState(true)
  const [drift, setDrift] = useState(0)
  const [duration, setDuration] = useState(0)
  const [progress, setProgress] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenChat, setFullscreenChat] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const controlsRef = useRef<HTMLDivElement>(null)
  const fullscreenChatRef = useRef<HTMLDivElement>(null)
  const broadcast = session.mode === 'broadcast'
  const isHost = session.is_host

  const activeTrack = broadcast ? (isHost ? media?.localVideo : media?.remoteVideo) : null

  // ------------------------------------------------------------- shared source
  useEffect(() => {
    if (broadcast) return
    const video = videoRef.current
    if (!video || !session.source_url) return
    let disposed = false
    setError(null)
    setLevels([])
    const source = session.source_url
    const isHls = /\.m3u8(?:$|\?)/i.test(source)

    if (isHls && !video.canPlayType('application/vnd.apple.mpegurl')) {
      void import('hls.js')
        .then(({ default: HlsPlayer }) => {
          if (disposed || !HlsPlayer.isSupported()) {
            video.src = source
            return
          }
          const hls = new HlsPlayer({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 30,
            maxBufferLength: 30,
          })
          hlsRef.current = hls
          hls.on(HlsPlayer.Events.MANIFEST_PARSED, (_event, data) => {
            setLevels(
              data.levels.map((level, index) => ({ height: Math.round(level.height ?? 0), index })).filter((level) => level.height > 0),
            )
          })
          hls.on(HlsPlayer.Events.ERROR, (_event, data) => {
            if (data.fatal) setError('This stream could not be played. The host may need to update the source.')
          })
          hls.loadSource(source)
          hls.attachMedia(video)
        })
        .catch(() => {
          video.src = source
        })
    } else {
      video.src = source
    }

    return () => {
      disposed = true
      hlsRef.current?.destroy()
      hlsRef.current = null
      video.removeAttribute('src')
      video.load()
    }
  }, [broadcast, session.source_url])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !activeTrack) return
    video.srcObject = new MediaStream([activeTrack])
    return () => {
      video.srcObject = null
    }
  }, [activeTrack])

  useEffect(() => {
    if (audioRef.current && media?.remoteAudio && !isHost) {
      audioRef.current.srcObject = new MediaStream([media.remoteAudio])
      audioRef.current.play().catch(() => undefined)
    }
  }, [media?.remoteAudio, isHost])

  useEffect(() => {
    if (!hlsRef.current) return
    if (quality === 'auto') {
      hlsRef.current.currentLevel = -1
      return
    }
    const index = nearestLevel(levels, Number(quality))
    if (index >= 0) hlsRef.current.currentLevel = index
  }, [quality, levels])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.volume = volume
    video.muted = muted || (broadcast && isHost)
  }, [volume, muted, broadcast, isHost])

  const tryPlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    video.play().then(() => setNeedsGesture(false)).catch(() => setNeedsGesture(true))
  }, [])

  // Join at the authoritative position, then correct drift locally. The host
  // state is the only clock viewers trust.
  useEffect(() => {
    if (broadcast) return
    const video = videoRef.current
    if (!video) return
    let lastReport = 0
    const timer = window.setInterval(() => {
      if (!video || video.readyState < 2) return
      if (session.status === 'live') {
        const target = targetPosition()
        const difference = video.currentTime - target
        setDrift(Math.round(difference * 10) / 10)
        if (Math.abs(difference) > 2) {
          video.currentTime = target
          video.playbackRate = 1
        } else if (Math.abs(difference) > 0.25) {
          video.playbackRate = Math.min(1.08, Math.max(0.92, 1 - difference * 0.08))
        } else {
          video.playbackRate = 1
        }
        if (video.paused) tryPlay()
      } else {
        video.playbackRate = 1
        if (session.status === 'paused' && !video.paused) video.pause()
        if (Math.abs(video.currentTime - session.position) > 0.6) video.currentTime = session.position
      }
      if (Date.now() - lastReport > 1200) {
        lastReport = Date.now()
        reportPosition(video.currentTime)
        setProgress(video.currentTime)
        setDuration(Number.isFinite(video.duration) ? video.duration : 0)
      }
    }, 900)
    return () => window.clearInterval(timer)
  }, [broadcast, session.status, session.position, targetPosition, reportPosition, tryPlay])

  useEffect(() => {
    setDrift(0)
  }, [session.revision, serverNow])

  async function togglePlay() {
    const video = videoRef.current
    if (!isHost || !video) return
    if (session.status === 'live') await control('pause', video.currentTime)
    else await control('resume', video.currentTime)
  }

  async function nudge(seconds: number) {
    const video = videoRef.current
    if (!isHost || !video) return
    await control('seek', Math.max(0, video.currentTime + seconds))
  }

  async function seekTo(value: number) {
    const video = videoRef.current
    if (!video) return
    video.currentTime = value
    setProgress(value)
    await control('seek', value)
  }

  function toggleFullscreen() {
    const node = wrapRef.current
    if (!node) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void node.requestFullscreen?.().catch(() => undefined)
  }

  async function togglePip() {
    const video = videoRef.current
    if (!video) return
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await video.requestPictureInPicture()
    } catch {
      setError('Picture-in-Picture is not available in this browser.')
    }
  }

  function toggleCaptions() {
    const video = videoRef.current
    if (!video) return
    const tracks = video.textTracks
    const next = !captions
    for (let index = 0; index < tracks.length; index += 1) tracks[index].mode = next ? 'showing' : 'hidden'
    setCaptions(next)
  }

  const sourceQuality = broadcast ? media?.quality ?? 'auto' : quality
  const qualityOptions = broadcast
    ? [
        { key: 'auto', label: 'Auto' },
        { key: 'high', label: 'High' },
        { key: 'medium', label: 'Medium' },
        { key: 'low', label: 'Low' },
      ]
    : SYNC_QUALITIES

  function chooseQuality(next: string) {
    if (broadcast) media?.setQuality(next as 'auto' | 'high' | 'medium' | 'low')
    else setQuality(next as SyncQuality)
  }

  const waiting = broadcast && !activeTrack
  const hostSharing = broadcast && isHost && media?.sharing

  useEffect(() => {
    const onChange = () => {
      const active = document.fullscreenElement === wrapRef.current
      setFullscreen(active)
      if (!active) setFullscreenChat(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // Fullscreen controls fade away after the pointer rests, like a normal player.
  // The controls and the chat panel hold them open while the pointer is on them.
  useEffect(() => {
    if (!fullscreen) {
      setControlsVisible(true)
      return
    }
    const node = wrapRef.current
    if (!node) return
    let timer: number | null = null
    let held = false
    const clear = () => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
    }
    const schedule = () => {
      clear()
      if (held) return
      timer = window.setTimeout(() => setControlsVisible(false), 2800)
    }
    const wake = () => {
      setControlsVisible(true)
      schedule()
    }
    const hold = () => {
      held = true
      clear()
      setControlsVisible(true)
    }
    const release = () => {
      held = false
      schedule()
    }
    node.addEventListener('pointermove', wake)
    node.addEventListener('pointerdown', wake)
    window.addEventListener('keydown', wake)
    const controls = controlsRef.current
    const chat = fullscreenChatRef.current
    controls?.addEventListener('pointerenter', hold)
    controls?.addEventListener('pointerleave', release)
    chat?.addEventListener('pointerenter', hold)
    chat?.addEventListener('pointerleave', release)
    wake()
    return () => {
      clear()
      node.removeEventListener('pointermove', wake)
      node.removeEventListener('pointerdown', wake)
      window.removeEventListener('keydown', wake)
      controls?.removeEventListener('pointerenter', hold)
      controls?.removeEventListener('pointerleave', release)
      chat?.removeEventListener('pointerenter', hold)
      chat?.removeEventListener('pointerleave', release)
    }
  }, [fullscreen, fullscreenChat])

  return (
    <div
      className={`cinema-player ${compact ? 'is-compact' : ''} ${ambience ? '' : 'is-ambient-off'} ${fullscreen ? 'is-fullscreen' : ''} ${
        fullscreen && !controlsVisible ? 'is-controls-hidden' : ''
      }`}
      ref={wrapRef}
    >
      <div
        className="cinema-player-ambient"
        style={{ backgroundImage: backdropUrl(session.movie.backdrop) ? `url("${backdropUrl(session.movie.backdrop)}")` : undefined }}
      />
      <div className="cinema-screen">
        {broadcast ? (
          <video
            ref={videoRef}
            className="cinema-video"
            playsInline
            muted={isHost}
            autoPlay
            onPlay={() => setNeedsGesture(false)}
          />
        ) : (
          <video
            ref={videoRef}
            className="cinema-video"
            playsInline
            preload="metadata"
            onLoadedMetadata={() => {
              const video = videoRef.current
              if (!video) return
              video.currentTime = targetPosition()
              setDuration(video.duration)
              if (session.status === 'live') tryPlay()
            }}
            onWaiting={() => setBuffering(true)}
            onPlaying={() => {
              setBuffering(false)
              setNeedsGesture(false)
            }}
            onCanPlay={() => setBuffering(false)}
            onError={() => setError('The film could not be played. The host may need to check the source.')}
            onTimeUpdate={() => setProgress(videoRef.current?.currentTime ?? 0)}
          />
        )}
        <audio ref={audioRef} autoPlay />

        {waiting && (
          <div className="cinema-screen-state">
            <span className="cinema-screen-icon">🎞️</span>
            <strong>{media?.phase === 'connecting' ? 'Connecting to the projection room…' : isHost ? 'Your screen is not shared yet' : 'Waiting for the host to start'}</strong>
            <p>{isHost ? 'Share a tab with the film playing. Tab audio is captured when your browser allows it.' : 'The film will appear here as soon as the host shares it.'}</p>
            {isHost && (
              <button type="button" className="btn btn-primary btn-small" onClick={() => void media?.startShare()}>
                <Icon name="play" size={14} /> Share the film
              </button>
            )}
          </div>
        )}

        {!broadcast && session.status === 'lobby' && (
          <div className="cinema-screen-state is-lobby">
            <span className="cinema-screen-icon">🍿</span>
            <strong>The house is filling up</strong>
            <p>{isHost ? 'Start when everyone has found their seat.' : 'Waiting for the host to start the film.'}</p>
          </div>
        )}

        {needsGesture && !waiting && session.status === 'live' && (
          <button type="button" className="cinema-gesture" onClick={tryPlay}>
            <Icon name="play" size={22} filled /> Enter the film
          </button>
        )}

        {buffering && session.status === 'live' && (
          <div className="cinema-buffering">
            <span className="spinner" /> <span>Holding the reel…</span>
          </div>
        )}

        {(error || (broadcast && media?.error)) && (
          <div className="cinema-screen-error">{error ?? media?.error}</div>
        )}
      </div>

      {!compact && (
        <div className={`cinema-controls ${broadcast ? 'is-broadcast' : ''} ${fullscreen && !controlsVisible ? 'is-hidden' : ''}`} ref={controlsRef}>
          {/* A live broadcast has no timeline to scrub, so the progress row only
              appears for the synchronized player. */}
          {!broadcast && (
            <div className="cinema-progress-row">
              <span className="cinema-time">{formatTime(progress)}</span>
              <input
                className="cinema-seek"
                type="range"
                min={0}
                max={duration || 1}
                step={1}
                value={Math.min(progress, duration || 1)}
                disabled={!isHost || session.status === 'lobby'}
                onChange={(event) => setProgress(Number(event.target.value))}
                onPointerUp={(event) => void seekTo(Number((event.target as HTMLInputElement).value))}
                aria-label="Seek"
              />
              <span className="cinema-time">{formatTime(duration)}</span>
            </div>
          )}

          <div className="cinema-control-row">
            <div className="cinema-control-group">
              {broadcast ? (
                isHost ? (
                  <>
                    <button
                      type="button"
                      className={`cinema-share-button ${hostSharing ? 'is-sharing' : ''}`}
                      onClick={() => void (hostSharing ? media?.stopShare() : media?.startShare())}
                    >
                      <Icon name={hostSharing ? 'x' : 'play'} size={13} filled={!hostSharing} />
                      {hostSharing ? 'Stop sharing' : 'Share screen'}
                    </button>
                    {hostSharing && (
                      <span className="cinema-live is-live">
                        <i /> On air
                      </span>
                    )}
                  </>
                ) : (
                  <span className={`cinema-live ${waiting ? '' : 'is-live'}`}>
                    <i />
                    {waiting ? (media?.phase === 'connecting' ? 'Connecting…' : 'Waiting for the host') : 'Live from the host'}
                  </span>
                )
              ) : isHost ? (
                <>
                  <button type="button" className="cinema-round" onClick={() => void nudge(-10)} aria-label="Back 10 seconds">
                    <span className="cinema-skip">−10</span>
                  </button>
                  <button type="button" className="cinema-play" onClick={() => void togglePlay()} aria-label={session.status === 'live' ? 'Pause for everyone' : 'Resume for everyone'}>
                    {session.status === 'live' ? <span className="cinema-pause">❚❚</span> : <Icon name="play" size={18} filled />}
                  </button>
                  <button type="button" className="cinema-round" onClick={() => void nudge(10)} aria-label="Forward 10 seconds">
                    <span className="cinema-skip">+10</span>
                  </button>
                </>
              ) : (
                <span className={`cinema-sync-pill ${drift === 0 ? 'is-synced' : ''}`}>
                  <i /> {session.status === 'live' ? (Math.abs(drift) > 2 ? 'Resyncing' : 'In sync with host') : session.status === 'paused' ? 'Paused by host' : 'Waiting for host'}
                </span>
              )}
            </div>

            <div className="cinema-control-group">
              {/* The host's own screen is always muted, so the volume slider only
                  helps viewers in a broadcast. */}
              {!(broadcast && isHost) && (
                <div className="cinema-volume">
                  <button type="button" className="cinema-icon" onClick={() => setMuted((value) => !value)} aria-label={muted ? 'Unmute' : 'Mute'}>
                    <Icon name={muted ? 'x' : 'play'} size={15} />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(event) => {
                      setVolume(Number(event.target.value))
                      setMuted(false)
                    }}
                    aria-label="Volume"
                  />
                </div>
              )}
              <label className="cinema-select">
                <span className="sr-only">Quality</span>
                <select value={sourceQuality} onChange={(event) => chooseQuality(event.target.value)}>
                  {qualityOptions.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              {/* Screen-share tracks carry no caption tracks, so CC is sync-only. */}
              {!broadcast && (
                <button type="button" className="cinema-icon" onClick={toggleCaptions} aria-label="Captions" title="Captions">
                  CC
                </button>
              )}
              <button type="button" className={`cinema-icon ${ambience ? 'is-on' : ''}`} onClick={() => setAmbience((value) => !value)} aria-label="Toggle cinema ambience" title="Cinema ambience">
                <Icon name="sparkles" size={14} />
              </button>
              {fullscreen && (
                <button
                  type="button"
                  className={`cinema-icon ${fullscreenChat ? 'is-on' : ''}`}
                  onClick={() => setFullscreenChat((value) => !value)}
                  aria-label={fullscreenChat ? 'Hide chat' : 'Open chat'}
                  title={fullscreenChat ? 'Hide chat' : 'Chat'}
                >
                  <Icon name="message" size={15} />
                </button>
              )}
              <button type="button" className="cinema-icon" onClick={toggleFullscreen} aria-label="Fullscreen" title="Fullscreen">
                <Icon name="arrow" size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {fullscreen && fullscreenChat && (
        <div className="cinema-fullscreen-chat" ref={fullscreenChatRef}>
          <CinemaChat onToggle={() => setFullscreenChat(false)} />
        </div>
      )}
    </div>
  )
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = Math.floor(seconds % 60)
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}` : `${minutes}:${String(rest).padStart(2, '0')}`
}
