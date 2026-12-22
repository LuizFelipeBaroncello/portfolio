import { useEffect, useLayoutEffect, useMemo } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { clampWindowToWall } from '../../../lib/sun-ray-utils'
import RoomShell, { WallMesh } from './RoomGeometry'
import { WindowMesh } from './WindowMeshes'
import Furniture, { Lamps, Painting, PAINTING } from './Furniture'
import SunBeams from './SunBeams'
import SunHighlight, { HIGHLIGHT_COLOR } from './SunHighlight'
import useIsometricControls from './useIsometricControls'

const ELEVATION_ANGLE = 35.264 * (Math.PI / 180) // true isometric
const CAMERA_DISTANCE = 30
const SUN_DISTANCE = 16
const WEST_WALL = 3

function CameraController({ angle, zoom, roomSize, roomHeight }) {
  const { camera, size, invalidate } = useThree()

  useLayoutEffect(() => {
    // Fit the room diagonal in the viewport, then apply the user's zoom
    const spanX = roomSize * Math.SQRT2 * 1.18
    const spanY = (roomSize * Math.SQRT2 * Math.sin(ELEVATION_ANGLE) + roomHeight) * 1.2
    const targetY = roomHeight * 0.4
    camera.position.set(
      Math.sin(angle) * Math.cos(ELEVATION_ANGLE) * CAMERA_DISTANCE,
      targetY + Math.sin(ELEVATION_ANGLE) * CAMERA_DISTANCE,
      Math.cos(angle) * Math.cos(ELEVATION_ANGLE) * CAMERA_DISTANCE
    )
    camera.lookAt(0, targetY, 0)
    camera.zoom = Math.min(size.width / spanX, size.height / spanY) * zoom
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, size, invalidate, angle, zoom, roomSize, roomHeight])

  return null
}

/** Soft image-based light, so materials get believable reflections. */
function StudioEnvironment({ intensity }) {
  const { gl, scene, invalidate } = useThree()

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const target = pmrem.fromScene(room, 0.04)
    scene.environment = target.texture
    invalidate()
    return () => {
      scene.environment = null
      target.dispose()
      room.dispose()
      pmrem.dispose()
    }
  }, [gl, scene, invalidate])

  useEffect(() => {
    scene.environmentIntensity = intensity
    invalidate()
  }, [scene, invalidate, intensity])

  return null
}

const { smoothstep, lerp } = THREE.MathUtils

