import * as THREE from 'three';

export const COMET_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const COMET_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uSpeed;
  uniform float uRepeats;
  uniform float uIntensity;

  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    float facing = clamp(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 0.0, 1.0);
    float tubeSoftness = smoothstep(0.06, 0.85, facing);
    float uvWrapSoftness = 0.85 + 0.15 * sin(vUv.y * 6.2831853);
    float radialCore = mix(0.42, 1.0, tubeSoftness) * uvWrapSoftness;

    float phase = fract(vUv.x * uRepeats - uTime * uSpeed);
    float tail = pow(phase, 5.0);
    float head = smoothstep(0.87, 0.985, phase) * (1.0 - smoothstep(0.985, 1.0, phase));

    float baseFiber = 0.34 * radialCore;
    float pulseEnergy = (tail * 0.95 + head * 1.45) * tubeSoftness;

    vec3 coreColor = uColor * (baseFiber + pulseEnergy * 0.88) * uIntensity;
    vec3 hotTip = mix(uColor, vec3(1.0), 0.65) * head * 0.9 * uIntensity * tubeSoftness;
    vec3 finalColor = coreColor + hotTip;

    float endFade = smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.975, vUv.x);
    float alpha = clamp((0.52 + pulseEnergy * 0.48) * radialCore * endFade, 0.0, 1.0);

    gl_FragColor = vec4(finalColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createCometShaderMaterial(
  colorHex: string,
  speed: number,
  repeats: number,
  intensity: number,
  additive: boolean,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uSpeed: { value: speed },
      uRepeats: { value: repeats },
      uIntensity: { value: intensity },
    },
    vertexShader: COMET_VERTEX_SHADER,
    fragmentShader: COMET_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
