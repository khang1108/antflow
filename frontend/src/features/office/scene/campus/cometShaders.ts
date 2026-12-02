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
    float radialCore = mix(0.45, 1.0, tubeSoftness);

    float phase = fract(vUv.x * uRepeats - uTime * uSpeed);
    float tail = pow(phase, 5.0);
    float head = smoothstep(0.87, 0.985, phase) * (1.0 - smoothstep(0.985, 1.0, phase));

    float baseFiber = 0.46 * radialCore;
    float pulseEnergy = (tail * 0.95 + head * 1.45) * tubeSoftness;

    vec3 finalColor = uColor * (baseFiber + pulseEnergy * 0.9) * uIntensity;
    float endFade = smoothstep(0.0, 0.03, vUv.x) * smoothstep(1.0, 0.97, vUv.x);
    float alpha = clamp((0.5 + pulseEnergy * 0.5) * radialCore * endFade, 0.0, 1.0);

    gl_FragColor = vec4(finalColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
