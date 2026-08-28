import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { getSunDirection } from '../utils/solar.js'
import ErrorBoundary from './ErrorBoundary.jsx'

// Local textures in /public/textures (no remote CDN)
const TEXTURES = {
  day: '/textures/earth-day.jpg',
  night: '/textures/earth-night.png',
  clouds: '/textures/earth-clouds.png',
  specular: '/textures/earth-specular.jpg',
}

const earthVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vPosW = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const earthFragment = /* glsl */ `
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  uniform vec3 sunDirection;
  uniform float time;
  uniform float hasNightMap;

  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 L = normalize(sunDirection);

    float ndotl = dot(N, L);
    float dayFactor = smoothstep(-0.12, 0.18, ndotl);

    vec3 dayColor = texture2D(dayMap, vUv).rgb;
    vec3 nightSample = texture2D(nightMap, vUv).rgb;

    // Day side: light-blue ocean/atmosphere tint
    vec3 dayTint = vec3(0.78, 0.88, 1.0);
    dayColor = mix(dayColor, dayColor * dayTint, 0.35);

    float fresnel = pow(1.0 - max(dot(N, normalize(cameraPosition - vPosW)), 0.0), 2.2);
    dayColor += vec3(0.35, 0.55, 0.95) * fresnel * 0.22 * dayFactor;

    // Night: muted city lights when map present, else deep blue-black
    vec3 nightColor;
    if (hasNightMap > 0.5) {
      // earth_lights is mostly black with bright cities — keep subtle
      nightColor = nightSample * 0.55 + vec3(0.015, 0.02, 0.045);
    } else {
      nightColor = dayColor * 0.08 + vec3(0.02, 0.03, 0.06);
    }

    float term = 1.0 - smoothstep(0.0, 0.35, abs(ndotl));
    vec3 twilight = vec3(0.55, 0.32, 0.22) * term * 0.28;

    vec3 V = normalize(cameraPosition - vPosW);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 48.0) * dayFactor;
    float oceanMask = smoothstep(0.15, 0.55, dayColor.b - dayColor.r);
    vec3 specular = vec3(0.55, 0.7, 0.95) * spec * oceanMask * 0.35;

    vec3 color = mix(nightColor, dayColor, dayFactor) + twilight + specular;
    color = color / (color + vec3(0.85)) * 1.15;

    gl_FragColor = vec4(color, 1.0);
  }
`

const cloudVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;

  void main() {
    vUv = uv;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const cloudFragment = /* glsl */ `
  uniform sampler2D cloudMap;
  uniform vec3 sunDirection;
  uniform float opacity;

  varying vec2 vUv;
  varying vec3 vNormalW;

  void main() {
    vec4 tex = texture2D(cloudMap, vUv);
    float clouds = max(tex.r, max(tex.g, tex.a));
    float ndotl = dot(normalize(vNormalW), normalize(sunDirection));
    float dayFactor = smoothstep(-0.05, 0.25, ndotl);
    float a = clouds * opacity * mix(0.08, 1.0, dayFactor);
    vec3 col = mix(vec3(0.55, 0.62, 0.75), vec3(0.92, 0.95, 1.0), dayFactor);
    gl_FragColor = vec4(col, a * max(clouds, 0.001));
  }
`

/** 1x1 placeholder so shaders always have a bound sampler. */
function makePlaceholderTexture(color = '#1a3050') {
  const data = new Uint8Array(4)
  const c = new THREE.Color(color)
  data[0] = Math.round(c.r * 255)
  data[1] = Math.round(c.g * 255)
  data[2] = Math.round(c.b * 255)
  data[3] = 255
  const tex = new THREE.DataTexture(data, 1, 1)
  tex.needsUpdate = true
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Load a texture with explicit onError; resolves null on failure instead of throwing.
 */
function loadTexture(url) {
  return new Promise((resolve) => {
    const loader = new THREE.TextureLoader()
    loader.setCrossOrigin('anonymous')
    loader.load(
      url,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 8
        texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
        texture.needsUpdate = true
        resolve(texture)
      },
      undefined,
      (err) => {
        console.warn(`[Earth] Failed to load texture: ${url}`, err)
        resolve(null)
      },
    )
  })
}

async function loadEarthTextures() {
  const [day, night, clouds, specular] = await Promise.all([
    loadTexture(TEXTURES.day),
    loadTexture(TEXTURES.night),
    loadTexture(TEXTURES.clouds),
    loadTexture(TEXTURES.specular),
  ])
  return { day, night, clouds, specular }
}

/** Plain shaded sphere used when textures fail or while loading inside Canvas. */
function FallbackGlobe() {
  const matRef = useRef()

  useFrame(() => {
    if (!matRef.current) return
    const sun = getSunDirection(new Date())
    // Approximate day/night with a directional light feel via emissive/color is limited;
    // rotate a simple light vector into a custom uniform-like effect via mesh color is enough.
    matRef.current.userData.sun = sun
  })

  return (
    <group>
      <mesh>
        <sphereGeometry args={[1.6, 48, 48]} />
        <meshStandardMaterial
          ref={matRef}
          color="#2a5f9e"
          emissive="#0a1528"
          emissiveIntensity={0.35}
          roughness={0.85}
          metalness={0.05}
        />
      </mesh>
      <mesh scale={1.045}>
        <sphereGeometry args={[1.6, 32, 32]} />
        <meshBasicMaterial
          color="#6a9fd4"
          transparent
          opacity={0.07}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>
      <directionalLight position={[3, 1, 2]} intensity={1.1} color="#cfe2ff" />
      <ambientLight intensity={0.25} />
    </group>
  )
}

function TexturedGlobe({ textures }) {
  const cloudsRef = useRef()
  const earthMat = useRef()
  const cloudMat = useRef()

  const dayMap = textures.day
  const nightMap = textures.night
  const cloudMap = textures.clouds
  const hasNight = Boolean(textures.night)

  const placeholders = useMemo(
    () => ({
      day: makePlaceholderTexture('#1e4a7a'),
      night: makePlaceholderTexture('#050810'),
      clouds: makePlaceholderTexture('#000000'),
    }),
    [],
  )

  useEffect(() => {
    return () => {
      placeholders.day.dispose()
      placeholders.night.dispose()
      placeholders.clouds.dispose()
    }
  }, [placeholders])

  const earthUniforms = useMemo(
    () => ({
      dayMap: { value: dayMap || placeholders.day },
      nightMap: { value: nightMap || placeholders.night },
      sunDirection: { value: new THREE.Vector3(1, 0, 0) },
      time: { value: 0 },
      hasNightMap: { value: hasNight ? 1 : 0 },
    }),
    [dayMap, nightMap, hasNight, placeholders],
  )

  const cloudUniforms = useMemo(
    () => ({
      cloudMap: { value: cloudMap || placeholders.clouds },
      sunDirection: { value: new THREE.Vector3(1, 0, 0) },
      opacity: { value: 0.42 },
    }),
    [cloudMap, placeholders],
  )

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime()
    const sun = getSunDirection(new Date())
    const dir = new THREE.Vector3(sun.x, sun.y, sun.z)

    if (earthMat.current) {
      earthMat.current.uniforms.sunDirection.value.copy(dir)
      earthMat.current.uniforms.time.value = t
    }
    if (cloudMat.current) {
      cloudMat.current.uniforms.sunDirection.value.copy(dir)
    }
    if (cloudsRef.current) {
      cloudsRef.current.rotation.y = t * 0.012
    }
  })

  return (
    <group>
      <mesh>
        <sphereGeometry args={[1.6, 64, 64]} />
        <shaderMaterial
          ref={earthMat}
          vertexShader={earthVertex}
          fragmentShader={earthFragment}
          uniforms={earthUniforms}
        />
      </mesh>

      {cloudMap && (
        <mesh ref={cloudsRef} scale={1.015}>
          <sphereGeometry args={[1.6, 64, 64]} />
          <shaderMaterial
            ref={cloudMat}
            vertexShader={cloudVertex}
            fragmentShader={cloudFragment}
            uniforms={cloudUniforms}
            transparent
            depthWrite={false}
          />
        </mesh>
      )}

      <mesh scale={1.045}>
        <sphereGeometry args={[1.6, 48, 48]} />
        <meshBasicMaterial
          color="#6a9fd4"
          transparent
          opacity={0.07}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}

/**
 * Loads textures outside useLoader so failures never throw into Suspense.
 * Renders textured globe when day map is available, else fallback sphere.
 */
function EarthGlobe() {
  const [textures, setTextures] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadEarthTextures().then((maps) => {
      if (cancelled) {
        Object.values(maps).forEach((t) => t?.dispose?.())
        return
      }
      if (!maps.day) {
        console.warn('[Earth] Day map missing — using solid fallback globe')
        setFailed(true)
        setTextures(null)
        return
      }
      setTextures(maps)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => {
      if (!textures) return
      Object.values(textures).forEach((t) => t?.dispose?.())
    }
  }, [textures])

  if (failed) return <FallbackGlobe />
  if (!textures) return <FallbackGlobe />
  return <TexturedGlobe textures={textures} />
}

function Scene() {
  return (
    <>
      <ambientLight intensity={0.15} />
      <ErrorBoundary fallback={<FallbackGlobe />}>
        <Suspense fallback={<FallbackGlobe />}>
          <EarthGlobe />
        </Suspense>
      </ErrorBoundary>
      <OrbitControls
        enableZoom={false}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.45}
        autoRotate={false}
      />
    </>
  )
}

export default function Earth() {
  return (
    <div className="earth-canvas">
      <ErrorBoundary
        fallback={
          <div className="globe-fallback" style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
            Earth unavailable
          </div>
        }
      >
        <Canvas
          camera={{ position: [0, 0.35, 5.2], fov: 42, near: 0.1, far: 100 }}
          dpr={[1, 1.75]}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
          }}
          style={{ background: 'transparent' }}
          onCreated={({ gl }) => {
            gl.setClearColor(0x000000, 0)
          }}
        >
          <Scene />
        </Canvas>
      </ErrorBoundary>
    </div>
  )
}
