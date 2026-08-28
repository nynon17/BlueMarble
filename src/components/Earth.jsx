import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { getSunDirection } from '../utils/solar.js'
import { latLonToVector3, resolveUserCountry } from '../utils/location.js'
import ErrorBoundary from './ErrorBoundary.jsx'

const GLOBE_RADIUS = 1.6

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
    // Soft but decisive terminator — clear day vs night halves
    float dayFactor = smoothstep(-0.08, 0.22, ndotl);

    vec3 daySample = texture2D(dayMap, vUv).rgb;
    vec3 lights = texture2D(nightMap, vUv).rgb;

    // Day side: brighter, more vivid exposure + cool atmosphere tint
    vec3 dayColor = daySample;
    dayColor *= 1.55; // overall day exposure boost
    vec3 dayTint = vec3(0.82, 0.92, 1.05);
    dayColor = mix(dayColor, dayColor * dayTint, 0.28);
    // Slight saturation lift so continents/oceans pop
    float dayLuma = dot(dayColor, vec3(0.299, 0.587, 0.114));
    dayColor = mix(vec3(dayLuma), dayColor, 1.18);
    dayColor = clamp(dayColor, 0.0, 1.6);

    float fresnel = pow(1.0 - max(dot(N, normalize(cameraPosition - vPosW)), 0.0), 2.2);
    dayColor += vec3(0.4, 0.6, 1.0) * fresnel * 0.28 * dayFactor;

    // Night base: clearly darker silhouette (low residual day texture)
    vec3 nightBase = daySample * 0.025 + vec3(0.006, 0.01, 0.03);

    // City lights (Black Marble style) — visible clusters only on night side
    vec3 cityGlow = vec3(0.0);
    if (hasNightMap > 0.5) {
      float lum = max(lights.r, max(lights.g, lights.b));
      float mask = smoothstep(0.035, 0.2, lum);
      cityGlow = lights * mask * vec3(1.2, 1.05, 0.78) * 2.8;
      cityGlow += lights * mask * 0.55;
    }

    vec3 nightColor = nightBase + cityGlow;

    // Warm muted terminator band
    float term = 1.0 - smoothstep(0.0, 0.32, abs(ndotl));
    vec3 twilight = vec3(0.62, 0.34, 0.2) * term * 0.34;

    // Specular glint on day oceans
    vec3 V = normalize(cameraPosition - vPosW);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 42.0) * dayFactor;
    float oceanMask = smoothstep(0.12, 0.5, daySample.b - daySample.r);
    vec3 specular = vec3(0.65, 0.8, 1.0) * spec * oceanMask * 0.42;

    // Blend day vs night+lights
    vec3 color = mix(nightColor, dayColor, dayFactor) + twilight + specular;

    // Tonemap that preserves day punch and night darkness with city sparkle
    color = color / (color + vec3(0.72)) * 1.28;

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

// Very subtle clouds — low opacity, additive-friendly soft white
const cloudFragment = /* glsl */ `
  uniform sampler2D cloudMap;
  uniform vec3 sunDirection;
  uniform float opacity;

  varying vec2 vUv;
  varying vec3 vNormalW;

  void main() {
    vec4 tex = texture2D(cloudMap, vUv);
    float clouds = max(tex.r, max(tex.g, tex.a));
    // Thin out dense areas
    clouds = pow(clouds, 1.35);
    float ndotl = dot(normalize(vNormalW), normalize(sunDirection));
    float dayFactor = smoothstep(-0.08, 0.3, ndotl);
    // Mostly day-side haze; barely visible at night
    float a = clouds * opacity * mix(0.05, 1.0, dayFactor);
    vec3 col = vec3(0.88, 0.92, 1.0);
    gl_FragColor = vec4(col * a, a);
  }
`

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

function loadTexture(url) {
  return new Promise((resolve) => {
    try {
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
    } catch (err) {
      console.warn(`[Earth] Texture loader error: ${url}`, err)
      resolve(null)
    }
  })
}

async function loadEarthTextures() {
  try {
    const [day, night, clouds, specular] = await Promise.all([
      loadTexture(TEXTURES.day),
      loadTexture(TEXTURES.night),
      loadTexture(TEXTURES.clouds),
      loadTexture(TEXTURES.specular),
    ])
    return { day, night, clouds, specular }
  } catch (err) {
    console.warn('[Earth] loadEarthTextures failed', err)
    return { day: null, night: null, clouds: null, specular: null }
  }
}

