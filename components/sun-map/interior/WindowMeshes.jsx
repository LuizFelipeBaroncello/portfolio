import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { WALL_THICKNESS } from './RoomGeometry'

const FRAME = 0.06
const MUNTIN = 0.03
const PANE_SIZE = 0.5 // target size of each glass pane, in meters
const CURTAIN_WIDTH = 0.34

function Bar({ position, size, ghost }) {
  return (
    <mesh position={position} castShadow receiveShadow={!ghost}>
      <boxGeometry args={size} />
      <meshStandardMaterial
        key={ghost ? 'ghost' : 'solid'}
        color="#1d1d20"
        roughness={0.45}
        metalness={0.3}
        transparent={ghost}
        opacity={ghost ? 0.3 : 1}
        depthWrite={!ghost}
      />
    </mesh>
  )
}

function Curtain({ x, height }) {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(CURTAIN_WIDTH, height, 72, 6)
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / CURTAIN_WIDTH + 0.5
      const drop = 0.5 - pos.getY(i) / height
      // Pleats open up slightly towards the hem
      const depth = 0.028 + drop * 0.014
      pos.setZ(i, Math.sin(u * Math.PI * 12 + Math.sin(drop * 3) * 0.4) * depth)
    }
    geo.computeVertexNormals()
    return geo
  }, [height])
  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry} position={[x, 0.03 + height / 2, -0.09]} castShadow receiveShadow>
      <meshStandardMaterial color="#3b3d4d" roughness={0.95} side={THREE.DoubleSide} />
    </mesh>
  )
}

/** Frame, muntins, glass and curtains of one window, in wall-local space. */
export function WindowMesh({ wall, windowConfig, otherWindows, mode }) {
  const { width, height, offsetY } = windowConfig
  const cx = windowConfig.offsetX * wall.length
  const cy = offsetY + height / 2
  const z = WALL_THICKNESS / 2
  const ghost = mode !== 'solid'

  const columns = Math.max(1, Math.round(width / PANE_SIZE))
  const rows = Math.max(1, Math.round(height / PANE_SIZE))

  // A curtain only exists where it fits: inside the wall and off other windows
  const curtains = [-1, 1]
    .map((dir) => cx + dir * (width / 2 + CURTAIN_WIDTH / 2 - 0.04))
    .filter((x) => {
      const x0 = x - CURTAIN_WIDTH / 2
      const x1 = x + CURTAIN_WIDTH / 2
      if (x0 < 0.02 || x1 > wall.length - 0.02) return false
      return !otherWindows.some((o) => {
        const center = o.offsetX * wall.length
        return x1 > center - o.width / 2 && x0 < center + o.width / 2
      })
    })
  const rodY = Math.min(offsetY + height + 0.1, wall.height - 0.04)

  return (
    <group>
      <group position={[cx, cy, z]}>
        <Bar ghost={ghost} position={[0, height / 2 - FRAME / 2, 0]} size={[width, FRAME, 0.09]} />
        <Bar ghost={ghost} position={[0, -height / 2 + FRAME / 2, 0]} size={[width, FRAME, 0.09]} />
        <Bar ghost={ghost} position={[-width / 2 + FRAME / 2, 0, 0]} size={[FRAME, height, 0.09]} />
        <Bar ghost={ghost} position={[width / 2 - FRAME / 2, 0, 0]} size={[FRAME, height, 0.09]} />
        {Array.from({ length: columns - 1 }, (_, i) => (
          <Bar
            key={`c${i}`}
            ghost={ghost}
            position={[-width / 2 + ((i + 1) * width) / columns, 0, 0]}
            size={[MUNTIN, height, 0.04]}
          />
        ))}
        {Array.from({ length: rows - 1 }, (_, i) => (
          <Bar
            key={`r${i}`}
            ghost={ghost}
            position={[0, -height / 2 + ((i + 1) * height) / rows, 0]}
            size={[width, MUNTIN, 0.04]}
          />
        ))}
        {/* Glass never casts a shadow: that is where the sun comes in */}
        <mesh>
          <planeGeometry args={[width, height]} />
          <meshStandardMaterial
            color="#cfe4ee"
            transparent
            opacity={0.16}
            roughness={0.05}
            metalness={0.1}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      </group>

      {!ghost && curtains.length > 0 && (
        <group>
          {curtains.map((x) => (
            <Curtain key={x} x={x} height={rodY - 0.03} />
          ))}
          <mesh position={[cx, rodY, -0.09]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.014, 0.014, width + CURTAIN_WIDTH * 2, 10]} />
            <meshStandardMaterial color="#b08d57" roughness={0.35} metalness={0.8} />
          </mesh>
        </group>
      )}
    </group>
  )
}
