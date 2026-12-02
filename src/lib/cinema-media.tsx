import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LocalTrackPublication, RemoteTrack, RemoteTrackPublication, Room, RoomEvent as RoomEventType } from 'livekit-client'
import { api } from './api'
import { useCinema } from './cinema-context'

export type BroadcastPhase = 'off' | 'connecting' | 'ready' | 'live' | 'error'
export type BroadcastQuality = 'auto' | 'high' | 'medium' | 'low'
export type MediaQuality = 'excellent' | 'good' | 'weak' | 'unknown'

export interface CinemaMediaValue {
  phase: BroadcastPhase
  error: string | null
  sharing: boolean
  remoteVideo: MediaStreamTrack | null
  localVideo: MediaStreamTrack | null
  remoteAudio: MediaStreamTrack | null
  quality: BroadcastQuality
  setQuality: (quality: BroadcastQuality) => void
  mediaQuality: MediaQuality
  startShare: () => Promise<void>
  stopShare: () => Promise<void>
}

const CinemaMediaContext = createContext<CinemaMediaValue | null>(null)

export function useCinemaMedia() {
  return useContext(CinemaMediaContext)
}

function trackStream(track: { mediaStreamTrack?: MediaStreamTrack } | null | undefined) {
  return track?.mediaStreamTrack ?? null
}

export function CinemaMediaProvider({ children }: { children: ReactNode }) {
  const { session, livekit } = useCinema()
  const [phase, setPhase] = useState<BroadcastPhase>('off')
  const [error, setError] = useState<string | null>(null)
  const [sharing, setSharing] = useState(false)
  const [remoteVideo, setRemoteVideo] = useState<MediaStreamTrack | null>(null)
  const [localVideo, setLocalVideo] = useState<MediaStreamTrack | null>(null)
  const [remoteAudio, setRemoteAudio] = useState<MediaStreamTrack | null>(null)
  const [quality, setQualityState] = useState<BroadcastQuality>('auto')
  const [mediaQuality, setMediaQuality] = useState<MediaQuality>('unknown')
  const roomRef = useRef<Room | null>(null)
  const publicationRef = useRef<RemoteTrackPublication | null>(null)
  const active = session?.mode === 'broadcast' && session.status !== 'ended' && livekit

  useEffect(() => {
    if (!active || !session) {
      setPhase('off')
      return
    }
    let cancelled = false
    let room: Room | null = null
    setPhase('connecting')
    setError(null)
    ;(async () => {
      try {
        const [{ Room: LiveKitRoom, RoomEvent, Track, VideoQuality }, token] = await Promise.all([
          import('livekit-client'),
          api.cinemaToken(session.club_id),
        ])
        if (cancelled) return
        room = new LiveKitRoom({ adaptiveStream: true, dynacast: true, disconnectOnPageLeave: false })
        roomRef.current = room
        room
          .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, publication: RemoteTrackPublication) => {
            if (track.kind === Track.Kind.Video) {
              publicationRef.current = publication
              setRemoteVideo(trackStream(track))
              if (quality === 'auto') publication.setVideoQuality(VideoQuality.HIGH)
            }
            if (track.kind === Track.Kind.Audio) setRemoteAudio(trackStream(track))
          })
          .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
            if (track.kind === Track.Kind.Video) setRemoteVideo(null)
            if (track.kind === Track.Kind.Audio) setRemoteAudio(null)
          })
          .on(RoomEvent.LocalTrackPublished, (publication: LocalTrackPublication) => {
            if (publication.source === Track.Source.ScreenShare && publication.videoTrack) {
              setLocalVideo(trackStream(publication.videoTrack))
              setSharing(true)
              setPhase('live')
            }
          })
          .on(RoomEvent.LocalTrackUnpublished, () => {
            setLocalVideo(null)
            setSharing(false)
            setPhase('ready')
          })
          .on(RoomEvent.ConnectionQualityChanged, (next: string) => {
            setMediaQuality(next === 'excellent' ? 'excellent' : next === 'good' ? 'good' : next === 'poor' ? 'weak' : 'unknown')
          })
          .on(RoomEvent.Reconnecting, () => setPhase('connecting'))
          .on(RoomEvent.Reconnected, () => setPhase((current) => (current === 'live' ? 'live' : 'ready')))
          .on(RoomEvent.Disconnected, () => {
            if (!cancelled) {
              setPhase('error')
              setError('The broadcast connection closed. The cinema will retry when you return.')
            }
          })
        await room.connect(token.url, token.token)
        if (cancelled) {
          await room.disconnect()
          return
        }
        setPhase(token.isHost && room.localParticipant.isScreenShareEnabled ? 'live' : 'ready')
        setMediaQuality('good')
      } catch (problem) {
        if (!cancelled) {
          setPhase('error')
          setError(problem instanceof Error ? problem.message : 'Could not connect the broadcast.')
        }
      }
    })()
    return () => {
      cancelled = true
      setRemoteVideo(null)
      setLocalVideo(null)
      setRemoteAudio(null)
      setSharing(false)
      roomRef.current = null
      publicationRef.current = null
      if (room) void room.disconnect()
    }
    // Quality is applied deliberately, not a reconnect trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, session?.club_id, session?.host.id, livekit])

  const startShare = useCallback(async () => {
    const room = roomRef.current
    if (!room) return
    setError(null)
    try {
      await room.localParticipant.setScreenShareEnabled(true, { audio: true })
      setSharing(true)
      setPhase('live')
    } catch (problem) {
      setPhase('ready')
      setError(problem instanceof Error ? problem.message : 'Screen sharing was cancelled.')
    }
  }, [])

  const stopShare = useCallback(async () => {
    const room = roomRef.current
    if (!room) return
    try {
      await room.localParticipant.setScreenShareEnabled(false)
    } finally {
      setSharing(false)
      setLocalVideo(null)
      setPhase('ready')
    }
  }, [])

  const setQuality = useCallback((next: BroadcastQuality) => {
    setQualityState(next)
    const publication = publicationRef.current
    if (!publication) return
    import('livekit-client')
      .then(({ VideoQuality }) => {
        publication.setVideoQuality(next === 'high' ? VideoQuality.HIGH : next === 'medium' ? VideoQuality.MEDIUM : next === 'low' ? VideoQuality.LOW : VideoQuality.HIGH)
      })
      .catch(() => undefined)
  }, [])

  const value = useMemo<CinemaMediaValue>(
    () => ({
      phase,
      error,
      sharing,
      remoteVideo,
      localVideo,
      remoteAudio,
      quality,
      setQuality,
      mediaQuality,
      startShare,
      stopShare,
    }),
    [phase, error, sharing, remoteVideo, localVideo, remoteAudio, quality, setQuality, mediaQuality, startShare, stopShare],
  )

  return <CinemaMediaContext.Provider value={value}>{children}</CinemaMediaContext.Provider>
}
