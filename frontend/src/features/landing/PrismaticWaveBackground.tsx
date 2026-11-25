import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec2 uPointer;
  uniform float uPointerStrength;
  attribute float aScale;
  attribute float aSeed;
  varying float vAlpha;
  varying float vElevation;
  varying float vPointerGlow;
  varying vec2 vWorldPos;

  void main() {
    vec3 pos = position;

    // Multi-layered prismatic wave flow
    float t = uTime * 0.24;
    float w1 = sin(pos.x * 0.44 + t + aSeed * 0.35) * cos(pos.y * 0.36 - t * 0.85);
    float w2 = sin(pos.y * 0.58 - t * 1.05 + pos.x * 0.24) * 0.65;
    float w3 = cos(pos.x * 0.85 - pos.y * 0.68 + t * 0.62) * 0.35;

    float wave = w1 + w2 + w3;
    pos.z += wave * 1.3;
    pos.x += sin(pos.y * 0.38 + t * 0.65) * 0.32;
    pos.y += cos(pos.x * 0.32 - t * 0.55) * 0.26;

    // Pointer ripple crest & gentle radial repulsion in world XY
    vec2 pointerWorld = vec2(uPointer.x * 11.2, uPointer.y * 7.2);
    vec2 toPoint = pos.xy - pointerWorld;
    float pointerDist = length(toPoint);
    float pointerInfluence = exp(-pointerDist * pointerDist * 0.22) * uPointerStrength;
    float rippleWave = sin(pointerDist * 2.7 - uTime * 4.2) * pointerInfluence;

    vec2 repulseDir = pointerDist > 0.0001 ? toPoint / pointerDist : vec2(0.0);
    pos.xy += repulseDir * (pointerInfluence * 0.58);
    pos.z += pointerInfluence * 0.95 + rippleWave * 0.55;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float dist = max(1.0, -mvPosition.z);
    float sizeBoost = 1.0 + pointerInfluence * 0.85;
    gl_PointSize = clamp((aScale * sizeBoost * uPixelRatio * 18.5) / dist, 1.0, 5.5);

    float ridge = smoothstep(-1.25, 1.65, wave + pointerInfluence * 0.8);
    vAlpha = mix(0.11, 0.78, ridge) * smoothstep(23.0, 5.5, dist);
    vAlpha = clamp(vAlpha + pointerInfluence * 0.28, 0.0, 0.95);
    vElevation = clamp((wave + 1.8) / 3.6, 0.0, 1.0);
    vPointerGlow = pointerInfluence;
    vWorldPos = pos.xy;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying float vElevation;
  varying float vPointerGlow;
  varying vec2 vWorldPos;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // AntFlow prismatic palette: Solar Orange, MoMo Magenta, Cyber Cyan, Emerald
    vec3 orange = vec3(0.984, 0.573, 0.235);
    vec3 magenta = vec3(0.925, 0.282, 0.600);
    vec3 cyan = vec3(0.133, 0.827, 0.933);
    vec3 emerald = vec3(0.204, 0.827, 0.600);

    float band = fract(vWorldPos.x * 0.045 + vWorldPos.y * 0.035 + vElevation * 0.65);
    vec3 color = mix(orange, magenta, smoothstep(0.0, 0.33, band));
    color = mix(color, cyan, smoothstep(0.33, 0.66, band));
    color = mix(color, emerald, smoothstep(0.66, 1.0, band));

    // Brighten crests and pointer ripple with crisp white-cyan highlight
    color = mix(color, vec3(0.96, 0.99, 1.0), vElevation * 0.28 + vPointerGlow * 0.45);

    float core = smoothstep(0.5, 0.07, d);
    gl_FragColor = vec4(color, core * vAlpha);
  }
