import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec2 uPointer;
  uniform float uPointerStrength;
  uniform float uScroll;
  attribute float aScale;
  attribute float aSeed;
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec3 pos = position;

    // Multi-layered organic 3D undulating wave modulated by scroll depth
    float t = uTime * 0.22 + uScroll * 2.4;
    float w1 = sin(pos.x * 0.45 + t + aSeed * 0.3) * cos(pos.y * 0.38 - t * 0.8);
    float w2 = sin(pos.y * 0.62 - t * 1.1 + pos.x * 0.25) * 0.65;
    float w3 = cos(pos.x * 0.9 - pos.y * 0.7 + t * 0.6) * 0.35;

    float wave = w1 + w2 + w3;
    pos.z += wave * 1.25;
    pos.x += sin(pos.y * 0.4 + t * 0.7) * 0.32;
    pos.y += cos(pos.x * 0.35 - t * 0.6) * 0.26 + uScroll * 0.9;

    // Physical cursor wave crest ripple in world space
    vec2 diff = pos.xy - uPointer;
    float distSq = dot(diff, diff);
    float distToPointer = sqrt(distSq);
    float pointerInfluence = exp(-distSq * 0.25) * uPointerStrength;
    float ripple = sin(distToPointer * 2.2 - uTime * 2.8) * 0.32 + 0.85;
    pos.z += pointerInfluence * ripple * 1.45;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float dist = max(1.0, -mvPosition.z);
    float crestScale = 1.0 + pointerInfluence * 0.55;
    gl_PointSize = clamp((aScale * crestScale * uPixelRatio * 18.0) / dist, 1.0, 4.8);

    float ridge = smoothstep(-1.2, 1.6, wave + pointerInfluence * 0.8);
    vAlpha = mix(0.09, 0.70, ridge) * smoothstep(23.0, 6.0, dist);
    vAlpha = clamp(vAlpha + pointerInfluence * 0.24, 0.08, 0.88);
    vWarmth = clamp(pointerInfluence * 1.15, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    vec3 crispWhite = vec3(1.0, 1.0, 1.0);
    vec3 warmAmber = vec3(0.984, 0.573, 0.235);
    vec3 color = mix(crispWhite, warmAmber, vWarmth * 0.78);

    float core = smoothstep(0.5, 0.08, d);
    gl_FragColor = vec4(color, core * vAlpha);
  }
`;

const GRID_COLS = 160;
const GRID_ROWS = 105;
const SPAN_X = 22;
const SPAN_Y = 14;
const CAMERA_FOV = 48;
const CAMERA_Z = 10.5;
const FIELD_TILT_X = -0.18;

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
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, width / height, 0.1, 50);
    camera.position.set(0, 0, CAMERA_Z);

    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const count = GRID_COLS * GRID_ROWS; // 16,800 particles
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
    let targetScroll = 0;
    let smoothedScroll = 0;

    const uTime = { value: 0 };
    const uPixelRatio = { value: pixelRatio };
    const uPointer = { value: smoothedPointer };
    const uPointerStrength = { value: 0 };
    const uScroll = { value: 0 };

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uTime,
        uPixelRatio,
        uPointer,
        uPointerStrength,
        uScroll,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.rotation.x = FIELD_TILT_X;
    scene.add(points);

    const timer = new THREE.Timer();
    timer.connect(document);

    const halfViewHeight = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV * 0.5)) * CAMERA_Z;
    const cosTilt = Math.cos(FIELD_TILT_X);

    const computeScrollRatio = () => {
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (maxScroll <= 0) return 0;
      return THREE.MathUtils.clamp(window.scrollY / maxScroll, 0, 1);
    };
    targetScroll = computeScrollRatio();
    smoothedScroll = targetScroll;
    uScroll.value = smoothedScroll;

    const handlePointerMove = (event: PointerEvent) => {
      const nx = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = -((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      const aspect = width / Math.max(1, height);
      const worldX = nx * halfViewHeight * aspect;
      const worldY = (ny * halfViewHeight) / Math.max(0.5, cosTilt);
      targetPointer.set(worldX, worldY - smoothedScroll * 0.9);
      targetPointerStrength = 1;
    };

    const handlePointerLeave = () => {
      targetPointerStrength = 0;
    };

    const handleScroll = () => {
      targetScroll = computeScrollRatio();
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
      targetScroll = computeScrollRatio();
      if (reducedMotion || document.hidden) {
        renderer.render(scene, camera);
      }
    };

    const renderFrame = (timestamp?: number) => {
      timer.update(timestamp);
      const delta = Math.min(timer.getDelta(), 0.05);
      const lerpAlpha = 1 - Math.exp(-delta * 6.5);

      if (!reducedMotion) {
        uTime.value = timer.getElapsed();
        smoothedPointer.lerp(targetPointer, lerpAlpha);
        smoothedPointerStrength = THREE.MathUtils.lerp(
          smoothedPointerStrength,
          targetPointerStrength,
          lerpAlpha,
        );
        smoothedScroll = THREE.MathUtils.lerp(smoothedScroll, targetScroll, lerpAlpha);
        uPointerStrength.value = smoothedPointerStrength;
        uScroll.value = smoothedScroll;
      }

      renderer.render(scene, camera);
    };

    const syncLoopState = () => {
      if (reducedMotion) {
        renderer.setAnimationLoop(null);
        uTime.value = 0;
        uPointerStrength.value = 0;
        uScroll.value = computeScrollRatio();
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
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    motionQuery.addEventListener('change', handleMotionChange);

    syncLoopState();

    return () => {
      renderer.setAnimationLoop(null);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('scroll', handleScroll);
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
    />
  );
}
