import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aScale;
  attribute float aSeed;
  varying float vAlpha;

  void main() {
    vec3 pos = position;

    // Multi-layered organic wave / flow-field displacement
    float t = uTime * 0.22;
    float w1 = sin(pos.x * 0.45 + t + aSeed * 0.3) * cos(pos.y * 0.38 - t * 0.8);
    float w2 = sin(pos.y * 0.62 - t * 1.1 + pos.x * 0.25) * 0.65;
    float w3 = cos(pos.x * 0.9 - pos.y * 0.7 + t * 0.6) * 0.35;

    float wave = w1 + w2 + w3;
    pos.z += wave * 1.35;
    pos.x += sin(pos.y * 0.4 + t * 0.7) * 0.35;
    pos.y += cos(pos.x * 0.35 - t * 0.6) * 0.28;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Micro-dot sizing with subtle depth attenuation
    float dist = max(1.0, -mvPosition.z);
    gl_PointSize = clamp((aScale * uPixelRatio * 18.0) / dist, 1.0, 4.5);

    // Brighter along wave crests & ridges, softer in troughs
    float ridge = smoothstep(-1.2, 1.6, wave);
    vAlpha = mix(0.10, 0.72, ridge) * smoothstep(22.0, 6.0, dist);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Crisp micro-dot core with soft halo
    float core = smoothstep(0.5, 0.08, d);
    gl_FragColor = vec4(1.0, 1.0, 1.0, core * vAlpha);
  }
`;

export function TechMeshBackground() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, width / Math.max(1, height), 0.1, 50);
    camera.position.set(0, 0, 10.5);

    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    // High-density micro-dot point cloud
    const cols = 150;
    const rows = 100;
    const count = cols * rows;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const seeds = new Float32Array(count);

    const spanX = 22;
    const spanY = 14;

    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1) - 0.5;
        const v = r / (rows - 1) - 0.5;

        // Slight jitter so it feels organic rather than a rigid grid
        const jx = (Math.random() - 0.5) * (spanX / cols) * 1.4;
        const jy = (Math.random() - 0.5) * (spanY / rows) * 1.4;

        positions[idx * 3] = u * spanX + jx;
        positions[idx * 3 + 1] = v * spanY + jy;
        positions[idx * 3 + 2] = (Math.random() - 0.5) * 1.6;

        scales[idx] = 0.55 + Math.random() * 0.95;
        seeds[idx] = Math.random() * Math.PI * 2;
        idx++;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    // Slight tilt for 3D depth
    points.rotation.x = -0.18;
    scene.add(points);

    const handleResize = () => {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let rafId = 0;

    const animate = () => {
      if (!reducedMotion && material.uniforms.uTime) {
        material.uniforms.uTime.value = clock.getElapsedTime();
      }
      renderer.render(scene, camera);
      if (!reducedMotion) {
        rafId = requestAnimationFrame(animate);
      }
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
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
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
