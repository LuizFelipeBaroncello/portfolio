import { memo, useMemo } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createRandom, getPaintingTexture, getRugTexture } from './textures'

/*
 * Positions are in meters from the room center: +x = east, +z = south.
 * Bed against the west wall, desk against the north wall.
 */
const BED = { x: -1.88, z: 0.6, length: 2.1, width: 1.7 }
const NIGHTSTANDS = [
  { x: -2.68, z: -0.62 },
  { x: -2.68, z: 1.82 }
]
const DESK = { x: 1.3, z: -2.48, width: 1.6, depth: 0.65 }
const PLANTS = [
  { x: -2.45, z: -2.4, scale: 1.1, seed: 3 },
  { x: -2.5, z: 2.55, scale: 0.9, seed: 9 }
]
const RUG = { x: -0.55, z: 0.6, width: 3.1, depth: 2.7 }

/** Painting hung over the headboard (west wall), used to test for windows. */
export const PAINTING = { z: BED.z, y: 1.95, width: 1.5, height: 0.94 }

export const FURNITURE_FOOTPRINTS = [
  { x: BED.x, z: BED.z, w: BED.length, d: BED.width },
  ...NIGHTSTANDS.map((n) => ({ ...n, w: 0.46, d: 0.5 })),
  { x: DESK.x - 0.6, z: DESK.z, w: 0.36, d: 0.6 },
  { x: DESK.x + 0.6, z: DESK.z, w: 0.36, d: 0.6 },
  { x: DESK.x, z: -1.75, w: 0.4, d: 0.4 },
  ...PLANTS.map((p) => ({ x: p.x, z: p.z, w: 0.3, d: 0.3 }))
]

function Box({ size, position, rotation, radius = 0.01, color, roughness = 0.7, metalness = 0 }) {
  const [w, h, d] = size
  const geometry = useMemo(() => new RoundedBoxGeometry(w, h, d, 3, radius), [w, h, d, radius])
  return (
    <mesh geometry={geometry} position={position} rotation={rotation} castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} />
    </mesh>
  )
}

/** Bedding draped over the mattress: flat on top, falling with folds at the sides. */
function Drape({ x0, x1, top, halfWidth, overhang, foot = false, color, folds = 1 }) {
  const geometry = useMemo(() => {
    const nu = 60
    const nv = 90
    const r = 0.07 // rounding of the mattress edge
    const lengthU = x1 - x0 + (foot ? overhang : 0)
    // Maps distance past an edge to [outward, downward] displacement
    const fall = (d) => {
      if (d <= 0) return [d, 0]
      const arc = (r * Math.PI) / 2
      if (d < arc) return [r * Math.sin(d / r), r * (1 - Math.cos(d / r))]
      return [r, r + d - arc]
    }
    const pos = []
    const index = []
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const u = (i / nu) * lengthU
        const v = (j / nv - 0.5) * 2 * (halfWidth + overhang)
        const [outV, downV] = fall(Math.abs(v) - halfWidth + r)
        const [outU, downU] = foot ? fall(u - (x1 - x0) + r) : [u - (x1 - x0) + r, 0]
        const down = Math.max(downU, downV)
        const wrinkle =
          Math.sin(u * 7 + v * 3.1) * 0.006 +
          Math.sin(u * 3.3 - v * 6.7 + 1.3) * 0.008 +
          Math.sin(u * 13 + Math.sin(v * 5) * 2) * 0.003
        const hang = Math.min(1, down / 0.3) * 0.022 * folds
        const x = x1 - r + outU + (downU > 0 ? Math.sin(v * 17) * hang : 0)
        const z = Math.sign(v) * (halfWidth - r + outV + (downV > 0 ? Math.sin(u * 19) * hang : 0))
        pos.push(x, top - down + wrinkle * (down > 0.05 ? 0.3 : 1), z)
        if (i < nu && j < nv) {
          const a = i * (nv + 1) + j
          index.push(a, a + 1, a + nv + 1, a + 1, a + nv + 2, a + nv + 1)
        }
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setIndex(index)
    geo.computeVertexNormals()
    return geo
  }, [x0, x1, top, halfWidth, overhang, foot, folds])

  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={1} side={THREE.DoubleSide} />
    </mesh>
  )
}

