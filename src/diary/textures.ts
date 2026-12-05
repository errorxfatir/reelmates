import * as THREE from 'three'
import type { DiaryLeather, DiaryPaper, DiarySettings } from '../lib/types'

/**
 * Every texture in the diary is drawn into an offscreen canvas at runtime.
 * Nothing has to be downloaded, which keeps the immersive scene instant on a
 * slow connection and lets the leather / paper react to personalisation.
 */

const cache = new Map<string, THREE.Texture>()

function canvasTexture(key: string, width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const hit = cache.get(key)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable')
  draw(ctx)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  cache.set(key, texture)
  return texture
}

export const LEATHER: Record<DiaryLeather, { base: string; dark: string; light: string; edge: string }> = {
  brown: { base: '#553722', dark: '#301c11', light: '#8a5c39', edge: '#2a180e' },
  black: { base: '#2a2724', dark: '#131110', light: '#4a443f', edge: '#0d0c0b' },
  burgundy: { base: '#4a1c26', dark: '#280d14', light: '#7c3542', edge: '#220a10' },
  green: { base: '#2c3a2b', dark: '#162015', light: '#4d6047', edge: '#121a11' },
}

export const RIBBON: Record<string, string> = {
  crimson: '#8f1d24',
  gold: '#b08a3e',
  emerald: '#1f5a45',
  navy: '#1f3557',
}

export const PAPER: Record<DiaryPaper, { base: string; edge: string; line: string }> = {
  cream: { base: '#f2e6cb', edge: '#d9c8a4', line: 'rgba(122, 98, 66, 0.18)' },
  ivory: { base: '#f6efdd', edge: '#ddd1b5', line: 'rgba(120, 104, 78, 0.15)' },
  aged: { base: '#e8d8b8', edge: '#cbb68e', line: 'rgba(104, 78, 48, 0.22)' },
}

