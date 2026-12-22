import { useLayoutEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

export const HIGHLIGHT_COLOR = '#ffb21a'

const PARS = /* glsl */ `
uniform float sunHighlight;
uniform vec3 sunHighlightColor;
uniform float sunHighlightHalfRoom;
uniform float sunHighlightHeight;
void main() {`

// Runs last, on display colors, so the highlight keeps the same hue at any hour.
// It samples the same shadow map that lights the room: what is painted is
// exactly what the sun reaches, furniture included.
const HIGHLIGHT = /* glsl */ `
#include <colorspace_fragment>
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
if ( sunHighlight > 0.0 && receiveShadow ) {
  // Only surfaces inside the room, not the top and outer faces of walls and slab
  vec3 roomPos = transpose( mat3( viewMatrix ) ) * ( - vViewPosition - viewMatrix[ 3 ].xyz );
  if ( roomPos.y > - 0.01 && roomPos.y < sunHighlightHeight - 0.03 && max( abs( roomPos.x ), abs( roomPos.z ) ) < sunHighlightHalfRoom + 0.01 ) {
    DirectionalLightShadow sunShadow = directionalLightShadows[ 0 ];
    float hit = getShadow( directionalShadowMap[ 0 ], sunShadow.shadowMapSize, sunShadow.shadowIntensity, sunShadow.shadowBias, sunShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] );
    hit *= smoothstep( 0.0, 0.06, dot( nonPerturbedNormal, directionalLights[ 0 ].direction ) );
    float luma = dot( gl_FragColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, sunHighlightColor * ( 0.6 + 0.6 * luma ), 0.8 * hit * sunHighlight );
  }
}
#endif`

/** Paints every surface the sun hits directly. `strength` 0 turns it off. */
export default function SunHighlight({ strength, halfRoom, height }) {
  const { scene, invalidate } = useThree()
  const uniforms = useMemo(
    () => ({
      sunHighlight: { value: 0 },
      // Raw sRGB values: the shader mixes after the output color conversion
      sunHighlightColor: {
        value: new THREE.Color().setStyle(HIGHLIGHT_COLOR, THREE.LinearSRGBColorSpace)
      },
      sunHighlightHalfRoom: { value: halfRoom },
      sunHighlightHeight: { value: height }
    }),
    [halfRoom, height]
  )

  // No dependency list: windows and walls create new materials at any render
  useLayoutEffect(() => {
    uniforms.sunHighlight.value = strength
    scene.traverse(({ material }) => {
      if (!material?.isMeshStandardMaterial || material.userData.sunUniforms === uniforms) return
      material.userData.sunUniforms = uniforms
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms)
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', PARS)
          .replace('#include <colorspace_fragment>', HIGHLIGHT)
      }
      material.customProgramCacheKey = () => 'sun-highlight'
      material.needsUpdate = true
    })
    invalidate()
  })

  return null
}