/** Pulsing glowing pin at country centroid. */
function LocationMarker({ lat, lon, radius = GLOBE_RADIUS }) {
  const group = useRef()
  const core = useRef()
  const glow = useRef()
  const ring = useRef()

  const pos = useMemo(() => {
    const p = latLonToVector3(lat, lon, radius * 1.02)
    return new THREE.Vector3(p.x, p.y, p.z)
  }, [lat, lon, radius])

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime()
    const pulse = 0.55 + 0.45 * Math.sin(t * 2.4)
    if (core.current) {
      const s = 0.9 + pulse * 0.25
      core.current.scale.setScalar(s)
      core.current.material.opacity = 0.75 + pulse * 0.25
    }
    if (glow.current) {
      const s = 1.4 + pulse * 1.1
      glow.current.scale.setScalar(s)
      glow.current.material.opacity = 0.18 + pulse * 0.16
    }
    if (ring.current) {
      const s = 1.2 + (t % 2.2) * 1.4
      const fade = 1 - (t % 2.2) / 2.2
      ring.current.scale.setScalar(s)
      ring.current.material.opacity = fade * 0.35
    }
    if (group.current) {
      group.current.lookAt(0, 0, 0)
    }
  })

  return (
    <group ref={group} position={pos}>
      {/* Outer soft glow */}
      <mesh ref={glow}>
        <sphereGeometry args={[0.045, 16, 16]} />
        <meshBasicMaterial
          color="#9fd0ff"
          transparent
          opacity={0.25}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {/* Expanding ring pulse */}
      <mesh ref={ring} rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.03, 0.045, 32]} />
        <meshBasicMaterial
          color="#cfe8ff"
          transparent
          opacity={0.3}
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {/* Core dot */}
      <mesh ref={core}>
        <sphereGeometry args={[0.022, 16, 16]} />
        <meshBasicMaterial
          color="#eaf4ff"
          transparent
          opacity={0.95}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  )
}

function FallbackGlobe({ marker }) {
  return (
    <group>
      <mesh>
        <sphereGeometry args={[GLOBE_RADIUS, 48, 48]} />
        <meshStandardMaterial
          color="#2a5f9e"
          emissive="#0a1528"
          emissiveIntensity={0.35}
          roughness={0.85}
          metalness={0.05}
        />
      </mesh>
      <mesh scale={1.045}>
        <sphereGeometry args={[GLOBE_RADIUS, 32, 32]} />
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
      {marker && <LocationMarker lat={marker.lat} lon={marker.lon} />}
    </group>
  )
}

function TexturedGlobe({ textures, marker }) {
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
      night: makePlaceholderTexture('#000000'),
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
      // ~15–20% overall presence
      opacity: { value: 0.17 },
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
      cloudsRef.current.rotation.y = t * 0.01
    }
  })

  return (
    <group>
      <mesh>
        <sphereGeometry args={[GLOBE_RADIUS, 64, 64]} />
        <shaderMaterial
          ref={earthMat}
          vertexShader={earthVertex}
          fragmentShader={earthFragment}
          uniforms={earthUniforms}
        />
      </mesh>

      {cloudMap && (
        <mesh ref={cloudsRef} scale={1.012}>
          <sphereGeometry args={[GLOBE_RADIUS, 64, 64]} />
          <shaderMaterial
            ref={cloudMat}
            vertexShader={cloudVertex}
            fragmentShader={cloudFragment}
            uniforms={cloudUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      <mesh scale={1.045}>
        <sphereGeometry args={[GLOBE_RADIUS, 48, 48]} />
        <meshBasicMaterial
          color="#6a9fd4"
          transparent
          opacity={0.07}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {marker && <LocationMarker lat={marker.lat} lon={marker.lon} />}
    </group>
  )
}

function EarthGlobe() {
  const [textures, setTextures] = useState(null)
  const [failed, setFailed] = useState(false)
  const [marker, setMarker] = useState(null)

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
    let cancelled = false
    resolveUserCountry()
      .then((country) => {
        if (!cancelled && country) {
          setMarker({
            lat: country.lat,
            lon: country.lon,
            name: country.name,
            code: country.code,
            source: country.source,
          })
        }
      })
      .catch((err) => {
        console.warn('[Earth] location resolve failed', err)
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

  if (failed) return <FallbackGlobe marker={marker} />
  if (!textures) return <FallbackGlobe marker={marker} />
  return <TexturedGlobe textures={textures} marker={marker} />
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
