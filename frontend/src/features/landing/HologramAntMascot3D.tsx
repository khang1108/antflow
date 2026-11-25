import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import mascotGlbUrl from '../../assets/dws-ant-3d/DWS_Ant_Tall_MultiJoint.glb?url';

interface JointRig {
  node: THREE.Object3D;
  baseX: number;
  baseY: number;
  curX: number;
  curY: number;
}

const STAR_VERTEX_SHADER = /* glsl */ `
  uniform float uPixelRatio;
  attribute float aSize;
  attribute vec3 aColor;
  varying vec3 vColor;

  void main() {
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float dist = max(0.8, -mvPosition.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 14.0) / dist, 1.5, 5.5);
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float alpha = smoothstep(0.5, 0.08, d) * 0.82;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

const STARLIGHT_COUNT = 42;

export function HologramAntMascot3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    let isIntersecting = true;
    let width = Math.max(1, container.clientWidth);
    let height = Math.max(1, container.clientHeight);
    let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0, 0.36, 2.38);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const roomEnvironment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(roomEnvironment, 0.04).texture;
    roomEnvironment.dispose();
    scene.environment = envTexture;
    scene.environmentIntensity = 0.30;

    // Match LoginPage AntMascot3D studio lighting with subtle warm accent
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
    keyLight.position.set(2.2, 3.0, 3.5);
    scene.add(keyLight);

    const whiteRim = new THREE.DirectionalLight(0xffffff, 2.0);
    whiteRim.position.set(3.0, 1.2, -2.5);
    scene.add(whiteRim);

    const slateFill = new THREE.DirectionalLight(0x94a3b8, 0.55);
    slateFill.position.set(-3.0, -1.0, 2.0);
    scene.add(slateFill);

    const warmAccent = new THREE.DirectionalLight(0xfb923c, 0.45);
    warmAccent.position.set(-2.2, 1.8, 2.4);
    scene.add(warmAccent);

    const pivot = new THREE.Group();
    scene.add(pivot);

    // Orbital architectural rings & 42 floating 3D starlight particles
    const orbitalGroup = new THREE.Group();
    orbitalGroup.position.set(0, 0.24, 0);
    scene.add(orbitalGroup);

    const ringPrimaryGeometry = new THREE.TorusGeometry(0.86, 0.0045, 16, 128);
    const ringPrimaryMaterial = new THREE.MeshBasicMaterial({
      color: 0x52525b,
      transparent: true,
      opacity: 0.42,
    });
    const ringPrimary = new THREE.Mesh(ringPrimaryGeometry, ringPrimaryMaterial);
    ringPrimary.rotation.set(Math.PI * 0.38, Math.PI * 0.14, 0);
    orbitalGroup.add(ringPrimary);

    const ringAccentGeometry = new THREE.TorusGeometry(1.02, 0.0038, 16, 128);
    const ringAccentMaterial = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.42,
    });
    const ringAccent = new THREE.Mesh(ringAccentGeometry, ringAccentMaterial);
    ringAccent.rotation.set(-Math.PI * 0.31, -Math.PI * 0.22, Math.PI * 0.08);
    orbitalGroup.add(ringAccent);

    const starPositions = new Float32Array(STARLIGHT_COUNT * 3);
    const starSizes = new Float32Array(STARLIGHT_COUNT);
    const starColors = new Float32Array(STARLIGHT_COUNT * 3);
    const warmColor = new THREE.Color(0xfb923c);
    const coolColor = new THREE.Color(0xf4f4f5);

    for (let i = 0; i < STARLIGHT_COUNT; i++) {
      const theta = (i / STARLIGHT_COUNT) * Math.PI * 2 + (i % 5) * 0.23;
      const radius = 0.72 + ((i * 37) % 100) / 145;
      const heightOffset = (((i * 53) % 100) / 100 - 0.5) * 1.15;

      starPositions[i * 3] = Math.cos(theta) * radius;
      starPositions[i * 3 + 1] = heightOffset;
      starPositions[i * 3 + 2] = Math.sin(theta) * radius;

      starSizes[i] = 0.75 + ((i * 19) % 10) * 0.09;
      const c = i % 3 === 0 ? warmColor : coolColor;
      starColors[i * 3] = c.r;
      starColors[i * 3 + 1] = c.g;
      starColors[i * 3 + 2] = c.b;
    }

    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
    starGeometry.setAttribute('aColor', new THREE.BufferAttribute(starColors, 3));

    const starPixelRatioUniform = { value: pixelRatio };
    const starMaterial = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      uniforms: {
        uPixelRatio: starPixelRatioUniform,
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });

    const starPoints = new THREE.Points(starGeometry, starMaterial);
    orbitalGroup.add(starPoints);

    let mixer: THREE.AnimationMixer | null = null;
    let loadedModel: THREE.Object3D | null = null;
    const targetPointer = { x: 0, y: 0 };
    const joints: {
      head?: JointRig;
      neck?: JointRig;
      spine02?: JointRig;
      spine01?: JointRig;
    } = {};

    // Spring impulse state for click/pointerdown interaction
    let nodPos = 0;
    let nodVel = 0;
    let spinBoost = 0;

    const triggerImpulse = () => {
      if (reducedMotion) return;
      nodVel += 2.2;
      spinBoost = Math.min(spinBoost + 2.8, 5.2);
    };

    const handlePointerMove = (event: PointerEvent) => {
      const nx = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      targetPointer.x = nx;
      targetPointer.y = ny;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerdown', triggerImpulse, { passive: true });

    let disposed = false;
    const timer = new THREE.Timer();
    timer.connect(document);

    const renderOnce = () => {
      renderer.render(scene, camera);
    };

    const loader = new GLTFLoader();
    loader.load(
      mascotGlbUrl,
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        loadedModel = model;

        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const scale = 2.0 / maxDim;
        model.scale.setScalar(scale);
        model.position.set(
          -center.x * scale,
          -center.y * scale,
          -center.z * scale,
        );

        const headNode = model.getObjectByName('BONE_Head');
        const headTarget = new THREE.Vector3(0, 0.36, 0);
        if (headNode) {
          model.updateMatrixWorld(true);
          headNode.getWorldPosition(headTarget);
        }
        camera.position.set(headTarget.x, headTarget.y - 0.06, 2.38);
        camera.lookAt(headTarget);
        orbitalGroup.position.set(headTarget.x, headTarget.y - 0.14, headTarget.z);

        pivot.add(model);

        const bindJoint = (name: string): JointRig | undefined => {
          const node = model.getObjectByName(name);
          if (!node) return undefined;
          return {
            node,
            baseX: node.rotation.x,
            baseY: node.rotation.y,
            curX: 0,
            curY: 0,
          };
        };
        joints.head = bindJoint('BONE_Head');
        joints.neck = bindJoint('BONE_Neck');
        joints.spine02 = bindJoint('BONE_Spine_02');
        joints.spine01 = bindJoint('BONE_Spine_01');

        if (gltf.animations.length > 0) {
          mixer = new THREE.AnimationMixer(model);
          const firstClip = gltf.animations[0];
          if (firstClip) {
            mixer.clipAction(firstClip).play();
          }
        }

        setLoaded(true);
        if (reducedMotion || document.hidden || !isIntersecting) {
          renderOnce();
        }
      },
      undefined,
      () => {
        if (!disposed) {
          setLoaded(true);
        }
      },
    );

    const updateJoint = (
      joint: JointRig | undefined,
      yaw: number,
      pitch: number,
      maxYaw: number,
      maxPitch: number,
      speed: number,
      extraX = 0,
    ) => {
      if (!joint) return;
      joint.curY = THREE.MathUtils.lerp(joint.curY, yaw * maxYaw, speed);
      joint.curX = THREE.MathUtils.lerp(joint.curX, pitch * maxPitch, speed);
      joint.node.rotation.y = joint.baseY + joint.curY;
      joint.node.rotation.x = joint.baseX + joint.curX + extraX;
    };

    const animateFrame = (timestamp?: number) => {
      timer.update(timestamp);
      const delta = Math.min(timer.getDelta(), 0.05);
      const elapsed = timer.getElapsed();

      if (!reducedMotion) {
        if (mixer) {
          mixer.update(delta);
        }

        // Damped spring nod physics on click
        const springForce = -52 * nodPos - 7.5 * nodVel;
        nodVel += springForce * delta;
        nodPos += nodVel * delta;
        spinBoost *= Math.exp(-delta * 2.2);

        const frameScale = Math.min(2, delta * 60);
        const breatheX = Math.sin(elapsed * 1.5) * 0.014;
        const yaw = THREE.MathUtils.clamp(targetPointer.x, -1, 1);
        const pitch = THREE.MathUtils.clamp(targetPointer.y, -1, 1);

        const hasRig = Boolean(joints.head || joints.neck || joints.spine02);
        if (hasRig) {
          updateJoint(
            joints.head,
            yaw,
            pitch,
            0.38,
            0.22,
            0.13 * frameScale,
            breatheX * 0.5 + nodPos * 0.42,
          );
          updateJoint(
            joints.neck,
            yaw,
            pitch,
            0.22,
            0.12,
            0.095 * frameScale,
            nodPos * 0.22,
          );
          updateJoint(joints.spine02, yaw, pitch, 0.16, 0.08, 0.055 * frameScale, breatheX);
          updateJoint(joints.spine01, yaw, pitch, 0.09, 0.04, 0.032 * frameScale);

          pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, yaw * 0.08, 0.025 * frameScale);
          pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, pitch * 0.03, 0.025 * frameScale);
        } else {
          const targetRotY = THREE.MathUtils.clamp(yaw * 0.5, -0.6, 0.6);
          const targetRotX = THREE.MathUtils.clamp(pitch * 0.25, -0.32, 0.32);
          pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, targetRotY, 0.08 * frameScale);
          pivot.rotation.x = THREE.MathUtils.lerp(
            pivot.rotation.x,
            targetRotX + nodPos * 0.25,
            0.08 * frameScale,
          );
        }

        // Orbital rings & starlight rotation with click spin boost
        const ringSpinDelta = delta * (0.35 + spinBoost * 1.45);
        ringPrimary.rotation.z += ringSpinDelta;
        ringAccent.rotation.z -= ringSpinDelta * 0.78;
        starPoints.rotation.y += delta * (0.18 + spinBoost * 0.9);
        starPoints.position.y = Math.sin(elapsed * 0.9) * 0.03;
      }

      renderer.render(scene, camera);
    };

    const syncLoopState = () => {
      if (reducedMotion) {
        renderer.setAnimationLoop(null);
        renderOnce();
        return;
      }
      if (document.hidden || !isIntersecting) {
        renderer.setAnimationLoop(null);
        return;
      }
      timer.reset();
      renderer.setAnimationLoop(animateFrame);
    };

    const resizeObserver = new ResizeObserver(() => {
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height);
      starPixelRatioUniform.value = pixelRatio;
      if (reducedMotion || document.hidden || !isIntersecting) {
        renderOnce();
      }
    });
    resizeObserver.observe(container);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        isIntersecting = entry.isIntersecting;
        syncLoopState();
      },
      { threshold: 0.05 },
    );
    intersectionObserver.observe(container);

    const handleVisibilityChange = () => {
      syncLoopState();
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      syncLoopState();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    motionQuery.addEventListener('change', handleMotionChange);

    syncLoopState();

    return () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', triggerImpulse);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      motionQuery.removeEventListener('change', handleMotionChange);
      timer.disconnect();
      timer.dispose();

      if (mixer) {
        mixer.stopAllAction();
      }

      if (loadedModel) {
        loadedModel.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const mat of mats) {
              if (!mat) continue;
              for (const value of Object.values(mat)) {
                if (value instanceof THREE.Texture) {
                  value.dispose();
                }
              }
              mat.dispose();
            }
          }
        });
      }

      ringPrimaryGeometry.dispose();
      ringPrimaryMaterial.dispose();
      ringAccentGeometry.dispose();
      ringAccentMaterial.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
      envTexture.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="Interactive 3D AntFlow security mascot"
      className="relative h-full w-full cursor-grab active:cursor-grabbing"
    >
      {!loaded && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm text-zinc-400">
          Loading 3D Mascot…
        </div>
      )}
    </div>
  );
}