function Pillow({ position, rotation, size, color }) {
  const [w, h, d] = size
  const geometry = useMemo(() => {
    // Squashed sphere with squared-off outline and pinched corners
    const geo = new THREE.SphereGeometry(1, 40, 28)
    const pos = geo.attributes.position
    const sq = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.45)
    for (let i = 0; i < pos.count; i++) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)]
      const flat = Math.hypot(x, z) || 1
      const k = sq(flat)
      pos.setXYZ(i, (sq(x / flat) * k * w) / 2, (y * h) / 2, (sq(z / flat) * k * d) / 2)
    }
    geo.computeVertexNormals()
    return geo
  }, [w, h, d])
  return (
    <mesh geometry={geometry} position={position} rotation={rotation} castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={0.95} />
    </mesh>
  )
}

function Bed() {
  const hw = BED.width / 2
  const hl = BED.length / 2
  return (
    <group position={[BED.x, 0, BED.z]}>
      <Box size={[0.1, 1.1, BED.width + 0.12]} position={[-hl, 0.6, 0]} radius={0.04} color="#4c4a5e" roughness={0.9} />
      <Box size={[BED.length, 0.24, BED.width]} position={[0, 0.22, 0]} radius={0.03} color="#4c4a5e" roughness={0.9} />
      {[-1, 1].map((sz) =>
        [-0.9, 0.95].map((x) => (
          <Box key={`${sz}${x}`} size={[0.06, 0.12, 0.06]} position={[x, 0.06, sz * (hw - 0.08)]} color="#3a2a1e" />
        ))
      )}
      <Box size={[BED.length - 0.06, 0.24, BED.width - 0.04]} position={[0.02, 0.44, 0]} radius={0.08} color="#f1eee8" roughness={0.95} />

      <Drape x0={-0.42} x1={hl + 0.06} top={0.605} halfWidth={hw + 0.05} overhang={0.34} foot color="#8d7370" />
      {/* Folded top edge of the duvet and the throw at the foot of the bed */}
      <Drape x0={-0.44} x1={-0.12} top={0.64} halfWidth={hw + 0.065} overhang={0.3} color="#a48a86" folds={0.8} />
      <Drape x0={0.3} x1={0.78} top={0.635} halfWidth={hw + 0.07} overhang={0.4} color="#3f4558" folds={1.4} />

      {[-0.41, 0.41].map((z) => (
        <group key={z}>
          <Pillow position={[-0.84, 0.76, z]} rotation={[0, 0, -1.05]} size={[0.5, 0.2, 0.74]} color="#f7f4ee" />
          <Pillow position={[-0.64, 0.74, z * 0.92]} rotation={[0, z * 0.3, -0.95]} size={[0.42, 0.18, 0.52]} color="#5f7183" />
        </group>
      ))}
    </group>
  )
}

function Nightstand({ x, z }) {
  const metal = { color: '#34343c', roughness: 0.5, metalness: 0.2 }
  return (
    <group position={[x, 0, z]}>
      <Box size={[0.46, 0.03, 0.5]} position={[0, 0.54, 0]} {...metal} />
      <Box size={[0.42, 0.18, 0.46]} position={[0, 0.29, 0]} {...metal} />
      <Box size={[0.015, 0.14, 0.4]} position={[0.212, 0.29, 0]} color="#44444e" roughness={0.5} />
      <Box size={[0.02, 0.015, 0.12]} position={[0.226, 0.32, 0]} color="#b08d57" metalness={0.8} roughness={0.3} />
      {[-0.2, 0.2].map((lx) =>
        [-0.22, 0.22].map((lz) => (
          <Box key={`${lx}${lz}`} size={[0.03, 0.53, 0.03]} position={[lx, 0.265, lz]} {...metal} />
        ))
      )}
    </group>
  )
}

function lathe(points, segments = 32) {
  return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments)
}

