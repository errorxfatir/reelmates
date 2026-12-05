/**
 * The diary's sound is synthesised with the Web Audio API: short filtered
 * noise bursts and low resonant tones that read as paper, leather and wood.
 * No files to download, and nothing is created until the user interacts, so
 * browser autoplay rules are respected.
 */

type Sound = 'flip' | 'leather' | 'close' | 'slide' | 'tap' | 'pen' | 'stamp' | 'page'

class DiaryAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private enabled = true
  private volume = 0.55
  private lastPen = 0

  configure(input: { enabled: boolean; volume: number }) {
    this.enabled = input.enabled
    this.volume = Math.max(0, Math.min(1, input.volume))
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.05)
    }
  }

  /** Must be called from a real user gesture at least once. */
  unlock() {
    if (typeof window === 'undefined') return
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      this.ctx = new Ctor()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.enabled ? this.volume : 0
      this.master.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  private noiseBuffer(duration: number) {
    const ctx = this.ctx
    if (!ctx) return null
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration))
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1
    return buffer
  }

  private playNoise(input: {
    duration: number
    from: number
    to: number
    gain: number
    type?: BiquadFilterType
    q?: number
    attack?: number
  }) {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master || !this.enabled) return
    const buffer = this.noiseBuffer(input.duration)
    if (!buffer) return
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = input.type ?? 'bandpass'
    filter.Q.value = input.q ?? 0.8
    const now = ctx.currentTime
    filter.frequency.setValueAtTime(input.from, now)
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, input.to), now + input.duration)
    const gain = ctx.createGain()
    const attack = input.attack ?? 0.012
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(input.gain, now + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + input.duration)
    source.connect(filter)
    filter.connect(gain)
    gain.connect(master)
    source.start(now)
    source.stop(now + input.duration + 0.02)
  }

  private tone(input: { from: number; to: number; duration: number; gain: number; type?: OscillatorType }) {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master || !this.enabled) return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const now = ctx.currentTime
    osc.type = input.type ?? 'sine'
    osc.frequency.setValueAtTime(input.from, now)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, input.to), now + input.duration)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(input.gain, now + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + input.duration)
    osc.connect(gain)
    gain.connect(master)
    osc.start(now)
    osc.stop(now + input.duration + 0.03)
  }

  play(kind: Sound) {
    if (!this.enabled) return
    this.unlock()
    if (!this.ctx) return
    switch (kind) {
      case 'flip':
        this.playNoise({ duration: 0.42, from: 2600, to: 700, gain: 0.16, q: 0.6, attack: 0.02 })
        this.playNoise({ duration: 0.18, from: 900, to: 400, gain: 0.07, q: 0.5 })
        break
      case 'page':
        this.playNoise({ duration: 0.24, from: 1800, to: 500, gain: 0.09, q: 0.7 })
        break
      case 'leather':
        this.playNoise({ duration: 0.62, from: 420, to: 160, gain: 0.1, type: 'lowpass', q: 0.4, attack: 0.06 })
        this.tone({ from: 96, to: 58, duration: 0.5, gain: 0.035, type: 'sawtooth' })
        break
      case 'close':
        this.playNoise({ duration: 0.3, from: 700, to: 160, gain: 0.14, type: 'lowpass', q: 0.4 })
        this.tone({ from: 120, to: 60, duration: 0.24, gain: 0.05 })
        break
      case 'slide':
        this.playNoise({ duration: 0.2, from: 1300, to: 900, gain: 0.045, q: 1.4 })
        break
      case 'tap':
        this.playNoise({ duration: 0.08, from: 1600, to: 600, gain: 0.07, q: 1.2 })
        this.tone({ from: 520, to: 300, duration: 0.06, gain: 0.025 })
        break
      case 'stamp':
        this.tone({ from: 180, to: 90, duration: 0.16, gain: 0.07 })
        this.playNoise({ duration: 0.09, from: 900, to: 300, gain: 0.09, type: 'lowpass' })
        break
      case 'pen': {
        const now = performance.now()
        if (now - this.lastPen < 70) return
        this.lastPen = now
        this.playNoise({ duration: 0.05, from: 3200, to: 2200, gain: 0.018, q: 2 })
        break
      }
    }
  }
}

export const diaryAudio = new DiaryAudio()
