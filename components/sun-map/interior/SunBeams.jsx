import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { sunFacesWall } from '../../../lib/sun-ray-utils'

/**
 * Faint volumetric shaft from each sunlit window to where the light lands.
 * The light itself (floor, walls, furniture) comes from the shadow map.
 */
export default function SunBeams({ walls, windows, sunPos, sunDirection, color, strength, halfRoom, highlight }) {
  const geometry = useMemo(() => {
    const position = []
    // Ray from a window corner to the first room surface it meets
    const project = ([x, y, z]) => {
      const [dx, dy, dz] = sunDirection.map((v) => -v)
      let t = y / -dy
      if (dx > 1e-6) t = Math.min(t, (halfRoom - x) / dx)
      if (dx < -1e-6) t = Math.min(t, (-halfRoom - x) / dx)
      if (dz > 1e-6) t = Math.min(t, (halfRoom - z) / dz)
      if (dz < -1e-6) t = Math.min(t, (-halfRoom - z) / dz)
      t = Math.max(0, t)
      return [x + dx * t, y + dy * t, z + dz * t]
    }

    for (const wall of walls) {
      // Scene z points south, the solar helpers expect z pointing north
      const normal = { x: wall.normal.x, z: -wall.normal.z }
      if (!sunFacesWall(sunPos.azimuth, sunPos.altitude, normal)) continue
      const ux = (wall.end.x - wall.start.x) / wall.length
      const uz = (wall.end.z - wall.start.z) / wall.length
      for (const w of windows) {
        if (w.wallIndex !== wall.wallIndex) continue
        const c = w.offsetX * wall.length
        const corner = (s, y) => [wall.start.x + ux * s, y, wall.start.z + uz * s]
        const near = [
          corner(c - w.width / 2, w.offsetY),
          corner(c + w.width / 2, w.offsetY),
          corner(c + w.width / 2, w.offsetY + w.height),
          corner(c - w.width / 2, w.offsetY + w.height)
        ]
        const far = near.map(project)
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4
          position.push(...near[i], ...near[j], ...far[j], ...near[i], ...far[j], ...far[i])
        }
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    return geo
  }, [walls, windows, sunPos.azimuth, sunPos.altitude, sunDirection, halfRoom])
  useEffect(() => () => geometry.dispose(), [geometry])

  if (strength <= 0 || geometry.attributes.position.count === 0) return null

  return (
    <mesh geometry={geometry} renderOrder={2} frustumCulled={false}>
      <meshBasicMaterial
        color={color}
        transparent
        opacity={(highlight ? 0.065 : 0.045) * strength}
        side={THREE.DoubleSide}
        depthWrite={false}
      />
    </mesh>
  )
}