/** Table lamp. `glow` (0-1) follows the lack of daylight. */
function Lamp({ x, z, glow }) {
  const base = useMemo(() => {
    const pts = [[0, 0], [0.075, 0], [0.075, 0.015]]
    // Stacked spheres
    for (const [cy, r] of [[0.065, 0.055], [0.155, 0.045], [0.23, 0.035]]) {
      for (let a = -70; a <= 70; a += 14) {
        const rad = (a * Math.PI) / 180
        pts.push([Math.cos(rad) * r, cy + Math.sin(rad) * r])
      }
    }
    pts.push([0.01, 0.27], [0.01, 0.34], [0, 0.34])
    return lathe(pts)
  }, [])
  return (
    <group position={[x, 0.555, z]}>
      <mesh geometry={base} castShadow receiveShadow>
        <meshStandardMaterial color="#4a3338" roughness={0.3} metalness={0.3} />
      </mesh>
      <mesh position={[0, 0.41, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.115, 0.14, 0.21, 40, 1, true]} />
        <meshStandardMaterial
          color="#e6d6c0"
          emissive="#ffb467"
          emissiveIntensity={glow * 1.3}
          roughness={0.9}
          side={THREE.DoubleSide}
        />
      </mesh>
      <pointLight position={[0.05, 0.42, 0]} color="#ffb870" intensity={glow * 3.2} distance={6} decay={2} />
    </group>
  )
}

function Plant({ x, z, scale, seed }) {
  const { leaves, pot } = useMemo(() => {
    const random = createRandom(seed)
    const parts = []
    for (let i = 0; i < 26; i++) {
      const length = 0.45 + random() * 0.4
      const width = 0.11 + random() * 0.06
      const lean = 0.25 + (i / 26) * 0.85
      const geo = new THREE.PlaneGeometry(1, 1, 4, 14)
      const pos = geo.attributes.position
      for (let k = 0; k < pos.count; k++) {
        const s = pos.getX(k) * 2 // -1..1 across
        const t = pos.getY(k) + 0.5 // 0..1 along
        // Thin stem for the first third, then a pointed blade
        const b = Math.max(0, (t - 0.32) / 0.68)
        const half = 0.006 + (width / 2) * Math.pow(Math.sin(Math.PI * Math.pow(b, 0.8)), 0.8)
        const bend = lean * t * (0.5 + 0.5 * t)
        const out = Math.sin(bend) * t * length
        const up = Math.cos(bend) * t * length
        pos.setXYZ(k, s * half, up + Math.abs(s) * half * 0.35, out)
      }
      geo.rotateY(i * 2.39996 + random() * 0.4)
      const shade = new THREE.Color().setHSL(0.33 + random() * 0.04, 0.42, 0.17 + random() * 0.11)
      const colors = new Float32Array(pos.count * 3)
      for (let k = 0; k < pos.count; k++) shade.toArray(colors, k * 3)
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
      geo.computeVertexNormals()
      parts.push(geo)
    }
    return {
      leaves: mergeGeometries(parts),
      pot: lathe([[0, 0], [0.12, 0], [0.135, 0.02], [0.16, 0.28], [0.16, 0.3], [0.145, 0.3], [0.14, 0.26], [0, 0.26]])
    }
  }, [seed])

  return (
    <group position={[x, 0, z]} scale={scale}>
      <mesh geometry={pot} castShadow receiveShadow>
        <meshStandardMaterial color="#6f5a56" roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={leaves} position={[0, 0.25, 0]} castShadow receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

function Desk() {
  const wood = { color: '#70452a', roughness: 0.55 }
  return (
    <group position={[DESK.x, 0, DESK.z]}>
      <Box size={[DESK.width, 0.045, DESK.depth]} position={[0, 0.735, 0]} {...wood} />
      {[-0.6, 0.6].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <Box size={[0.36, 0.7, 0.6]} position={[0, 0.36, 0]} {...wood} />
          {[0.14, 0.36, 0.58].map((y) => (
            <group key={y}>
              <Box size={[0.32, 0.2, 0.02]} position={[0, y, 0.3]} color="#7e5032" roughness={0.5} />
              <Box size={[0.1, 0.014, 0.025]} position={[0, y + 0.04, 0.315]} color="#b08d57" metalness={0.8} roughness={0.3} />
            </group>
          ))}
        </group>
      ))}

      {/* Laptop: low enough not to cover the window behind it */}
      <Box size={[0.36, 0.016, 0.25]} position={[0, 0.767, 0.06]} radius={0.005} color="#b9bcc2" metalness={0.7} roughness={0.35} />
      <Box size={[0.32, 0.004, 0.12]} position={[0, 0.775, 0.02]} radius={0.001} color="#26272b" />
      <Box size={[0.36, 0.24, 0.01]} position={[0, 0.885, -0.1]} rotation={[-0.25, 0, 0]} radius={0.004} color="#1b1c20" roughness={0.25} />
      {/* Books and mug */}
      <Box size={[0.2, 0.035, 0.27]} position={[-0.55, 0.776, 0]} rotation={[0, 0.2, 0]} color="#a8402f" />
      <Box size={[0.18, 0.03, 0.25]} position={[-0.55, 0.809, 0]} rotation={[0, -0.1, 0]} color="#e2d8c6" />
      <mesh position={[0.42, 0.805, 0.1]} castShadow receiveShadow>
        <cylinderGeometry args={[0.04, 0.036, 0.095, 24]} />
        <meshStandardMaterial color="#f0ece4" roughness={0.3} />
      </mesh>
    </group>
  )
}

