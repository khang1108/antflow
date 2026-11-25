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
  varying float vPointerProximity;

  void main() {
    vec3 pos = position;

    // Slow kinetic silver-zinc undulation
    float t = uTime * 0.18;
    float w1 = sin(pos.x * 0.34 + t + aSeed * 0.3) * cos(pos.y * 0.32 - t * 0.75);
    float w2 = sin(pos.y * 0.46 - t * 0.8 + pos.x * 0.2) * 0.45;
    float wave = w1 + w2;

    pos.z += wave * 0.85;
    pos.x += sin(pos.y * 0.3 + t * 0.5) * 0.16;
    pos.y += cos(pos.x * 0.28 - t * 0.45) * 0.14;

    // Gentle mouse-responsive wave crest
    vec2 pointerWorld = vec2(uPointer.x * 9.5, uPointer.y * 6.0);
    vec2 toPoint = pos.xy - pointerWorld;
    float pointerDist = length(toPoint);
    float pointerInfluence = exp(-pointerDist * pointerDist * 0.14) * uPointerStrength;
    float ripple = sin(pointerDist * 1.9 - uTime * 2.4) * pointerInfluence;

    vec2 pushDir = pointerDist > 0.0001 ? toPoint / pointerDist : vec2(0.0);
    pos.xy += pushDir * (pointerInfluence * 0.28);
    pos.z += pointerInfluence * 0.65 + ripple * 0.3;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float dist = max(1.0, -mvPosition.z);
    float sizeBoost = 1.0 + pointerInfluence * 0.45;
    gl_PointSize = clamp((aScale * sizeBoost * uPixelRatio * 26.0) / dist, 1.8, 5.2);

    float ridge = smoothstep(-1.1, 1.35, wave + pointerInfluence * 0.7);
    vAlpha = mix(0.18, 0.52, ridge) * smoothstep(24.0, 6.0, dist);
    vAlpha = clamp(vAlpha + pointerInfluence * 0.22, 0.12, 0.72);
    vElevation = clamp((wave + 1.45) / 2.9, 0.0, 1.0);
    vPointerProximity = pointerInfluence;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying float vElevation;
  varying float vPointerProximity;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Monochrome zinc-700 (#71717a) to cool silver zinc-300 (#d4d4d8)
    vec3 zincMuted = vec3(0.443, 0.443, 0.478);
    vec3 silverCool = vec3(0.831, 0.831, 0.847);

    float toneMix = clamp(vElevation * 0.72 + vPointerProximity * 0.45, 0.0, 1.0);
    vec3 color = mix(zincMuted, silverCool, toneMix);

    float disc = smoothstep(0.5, 0.16, d);
    gl_FragColor = vec4(color, disc * vAlpha);
  }
`;

const GRID_COLS = 22;
const GRID_ROWS = 16;
const SPAN_X = 19;
const SPAN_Y = 12;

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
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 50);
    camera.position.set(0, 0, 11.5);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(0x09090b, 1);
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

        positions[idx * 3] = u * SPAN_X;
        positions[idx * 3 + 1] = v * SPAN_Y;
        positions[idx * 3 + 2] = 0;

        scales[idx] = 0.85 + ((r + c) % 3) * 0.12;
        seeds[idx] = ((r * GRID_COLS + c) * 0.37) % (Math.PI * 2);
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
      blending: THREE.NormalBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.rotation.x = -0.14;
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
      const lerpAlpha = 1 - Math.exp(-delta * 6);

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
        uTime.value = 0;
        uPointerStrength.value = 0;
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
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#09090b]"
    />
  );
}