`;

const GRID_COLS = 140;
const GRID_ROWS = 95;
const SPAN_X = 22;
const SPAN_Y = 14;

export function PrismaticWaveBackground() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    let width = window.innerWidth;
    let height = Math.max(1, window.innerHeight);
    let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 50);
    camera.position.set(0, 0, 10.5);

    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.position = 'relative';
    renderer.domElement.style.zIndex = '1';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const count = GRID_COLS * GRID_ROWS;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const seeds = new Float32Array(count);

    let idx = 0;
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const u = c / (GRID_COLS - 1) - 0.5;
        const v = r / (GRID_ROWS - 1) - 0.5;

        const jx = (Math.random() - 0.5) * (SPAN_X / GRID_COLS) * 1.35;
        const jy = (Math.random() - 0.5) * (SPAN_Y / GRID_ROWS) * 1.35;

        positions[idx * 3] = u * SPAN_X + jx;
        positions[idx * 3 + 1] = v * SPAN_Y + jy;
        positions[idx * 3 + 2] = (Math.random() - 0.5) * 1.5;

        scales[idx] = 0.55 + Math.random() * 0.95;
        seeds[idx] = Math.random() * Math.PI * 2;
        idx++;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    const smoothedPointer = new THREE.Vector2(0, 0);
    const targetPointer = new THREE.Vector2(0, 0);
    let targetPointerStrength = 0;
    let smoothedPointerStrength = 0;

    const uTime = { value: 0 };
    const uPixelRatio = { value: pixelRatio };
    const uPointer = { value: smoothedPointer };
    const uPointerStrength = { value: 0 };

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uTime,
        uPixelRatio,
        uPointer,
        uPointerStrength,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.rotation.x = -0.18;
    scene.add(points);

    const timer = new THREE.Timer();
    timer.connect(document);

    const handlePointerMove = (event: PointerEvent) => {
      const nx = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = -((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      targetPointer.set(
        THREE.MathUtils.clamp(nx, -1, 1),
        THREE.MathUtils.clamp(ny, -1, 1),
      );
      targetPointerStrength = 1;
    };

    const handlePointerLeave = () => {
      targetPointerStrength = 0;
    };

    const handleResize = () => {
      width = window.innerWidth;
      height = Math.max(1, window.innerHeight);
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height);
      uPixelRatio.value = pixelRatio;
      if (reducedMotion || document.hidden) {
        renderer.render(scene, camera);
      }
    };

    const renderFrame = (timestamp?: number) => {
      timer.update(timestamp);
      const delta = Math.min(timer.getDelta(), 0.05);
      const lerpAlpha = 1 - Math.exp(-delta * 8);

      if (!reducedMotion) {
        uTime.value = timer.getElapsed();
        smoothedPointer.lerp(targetPointer, lerpAlpha);
        smoothedPointerStrength = THREE.MathUtils.lerp(
          smoothedPointerStrength,
          targetPointerStrength,
          lerpAlpha,
        );
        uPointerStrength.value = smoothedPointerStrength;
      }

      renderer.render(scene, camera);
    };

    const syncLoopState = () => {
      if (reducedMotion) {
        renderer.setAnimationLoop(null);
        renderer.render(scene, camera);
        return;
      }
      if (document.hidden) {
        renderer.setAnimationLoop(null);
        return;
      }
      timer.reset();
      renderer.setAnimationLoop(renderFrame);
    };

    const handleVisibilityChange = () => {
      syncLoopState();
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      syncLoopState();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    motionQuery.addEventListener('change', handleMotionChange);

    syncLoopState();

    return () => {
      renderer.setAnimationLoop(null);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      motionQuery.removeEventListener('change', handleMotionChange);
      timer.disconnect();
      timer.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Layered CSS aurora radial gradients behind the 3D shader wave */}
      <div
        className="absolute -left-[12%] -top-[10%] h-[540px] w-[540px] rounded-full opacity-55 blur-[130px]"
        style={{
          background:
            'radial-gradient(circle, rgba(249,115,22,0.22) 0%, rgba(236,72,153,0.12) 45%, transparent 74%)',
        }}
      />
      <div
        className="absolute right-[-10%] top-[8%] h-[520px] w-[520px] rounded-full opacity-55 blur-[135px]"
        style={{
          background:
            'radial-gradient(circle, rgba(34,211,238,0.20) 0%, rgba(52,211,153,0.10) 48%, transparent 74%)',
        }}
      />
      <div
        className="absolute bottom-[-18%] left-[24%] h-[560px] w-[620px] rounded-full opacity-45 blur-[145px]"
        style={{
          background:
            'radial-gradient(circle, rgba(236,72,153,0.16) 0%, rgba(249,115,22,0.10) 42%, rgba(34,211,238,0.08) 64%, transparent 76%)',
        }}
      />
    </div>
  );
}