/** Light levels and colors for a given sun altitude (degrees). */
function getAtmosphere(altitude) {
  const daylight = smoothstep(altitude, -8, 14) // sky brightness, twilight included
  const direct = smoothstep(altitude, 0, 10) // direct beam, fades at the horizon
  const height = smoothstep(altitude, 0, 32)
  const mix = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`
  const dusk = Math.max(0, 1 - Math.abs(altitude - 1) / 9)
  const backdrop = mix('#1b2030', '#e6e4e4', daylight)
  return {
    daylight,
    direct,
    sunColor: mix('#ff7a2e', '#fff1dc', height),
    skyColor: mix('#5a6c9c', '#eaf1fb', daylight),
    background: `radial-gradient(circle at 50% 45%, ${mix(backdrop, '#f3b88c', dusk * 0.55)} 0%, ${mix(
      backdrop,
      '#8d7f96',
      dusk * 0.4
    )} 100%)`
  }
}

function SunLight({ direction, color, intensity }) {
  return (
    <directionalLight
      position={direction.map((v) => v * SUN_DISTANCE)}
      color={color}
      intensity={intensity}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.015}
      shadow-radius={2}
    >
      <orthographicCamera attach="shadow-camera" args={[-5.6, 5.6, 5.6, -5.6, 1, 32]} />
    </directionalLight>
  )
}

function Wall({ wall, windows, mode }) {
  const own = useMemo(
    () => windows.filter((w) => w.wallIndex === wall.wallIndex),
    [windows, wall.wallIndex]
  )
  const rotationY = -Math.atan2(wall.end.z - wall.start.z, wall.end.x - wall.start.x)
  return (
    <group position={[wall.start.x, 0, wall.start.z]} rotation={[0, rotationY, 0]}>
      <WallMesh wall={wall} windows={own} mode={mode} />
      {own.map((w, i) => (
        <WindowMesh
          key={i}
          wall={wall}
          windowConfig={w}
          otherWindows={own.filter((o) => o !== w)}
          mode={mode}
        />
      ))}
    </group>
  )
}

/**
 * Isometric cutaway of a square room. `walls` come in plan coordinates
 * (x = east, z = north) and are mirrored here into three.js space, where
 * z = south keeps the compass directions the right way round.
 */
export default function IsometricScene({ walls: planWalls, windowConfigs, sunPos, hideNearWalls = true, highlightSun = false }) {
  const controls = useIsometricControls()
  const roomSize = planWalls[0].length
  const roomHeight = planWalls[0].height

  const walls = useMemo(
    () =>
      planWalls.map((w) => ({
        ...w,
        start: { ...w.start, z: -w.start.z },
        end: { ...w.end, z: -w.end.z },
        normal: { x: w.normal.x, z: -w.normal.z }
      })),
    [planWalls]
  )
  const windows = useMemo(
    () => windowConfigs.map((w) => clampWindowToWall(w, planWalls[w.wallIndex])),
    [windowConfigs, planWalls]
  )

  const sunDirection = useMemo(() => {
    const az = sunPos.azimuth * (Math.PI / 180)
    const alt = sunPos.altitude * (Math.PI / 180)
    return [Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)]
  }, [sunPos.azimuth, sunPos.altitude])

  const atmosphere = useMemo(() => getAtmosphere(sunPos.altitude), [sunPos.altitude])
  const { daylight, direct } = atmosphere

  const facesCamera = (wall) =>
    wall.normal.x * Math.sin(controls.angle) + wall.normal.z * Math.cos(controls.angle) > 0.1

  // The painting gives way to any window opened behind it
  const showPainting = useMemo(() => {
    const wall = walls[WEST_WALL]
    const center = PAINTING.z - wall.start.z
    return !windows.some(
      (w) =>
        w.wallIndex === WEST_WALL &&
        // window plus its curtains
        Math.abs(w.offsetX * wall.length - center) < (w.width + PAINTING.width) / 2 + 0.35 &&
        w.offsetY < PAINTING.y + PAINTING.height / 2 + 0.05
    )
  }, [walls, windows])

  return (
    <div
      className="sm-iso-stage"
      style={{ background: atmosphere.background, cursor: controls.isDragging ? 'grabbing' : 'grab' }}
      onPointerDown={controls.handlePointerDown}
      onPointerMove={controls.handlePointerMove}
      onPointerUp={controls.handlePointerUp}
      onPointerLeave={controls.handlePointerUp}
      onClick={controls.handleClick}
      onWheel={controls.handleWheel}
    >
      <Canvas
        orthographic
        shadows="percentage"
        frameloop="demand"
        dpr={[1, 2]}
        camera={{ near: 0.1, far: 80, position: [10, 10, 10] }}
        gl={{ antialias: true, alpha: true }}
      >
        <CameraController
          angle={controls.angle}
          zoom={controls.zoom}
          roomSize={roomSize}
          roomHeight={roomHeight}
        />
        <StudioEnvironment intensity={lerp(0.05, 0.42, daylight)} />
        <hemisphereLight
          color={atmosphere.skyColor}
          groundColor="#a98564"
          intensity={lerp(0.35, 1.15, daylight)}
        />
        <SunLight direction={sunDirection} color={atmosphere.sunColor} intensity={direct * 6} />

        <RoomShell size={roomSize} height={roomHeight} />
        {walls.map((wall) => (
          <Wall
            key={wall.wallIndex}
            wall={wall}
            windows={windows}
            mode={!facesCamera(wall) ? 'solid' : hideNearWalls ? 'hidden' : 'ghost'}
          />
        ))}
        <Furniture />
        <Lamps glow={1 - smoothstep(sunPos.altitude, -4, 6)} />
        {showPainting && !facesCamera(walls[WEST_WALL]) && <Painting halfRoom={roomSize / 2} />}
        <SunBeams
          walls={walls}
          windows={windows}
          sunPos={sunPos}
          sunDirection={sunDirection}
          color={highlightSun ? HIGHLIGHT_COLOR : atmosphere.sunColor}
          strength={direct}
          halfRoom={roomSize / 2}
          highlight={highlightSun}
        />
        <SunHighlight
          strength={highlightSun ? smoothstep(sunPos.altitude, 0, 2) : 0}
          halfRoom={roomSize / 2}
          height={roomHeight}
        />
      </Canvas>

      {/* North arrow: foreshortened like the floor it refers to */}
      <svg className="sm-iso-compass" viewBox="-32 -32 64 64" aria-label="Norte">
        <g transform={`scale(1 ${Math.sin(ELEVATION_ANGLE)}) rotate(${(controls.angle * 180) / Math.PI})`}>
          <circle r="22" />
          <path d="M0 -20 L6 4 L0 0 L-6 4 Z" />
        </g>
        <text
          x={Math.sin(controls.angle) * 28}
          y={-Math.cos(controls.angle) * 28 * Math.sin(ELEVATION_ANGLE)}
        >
          N
        </text>
      </svg>
    </div>
  )
}