function Chair() {
  const black = { color: '#26272c', roughness: 0.6 }
  return (
    <group position={[DESK.x, 0, -1.75]} rotation={[0, 0.25, 0]}>
      <Box size={[0.44, 0.05, 0.43]} position={[0, 0.45, 0]} radius={0.024} {...black} />
      {[-1, 1].map((sx) => (
        <group key={sx}>
          <Box size={[0.028, 0.45, 0.028]} position={[sx * 0.19, 0.225, -0.18]} rotation={[-0.07, 0, sx * 0.07]} {...black} />
          <Box size={[0.028, 0.45, 0.028]} position={[sx * 0.19, 0.225, 0.19]} rotation={[0.1, 0, sx * 0.07]} {...black} />
          <Box size={[0.026, 0.4, 0.026]} position={[sx * 0.18, 0.64, 0.23]} rotation={[0.14, 0, 0]} {...black} />
        </group>
      ))}
      <Box size={[0.42, 0.16, 0.03]} position={[0, 0.78, 0.25]} rotation={[0.14, 0, 0]} radius={0.014} {...black} />
    </group>
  )
}

function Rug() {
  return (
    <mesh position={[RUG.x, 0.008, RUG.z]} castShadow receiveShadow>
      <boxGeometry args={[RUG.width, 0.014, RUG.depth]} />
      <meshStandardMaterial map={getRugTexture()} roughness={1} />
    </mesh>
  )
}

/** Hung on the west wall; rendered by the scene only when no window is there. */
export function Painting({ halfRoom }) {
  return (
    <group position={[-halfRoom + 0.02, PAINTING.y, PAINTING.z]} rotation={[0, Math.PI / 2, 0]}>
      <Box size={[PAINTING.width + 0.05, PAINTING.height + 0.05, 0.03]} color="#2a2522" radius={0.004} />
      <mesh position={[0, 0, 0.017]} receiveShadow>
        <planeGeometry args={[PAINTING.width, PAINTING.height]} />
        <meshStandardMaterial map={getPaintingTexture()} roughness={0.8} />
      </mesh>
    </group>
  )
}

export const Lamps = memo(function Lamps({ glow }) {
  return NIGHTSTANDS.map((n) => <Lamp key={n.z} {...n} glow={glow} />)
})

/** Static furniture; memoized so the time animation never re-renders it. */
export default memo(function Furniture() {
  return (
    <group>
      <Rug />
      <Bed />
      {NIGHTSTANDS.map((n) => <Nightstand key={n.z} {...n} />)}
      <Desk />
      <Chair />
      {PLANTS.map((p) => <Plant key={p.seed} {...p} />)}
    </group>
  )
})
