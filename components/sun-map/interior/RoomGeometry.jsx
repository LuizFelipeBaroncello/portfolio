import { memo, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import {
  BRICK_TILE,
  WOOD_TILE,
  createFloorAoTexture,
  getBrickTextures,
  getGroundShadowTexture,
  getWallAoTexture,
  getWoodTextures
} from './textures'
import { FURNITURE_FOOTPRINTS } from './Furniture'

export const WALL_THICKNESS = 0.2
const SLAB_THICKNESS = 0.18
const WALL_FOOTING = 0.1 // walls sink into the slab so no light leaks under them

/**
 * Solid wall with real thickness and openings, in wall-local space:
 * x along the wall, y up, z = 0 on the interior face and z = thickness outside.
 *
 * The wall is split into a grid at the opening edges and only solid cells are
 * emitted, so overlapping or touching windows are handled naturally.
 */
export function createWallGeometry(length, height, thickness, openings) {
  // Runs past the end by one thickness to close the corner with the next wall
  const total = length + thickness
  const unique = (values) => [...new Set(values)].sort((a, b) => a - b)
  const xs = unique([0, length, total, ...openings.flatMap((o) => [o.x0, o.x1])])
  const ys = unique([-WALL_FOOTING, height, ...openings.flatMap((o) => [o.y0, o.y1])])

  const isSolid = (i, j) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false
    const x = (xs[i] + xs[i + 1]) / 2
    const y = (ys[j] + ys[j + 1]) / 2
    return !openings.some((o) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1)
  }

  const position = []
  const normal = []
  const uv = []
  const uv1 = []
  const quad = (corners, n, planar) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [x, y, z] = corners[k]
      position.push(x, y, z)
      normal.push(...n)
      const [u, v] = planar(x, y, z)
      uv.push(u / BRICK_TILE.width, v / BRICK_TILE.height)
      // Only the interior face gets corner/floor occlusion
      if (n[2] === -1) uv1.push(x / length, y / height)
      else uv1.push(0.5, 0.95)
    }
  }
  const front = (x, y) => [x, y]
  const side = (x, y, z) => [z, y]
  const flat = (x, y, z) => [x, z]
  const t = thickness

  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      if (!isSolid(i, j)) continue
      const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]]
      quad([[x1, y0, 0], [x0, y0, 0], [x0, y1, 0], [x1, y1, 0]], [0, 0, -1], front)
      quad([[x0, y0, t], [x1, y0, t], [x1, y1, t], [x0, y1, t]], [0, 0, 1], front)
      if (!isSolid(i - 1, j)) quad([[x0, y0, 0], [x0, y0, t], [x0, y1, t], [x0, y1, 0]], [-1, 0, 0], side)
      if (!isSolid(i + 1, j)) quad([[x1, y0, t], [x1, y0, 0], [x1, y1, 0], [x1, y1, t]], [1, 0, 0], side)
      if (!isSolid(i, j - 1)) quad([[x0, y0, 0], [x1, y0, 0], [x1, y0, t], [x0, y0, t]], [0, -1, 0], flat)
      if (!isSolid(i, j + 1)) quad([[x0, y1, t], [x1, y1, t], [x1, y1, 0], [x0, y1, 0]], [0, 1, 0], flat)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2))
  return geometry
}

/**
 * mode: 'solid' | 'ghost' (see-through) | 'hidden' (invisible).
 * Every mode still casts shadows, so sunlight only enters through the windows
 * even when the wall between the camera and the room is cut away.
 */
export function WallMesh({ wall, windows, mode }) {
  const geometry = useMemo(() => {
    const openings = windows.map((w) => {
      const center = w.offsetX * wall.length
      return {
        x0: center - w.width / 2,
        x1: center + w.width / 2,
        y0: w.offsetY,
        y1: w.offsetY + w.height
      }
    })
    return createWallGeometry(wall.length, wall.height, WALL_THICKNESS, openings)
  }, [wall, windows])
  useEffect(() => () => geometry.dispose(), [geometry])

  const { map, bumpMap } = getBrickTextures()
  const solid = mode === 'solid'

  return (
    <mesh geometry={geometry} castShadow receiveShadow={solid}>
      <meshStandardMaterial
        key={mode}
        map={map}
        bumpMap={bumpMap}
        bumpScale={1.2}
        shadowSide={THREE.DoubleSide}
        aoMap={getWallAoTexture()}
        roughness={0.95}
        transparent={!solid}
        opacity={solid ? 1 : 0.18}
        depthWrite={solid}
        colorWrite={mode !== 'hidden'}
      />
    </mesh>
  )
}

/** Floor slab, invisible ceiling (shadow only) and backdrop shadow. */
const RoomShell = memo(function RoomShell({ size, height }) {
  const outer = size + WALL_THICKNESS * 2 + 0.03

  const floorGeometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(outer, outer)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position
    const uv = new Float32Array(pos.count * 2)
    const uv1 = new Float32Array(pos.count * 2)
    for (let i = 0; i < pos.count; i++) {
      uv.set([pos.getX(i) / WOOD_TILE, pos.getZ(i) / WOOD_TILE], i * 2)
      uv1.set([pos.getX(i) / size + 0.5, 0.5 - pos.getZ(i) / size], i * 2)
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2))
    return geo
  }, [outer, size])

  const aoMap = useMemo(() => createFloorAoTexture(size, FURNITURE_FOOTPRINTS), [size])
  const { map, bumpMap } = getWoodTextures()

  return (
    <group>
      <mesh geometry={floorGeometry} receiveShadow>
        <meshStandardMaterial
          map={map}
          bumpMap={bumpMap}
          bumpScale={1}
          aoMap={aoMap}
          roughness={0.55}
        />
      </mesh>
      <mesh position={[0, -SLAB_THICKNESS / 2 - 0.002, 0]} castShadow>
        <boxGeometry args={[outer, SLAB_THICKNESS, outer]} />
        <meshStandardMaterial color="#8a6346" roughness={0.8} />
      </mesh>

      {/* The room is open from above, but the ceiling still blocks the sun */}
      <mesh position={[0, height + 0.1, 0]} castShadow>
        <boxGeometry args={[outer, 0.2, outer]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>

      <mesh position={[0, -SLAB_THICKNESS - 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[outer * 2, outer * 2]} />
        <meshBasicMaterial
          map={getGroundShadowTexture()}
          color="#000"
          transparent
          opacity={0.45}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  )
})

export default RoomShell