function noise(ctx: CanvasRenderingContext2D, width: number, height: number, alpha: number, count: number) {
  for (let i = 0; i < count; i += 1) {
    const x = Math.random() * width
    const y = Math.random() * height
    const size = Math.random() * 1.6 + 0.3
    const shade = Math.random() > 0.5 ? 255 : 0
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * alpha})`
    ctx.fillRect(x, y, size, size)
  }
}

export function leatherTexture(color: DiaryLeather) {
  const palette = LEATHER[color] ?? LEATHER.brown
  return canvasTexture(`leather:${color}`, 1024, 1024, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 1024, 1024)
    gradient.addColorStop(0, palette.light)
    gradient.addColorStop(0.45, palette.base)
    gradient.addColorStop(1, palette.dark)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 1024, 1024)

    // Pebbled leather grain.
    for (let i = 0; i < 2400; i += 1) {
      const x = Math.random() * 1024
      const y = Math.random() * 1024
      const r = Math.random() * 5 + 1
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,235,210,0.035)' : 'rgba(0,0,0,0.06)'
      ctx.fill()
    }

    // Long creases.
    ctx.lineCap = 'round'
    for (let i = 0; i < 34; i += 1) {
      const x = Math.random() * 1024
      const y = Math.random() * 1024
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x + Math.random() * 160 - 80, y + Math.random() * 80, x + Math.random() * 240 - 120, y + Math.random() * 120, x + Math.random() * 320 - 160, y + Math.random() * 160 - 80)
      ctx.strokeStyle = `rgba(0,0,0,${Math.random() * 0.12 + 0.03})`
      ctx.lineWidth = Math.random() * 2.4 + 0.4
      ctx.stroke()
    }
    noise(ctx, 1024, 1024, 0.12, 9000)

    const vignette = ctx.createRadialGradient(512, 512, 180, 512, 512, 760)
    vignette.addColorStop(0, 'rgba(0,0,0,0)')
    vignette.addColorStop(1, 'rgba(0,0,0,0.42)')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, 1024, 1024)
  })
}

export function paperTexture(tone: DiaryPaper, variant = 0) {
  const palette = PAPER[tone] ?? PAPER.cream
  return canvasTexture(`paper:${tone}:${variant}`, 512, 512, (ctx) => {
    ctx.fillStyle = palette.base
    ctx.fillRect(0, 0, 512, 512)
    // Fibres and age spots.
    for (let i = 0; i < 220; i += 1) {
      const x = Math.random() * 512
      const y = Math.random() * 512
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + Math.random() * 26 - 13, y + Math.random() * 4 - 2)
      ctx.strokeStyle = `rgba(120,96,64,${Math.random() * 0.09})`
      ctx.lineWidth = 0.6
      ctx.stroke()
    }
    for (let i = 0; i < 12; i += 1) {
      const x = Math.random() * 512
      const y = Math.random() * 512
      const r = Math.random() * 40 + 10
      const stain = ctx.createRadialGradient(x, y, 0, x, y, r)
      stain.addColorStop(0, 'rgba(160,124,74,0.05)')
      stain.addColorStop(1, 'rgba(160,124,74,0)')
      ctx.fillStyle = stain
      ctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
    noise(ctx, 512, 512, 0.08, 5200)
    const edge = ctx.createLinearGradient(0, 0, 0, 512)
    edge.addColorStop(0, 'rgba(88,64,38,0.12)')
    edge.addColorStop(0.12, 'rgba(88,64,38,0)')
    edge.addColorStop(0.88, 'rgba(88,64,38,0)')
    edge.addColorStop(1, 'rgba(88,64,38,0.16)')
    ctx.fillStyle = edge
    ctx.fillRect(0, 0, 512, 512)
  })
}

export function pageEdgeTexture(tone: DiaryPaper) {
  const palette = PAPER[tone] ?? PAPER.cream
  return canvasTexture(`edge:${tone}`, 64, 512, (ctx) => {
    ctx.fillStyle = palette.base
    ctx.fillRect(0, 0, 64, 512)
    for (let y = 0; y < 512; y += 3) {
      ctx.fillStyle = `rgba(90,70,44,${0.1 + Math.random() * 0.16})`
      ctx.fillRect(0, y, 64, 1)
    }
    ctx.fillStyle = 'rgba(70,50,30,0.2)'
    ctx.fillRect(0, 0, 4, 512)
    ctx.fillRect(60, 0, 4, 512)
  })
}

function reel(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color: string) {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = radius * 0.09
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, radius * 0.22, 0, Math.PI * 2)
  ctx.stroke()
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2
    ctx.beginPath()
    ctx.arc(cx + Math.cos(angle) * radius * 0.62, cy + Math.sin(angle) * radius * 0.62, radius * 0.17, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

export function coverTexture(settings: DiarySettings) {
  const key = `cover:${settings.leather}:${settings.coverTitle}:${settings.inscription}`
  return canvasTexture(key, 1200, 900, (ctx) => {
    const palette = LEATHER[settings.leather] ?? LEATHER.brown
    const gradient = ctx.createLinearGradient(0, 0, 1200, 900)
    gradient.addColorStop(0, palette.light)
    gradient.addColorStop(0.5, palette.base)
    gradient.addColorStop(1, palette.dark)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 1200, 900)

    for (let i = 0; i < 2200; i += 1) {
      const x = Math.random() * 1200
      const y = Math.random() * 900
      const r = Math.random() * 4.5 + 0.6
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,236,210,0.035)' : 'rgba(0,0,0,0.055)'
      ctx.fill()
    }
    noise(ctx, 1200, 900, 0.1, 9000)

    // Tooled border and stitching.
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'
    ctx.lineWidth = 5
    ctx.strokeRect(36, 36, 1200 - 72, 900 - 72)
    ctx.strokeStyle = 'rgba(228,203,160,0.28)'
    ctx.lineWidth = 2
    ctx.strokeRect(46, 46, 1200 - 92, 900 - 92)
    ctx.setLineDash([9, 11])
    ctx.strokeStyle = 'rgba(232,214,176,0.5)'
    ctx.lineWidth = 3
    ctx.strokeRect(63, 63, 1200 - 126, 900 - 126)
    ctx.setLineDash([])

    const gold = '#d8bd8a'
    const shadow = 'rgba(0,0,0,0.6)'
    ctx.textAlign = 'center'

    // Embossed title (shadow pass, light pass, then face).
    const title = (settings.coverTitle || 'My Movie Diary').slice(0, 48)
    const titleSize = title.length > 24 ? 62 : 78
    ctx.font = `600 ${titleSize}px Georgia, "Times New Roman", serif`
    ctx.fillStyle = shadow
    ctx.fillText(title.toUpperCase(), 604, 384)
    ctx.fillStyle = 'rgba(255,242,214,0.22)'
    ctx.fillText(title.toUpperCase(), 600, 378)
    ctx.fillStyle = gold
    ctx.fillText(title.toUpperCase(), 601, 380)

    // Inscription in a hand that matches the pages.
    const inscription = (settings.inscription || '').slice(0, 80)
    if (inscription) {
      ctx.font = 'italic 44px Caveat, cursive'
      ctx.fillStyle = 'rgba(238,219,181,0.82)'
      ctx.fillText(`“${inscription}”`, 601, 462)
    }

    ctx.strokeStyle = 'rgba(216,189,138,0.4)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(430, 500)
    ctx.lineTo(770, 500)
    ctx.stroke()

    reel(ctx, 601, 640, 92, 'rgba(216,189,138,0.86)')
    ctx.font = '500 30px Georgia, serif'
    ctx.fillStyle = 'rgba(216,189,138,0.72)'
    ctx.fillText('REELMATES', 601, 790)

    const vignette = ctx.createRadialGradient(600, 450, 220, 600, 450, 780)
    vignette.addColorStop(0, 'rgba(0,0,0,0)')
    vignette.addColorStop(1, 'rgba(0,0,0,0.35)')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, 1200, 900)
  })
}

export function deskTexture() {
  return canvasTexture('desk', 1024, 1024, (ctx) => {
    ctx.fillStyle = '#17110c'
    ctx.fillRect(0, 0, 1024, 1024)
    for (let i = 0; i < 140; i += 1) {
      const y = Math.random() * 1024
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(300, y + Math.random() * 26 - 13, 700, y + Math.random() * 26 - 13, 1024, y)
      ctx.strokeStyle = `rgba(${90 + Math.random() * 50},${58 + Math.random() * 26},${32 + Math.random() * 18},${Math.random() * 0.16})`
      ctx.lineWidth = Math.random() * 2.6 + 0.4
      ctx.stroke()
    }
    for (let i = 0; i < 7; i += 1) {
      ctx.fillStyle = 'rgba(6,4,3,0.45)'
      ctx.fillRect(0, i * 146, 1024, 3)
    }
    noise(ctx, 1024, 1024, 0.12, 7000)
  })
}

export function dustTexture() {
  return canvasTexture('dust', 32, 32, (ctx) => {
    const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16)
    gradient.addColorStop(0, 'rgba(255,232,196,0.9)')
    gradient.addColorStop(1, 'rgba(255,232,196,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 32, 32)
  })
}

export const PALETTE_NAMES: Record<DiaryLeather, string> = {
  brown: 'Classic brown',
  black: 'Midnight black',
  burgundy: 'Vintage burgundy',
  green: 'Forest green',
}

export const RIBBON_NAMES: Record<string, string> = {
  crimson: 'Crimson',
  gold: 'Antique gold',
  emerald: 'Emerald',
  navy: 'Midnight navy',
}
