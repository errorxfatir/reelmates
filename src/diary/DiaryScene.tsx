import { useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { DiarySettings } from '../lib/types'
import { DiaryBook, PAGE_H, type TurnState } from './DiaryBook'
import { deskTexture, dustTexture, paperTexture } from './textures'

function CameraRig({ open, mobile, calm }: { open: boolean; mobile: boolean; calm: boolean }) {
  const { camera, pointer, size } = useThree()
  const target = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const perspective = camera as THREE.PerspectiveCamera
    const vFov = (perspective.fov * Math.PI) / 180
    // Match the camera to the physical page: the HTML spread and the 3D page
    // must occupy the same slice of the screen or the illusion breaks.
    const spreadHeight = Math.min(size.height * 0.82, 760)
    const pageHeight = mobile ? Math.min(size.height * 0.78, 690) : spreadHeight
    // 0.94 leaves a margin of physical paper and cover visible around the
    // HTML page, so the content sits inside the book instead of hiding it.
    const visibleHeight = open
      ? (PAGE_H / Math.max(0.2, pageHeight / size.height)) * 0.94
      : mobile
        ? 9.4
        : 5.5
    const distance = visibleHeight / (2 * Math.tan(vFov / 2)) + 0.35
    const restY = open ? 0.26 : 0.16
    const drift = calm ? 0 : 1
    camera.position.z = THREE.MathUtils.damp(camera.position.z, distance, 2.8, dt)
    camera.position.y = THREE.MathUtils.damp(camera.position.y, restY - pointer.y * 0.1 * drift, 2.6, dt)
    camera.position.x = THREE.MathUtils.damp(camera.position.x, pointer.x * 0.14 * drift, 2.6, dt)
    target.set(0, open ? 0 : -0.06, 0)
    camera.lookAt(target)
  })
  return null
}

function Dust({ count = 160 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null)
  const positions = useMemo(() => {
    const array = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      array[i * 3] = (Math.random() - 0.5) * 13
      array[i * 3 + 1] = (Math.random() - 0.5) * 7
      array[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1
    }
    return array
  }, [count])
  const sprite = useMemo(() => dustTexture(), [])
  useFrame((state) => {
    if (!ref.current) return
    ref.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.03) * 0.08
    ref.current.position.y = Math.sin(state.clock.elapsedTime * 0.06) * 0.16
  })
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={0.045}
        map={sprite}
        color="#ffd9a8"
        transparent
        opacity={0.4}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  )
}

function Desk() {
  const texture = useMemo(() => {
    const map = deskTexture().clone()
    map.wrapS = THREE.RepeatWrapping
    map.wrapT = THREE.RepeatWrapping
    map.repeat.set(2.5, 2.5)
    map.needsUpdate = true
    return map
  }, [])
  return (
    <group position={[0, -PAGE_H / 2 - 0.42, -0.3]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[34, 26]} />
        <meshStandardMaterial map={texture} roughness={0.84} metalness={0.02} color="#9d8b78" />
      </mesh>

    </group>
  )
}

interface DiarySceneProps {
  settings: DiarySettings
  open: boolean
  mobile: boolean
  calm: boolean
  turnRef: React.RefObject<TurnState>
  onOpen: () => void
  onOpened: () => void
  onClosed: () => void
}

export function DiaryScene(props: DiarySceneProps) {
  return (
    <Canvas
      className="diary-canvas"
      shadows="soft"
      dpr={[1, 1.75]}
      camera={{ position: [0, 0.2, 8.8], fov: 34, near: 0.1, far: 60 }}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping
        gl.toneMappingExposure = 1.05
        gl.outputColorSpace = THREE.SRGBColorSpace
      }}
    >
      <color attach="background" args={['#080605']} />
      <fog attach="fog" args={['#080605', 12, 27]} />
      <ambientLight intensity={0.5} color="#ffd7ad" />
      <hemisphereLight intensity={0.25} color="#ffe0b8" groundColor="#120b06" />
      <spotLight
        position={[4.6, 6.4, 5.4]}
        angle={0.58}
        penumbra={0.92}
        intensity={130}
        distance={24}
        color="#ffd2a1"
        castShadow
        shadow-mapSize-width={1536}
        shadow-mapSize-height={1536}
        shadow-bias={-0.0001}
        shadow-normalBias={0.045}
      />
      <pointLight position={[-4.6, 1.6, 3.4]} intensity={16} color="#5b7397" distance={14} />
      <pointLight position={[0, -2.4, 4.4]} intensity={9} color="#ff9a63" distance={12} />

      <CameraRig open={props.open} mobile={props.mobile} calm={props.calm} />
      <Desk />
      <group position={[0, props.open ? 0 : -0.02, 0]}>
        <DiaryBook {...props} />
      </group>
      <Dust />
    </Canvas>
  )
}
