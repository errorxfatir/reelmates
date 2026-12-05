import { useEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import type { DiarySettings } from '../lib/types'
import type { TurnDirection } from './model'
import { RIBBON, coverTexture, leatherTexture, pageEdgeTexture, paperTexture } from './textures'

export const PAGE_W = 2.9
export const PAGE_H = 4.05
const TURN_SEGMENTS_X = 44
const TURN_SEGMENTS_Y = 22

export interface TurnState {
  active: boolean
  progress: number
  dir: TurnDirection
  dragging: boolean
}

interface DiaryBookProps {
  settings: DiarySettings
  open: boolean
  mobile: boolean
  calm: boolean
  turnRef: React.RefObject<TurnState>
  onOpen: () => void
  onOpened: () => void
  onClosed: () => void
}

export function DiaryBook({ settings, open, mobile, calm, turnRef, onOpen, onOpened, onClosed }: DiaryBookProps) {
  const bookRef = useRef<THREE.Group>(null)
  const coverRef = useRef<THREE.Group>(null)
  const ribbonRef = useRef<THREE.Mesh>(null)
  const ribbonMarkerRef = useRef<THREE.Mesh>(null)
  const turnMeshRef = useRef<THREE.Mesh>(null)
  const turnShadowRef = useRef<THREE.Mesh>(null)
  const turnShadowMaterial = useRef<THREE.MeshBasicMaterial>(null)
  const turnGeometryRef = useRef<THREE.BufferGeometry | null>(null)
  const baseRef = useRef<Float32Array | null>(null)
  const angle = useRef(0)
  const openedOnce = useRef(false)
  const closedOnce = useRef(false)

  const materials = useMemo(() => {
    const leatherMap = leatherTexture(settings.leather)
    const leather = new THREE.MeshStandardMaterial({
      map: leatherMap,
      bumpMap: leatherMap,
      bumpScale: 0.012,
      roughness: 0.78,
      metalness: 0.05,
    })
    const edge = new THREE.MeshStandardMaterial({ map: pageEdgeTexture(settings.paper), roughness: 0.92 })
    // Paper is deliberately unlit: warm and even, with no shadow acne or
    // texture moiré while a page is lifting over another page.
    const paper = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#eddfc1'),
      side: THREE.DoubleSide,
    })
    const paperSide = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e7d8b8'),
      side: THREE.DoubleSide,
    })
    const coverFace = new THREE.MeshStandardMaterial({
      map: coverTexture(settings),
      roughness: 0.64,
      metalness: 0.06,
    })
    const ribbon = new THREE.MeshStandardMaterial({
      color: new THREE.Color(RIBBON[settings.ribbon] ?? RIBBON.crimson),
      emissive: new THREE.Color(RIBBON[settings.ribbon] ?? RIBBON.crimson),
      emissiveIntensity: 0.18,
      roughness: 0.6,
      metalness: 0.03,
      side: THREE.DoubleSide,
    })
    const endpaper = new THREE.MeshStandardMaterial({
      map: paperTexture(settings.paper, 3),
      roughness: 0.94,
      color: new THREE.Color('#d9c39b'),
    })
    return { leather, edge, paper, paperSide, coverFace, ribbon, endpaper }
  }, [settings])

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((material) => material.dispose())
    }
  }, [materials])

  const turnGeometry = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(PAGE_W, PAGE_H, TURN_SEGMENTS_X, TURN_SEGMENTS_Y)
    geometry.translate(PAGE_W / 2, 0, 0)
    const position = geometry.attributes.position as THREE.BufferAttribute
    baseRef.current = Float32Array.from(position.array as Float32Array)
    turnGeometryRef.current = geometry
    return geometry
  }, [])

  useEffect(() => {
    return () => turnGeometry.dispose()
  }, [turnGeometry])

  const hingeX = mobile ? -0.07 : -PAGE_W - 0.07
  const coverCenter = mobile ? PAGE_W / 2 + 0.04 : PAGE_W + 0.09
  const coverWidth = mobile ? PAGE_W + 0.16 : PAGE_W * 2 + 0.18
  const stackCenter = mobile ? PAGE_W / 2 : 0
  const stackWidth = mobile ? PAGE_W : PAGE_W * 2

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const target = open ? -Math.PI * 0.96 : 0
    angle.current = THREE.MathUtils.damp(angle.current, target, open ? 2.4 : 3.4, dt)
    if (coverRef.current) {
      coverRef.current.rotation.y = angle.current
      coverRef.current.position.z = Math.sin(Math.abs(angle.current)) * 0.035
      coverRef.current.position.x = hingeX + Math.sin(Math.abs(angle.current)) * 0.014
    }
    if (open && !openedOnce.current && angle.current < -Math.PI * 0.9) {
      openedOnce.current = true
      onOpened()
    }
    if (!open && openedOnce.current && angle.current > -0.03) {
      openedOnce.current = false
      closedOnce.current = true
      onClosed()
    }

    if (bookRef.current) {
      const pointer = state.pointer
      const parallax = calm ? 0 : mobile ? 0.35 : 1
      const targetY = 0.015 + pointer.x * 0.055 * parallax
      const targetX = -0.01 - pointer.y * 0.035 * parallax
      bookRef.current.rotation.y = THREE.MathUtils.damp(bookRef.current.rotation.y, targetY, 2.4, dt)
      bookRef.current.rotation.x = THREE.MathUtils.damp(bookRef.current.rotation.x, targetX, 2.4, dt)
    }

    if (ribbonRef.current) {
      const lift = THREE.MathUtils.clamp(Math.abs(angle.current) / (Math.PI * 0.96), 0, 1)
      ribbonRef.current.visible = lift > 0.22
      ribbonRef.current.position.z = 0.024
      ribbonRef.current.rotation.x = -0.02 - Math.sin(lift * Math.PI) * 0.1
      ribbonRef.current.rotation.z = 0.015 + Math.sin(state.clock.elapsedTime * 0.7) * 0.006
    }
    if (ribbonMarkerRef.current) {
      ribbonMarkerRef.current.visible = Math.abs(angle.current) < 0.5
    }

    const turn = turnRef.current
    const mesh = turnMeshRef.current
    if (!mesh || !turnGeometryRef.current || !baseRef.current) return
    const progress = turn.active ? Math.max(0.0001, Math.min(1, turn.progress)) : 0
    mesh.visible = turn.active && progress > 0.001
    if (turnShadowRef.current && turnShadowMaterial.current) {
      turnShadowRef.current.visible = mesh.visible
      turnShadowRef.current.position.x = mobile ? PAGE_W / 2 : turn.dir === 'prev' ? -PAGE_W / 2 : PAGE_W / 2
      turnShadowMaterial.current.opacity = Math.sin(progress * Math.PI) * 0.22
    }
    if (!mesh.visible) return
    mesh.scale.x = turn.dir === 'prev' ? -1 : 1
    const geometry = turnGeometryRef.current
    const position = geometry.attributes.position as THREE.BufferAttribute
    const base = baseRef.current
    for (let i = 0; i < position.count; i += 1) {
      const x0 = base[i * 3]
      const y0 = base[i * 3 + 1]
      const u = Math.max(0, Math.min(1, x0 / PAGE_W))
      const theta = progress * Math.PI
      const curl = Math.sin(u * Math.PI) * Math.sin(progress * Math.PI)
      const x = x0 * Math.cos(theta)
      const z = x0 * Math.sin(theta) * 0.92 + curl * 0.36
      const y = y0 + curl * 0.2
      position.setXYZ(i, x, y, z)
    }
    position.needsUpdate = true
    geometry.computeVertexNormals()
    mesh.position.z = 0.03
  })

  const handleCoverClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    if (!open) onOpen()
  }

  return (
    <group ref={bookRef} position={mobile && open ? [-PAGE_W / 2, 0, 0] : [0, 0, 0]}>
      {/* Back cover and page block */}
      <RoundedBox args={[stackWidth + 0.18, PAGE_H + 0.18, 0.09]} radius={0.03} smoothness={3} position={[stackCenter, 0, -0.145]} castShadow receiveShadow material={materials.leather} />
      <mesh position={[stackCenter, 0, -0.045]} castShadow receiveShadow>
        <boxGeometry args={[stackWidth, PAGE_H, 0.15]} />
        <meshStandardMaterial attach="material-0" map={materials.edge.map} roughness={0.92} />
        <meshStandardMaterial attach="material-1" map={materials.edge.map} roughness={0.92} />
        <meshStandardMaterial attach="material-2" map={materials.edge.map} roughness={0.92} />
        <meshStandardMaterial attach="material-3" map={materials.edge.map} roughness={0.92} />
        <meshStandardMaterial attach="material-4" map={materials.paper.map} roughness={0.96} />
        <meshStandardMaterial attach="material-5" map={materials.paper.map} roughness={0.96} />
      </mesh>

      {/* Inner pages */}
      <mesh position={[PAGE_W / 2 + 0.015, 0, 0.018]} receiveShadow material={materials.paper}>
        <planeGeometry args={[PAGE_W, PAGE_H]} />
      </mesh>
      {!mobile && (
        <mesh position={[-PAGE_W / 2 - 0.015, 0, 0.018]} receiveShadow material={materials.paperSide}>
          <planeGeometry args={[PAGE_W, PAGE_H]} />
        </mesh>
      )}

      {/* Slight lift of the open pages near the spine */}
      <mesh position={[mobile ? 0.12 : 0, 0, 0.021]} rotation={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[0.24, PAGE_H]} />
        <meshStandardMaterial color="#3a2a18" transparent opacity={0.16} roughness={1} />
      </mesh>

      {/* Spine */}
      <RoundedBox args={[0.16, PAGE_H + 0.2, 0.36]} radius={0.04} smoothness={4} position={[mobile ? -0.1 : -PAGE_W - 0.11, 0, -0.02]} castShadow receiveShadow material={materials.leather} />

      {/* Ribbon bookmark: a small marker on the closed cover, a long tail once open */}
      <mesh ref={ribbonMarkerRef} position={[PAGE_W * 0.7, PAGE_H / 2 - 0.06, 0.121]} castShadow material={materials.ribbon}>
        <planeGeometry args={[0.13, 0.62]} />
      </mesh>
      <mesh ref={ribbonRef} position={[PAGE_W + 0.055, -0.2, 0.02]} visible={false} castShadow material={materials.ribbon}>
        <planeGeometry args={[0.1, PAGE_H + 0.55]} />
      </mesh>

      {/* Turning sheet */}
      <mesh ref={turnShadowRef} position={[PAGE_W / 2, 0, 0.023]} visible={false}>
        <planeGeometry args={[PAGE_W, PAGE_H]} />
        <meshBasicMaterial ref={turnShadowMaterial} color="#2a1c0e" transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh ref={turnMeshRef} geometry={turnGeometry} visible={false}>
        <meshBasicMaterial color="#ddcbaa" side={THREE.DoubleSide} />
      </mesh>

      {/* Front cover, hinged on the spine */}
      <group ref={coverRef} position={[hingeX, 0, 0.06]} onPointerDown={handleCoverClick}>
        <RoundedBox args={[coverWidth, PAGE_H + 0.18, 0.085]} radius={0.03} smoothness={3} position={[coverCenter, 0, 0]} castShadow receiveShadow material={materials.leather} />
        <mesh position={[coverCenter, 0, 0.046]} material={materials.coverFace} castShadow>
          <planeGeometry args={[coverWidth - 0.16, PAGE_H + 0.02]} />
        </mesh>
        {/* Cover turn-in highlights */}
        <mesh position={[coverCenter, 0, -0.047]} material={materials.endpaper}>
          <planeGeometry args={[coverWidth - 0.18, PAGE_H]} />
        </mesh>
      </group>
    </group>
  )
}
