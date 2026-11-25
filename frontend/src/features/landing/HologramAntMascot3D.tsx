import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import mascotGlbUrl from '../../assets/dws-ant-3d/DWS_Ant_Tall_MultiJoint.glb?url';

interface JointRig {
  node: THREE.Object3D;
  baseX: number;
  baseY: number;
  curX: number;
  curY: number;
}

interface GateNodeSpec {
  color: number;
  ringIndex: 0 | 1;
  angle: number;
  radius: number;
  size: number;
}

// 7 Trust Gates (G1-G7) distributed across the 2 tilted holographic orbital rings
const TRUST_GATE_NODES: readonly GateNodeSpec[] = [
  { color: 0x22d3ee, ringIndex: 0, angle: 0.0, radius: 1.06, size: 0.042 },
  { color: 0x34d399, ringIndex: 0, angle: (Math.PI * 2) / 4, radius: 1.06, size: 0.04 },
  { color: 0xfb923c, ringIndex: 0, angle: Math.PI, radius: 1.06, size: 0.042 },
  { color: 0xa78bfa, ringIndex: 0, angle: (Math.PI * 3) / 2, radius: 1.06, size: 0.04 },
  { color: 0x22d3ee, ringIndex: 1, angle: 0.4, radius: 0.92, size: 0.038 },
  { color: 0xec4899, ringIndex: 1, angle: 0.4 + (Math.PI * 2) / 3, radius: 0.92, size: 0.04 },
  { color: 0x34d399, ringIndex: 1, angle: 0.4 + (Math.PI * 4) / 3, radius: 0.92, size: 0.038 },
];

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
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 0.34, 2.58);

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
    renderer.toneMappingExposure = 0.96;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const roomEnvironment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(roomEnvironment, 0.04).texture;
    roomEnvironment.dispose();
    scene.environment = envTexture;
    scene.environmentIntensity = 0.32;

    // Prismatic cyber lighting: soft white key + cyan/magenta rims + solar orange accent
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
    keyLight.position.set(2.0, 3.2, 3.4);
    scene.add(keyLight);

    const cyanRim = new THREE.DirectionalLight(0x22d3ee, 2.2);
    cyanRim.position.set(-3.2, 1.4, -2.1);
    scene.add(cyanRim);

    const magentaRim = new THREE.DirectionalLight(0xec4899, 1.9);
    magentaRim.position.set(3.2, 1.0, -2.4);
    scene.add(magentaRim);

    const orangeAccent = new THREE.DirectionalLight(0xfb923c, 1.15);
    orangeAccent.position.set(1.8, -1.2, 2.6);
    scene.add(orangeAccent);

    const renderTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    const composer = new EffectComposer(renderer, renderTarget);
    composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    renderPass.clearColor = new THREE.Color(0x000000);
    renderPass.clearAlpha = 0;
    composer.addPass(renderPass);

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.65,
      0.35,
      0.78,
    );
    composer.addPass(bloomPass);

    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    const pivot = new THREE.Group();
    scene.add(pivot);

    // Holographic orbital shield (2 tilted rings + 7 Trust Gate G1-G7 nodes)
    const orbitalRig = new THREE.Group();
    orbitalRig.position.set(0, 0.34, 0);
    scene.add(orbitalRig);

    const ringPrimaryGroup = new THREE.Group();
    ringPrimaryGroup.rotation.set(Math.PI * 0.37, 0.24, -0.22);
    orbitalRig.add(ringPrimaryGroup);

    const ringSecondaryGroup = new THREE.Group();
    ringSecondaryGroup.rotation.set(-Math.PI * 0.33, -0.32, 0.28);
    orbitalRig.add(ringSecondaryGroup);

    const ringPrimaryGeo = new THREE.TorusGeometry(1.06, 0.0085, 16, 120);
    const ringPrimaryMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.55,
      roughness: 0.25,
      metalness: 0.7,
      transparent: true,
      opacity: 0.85,
    });
    const ringPrimaryMesh = new THREE.Mesh(ringPrimaryGeo, ringPrimaryMat);
    ringPrimaryGroup.add(ringPrimaryMesh);

    const ringSecondaryGeo = new THREE.TorusGeometry(0.92, 0.007, 16, 108);
    const ringSecondaryMat = new THREE.MeshStandardMaterial({
      color: 0xec4899,
      emissive: 0xec4899,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.7,
      transparent: true,
      opacity: 0.75,
    });
    const ringSecondaryMesh = new THREE.Mesh(ringSecondaryGeo, ringSecondaryMat);
    ringSecondaryGroup.add(ringSecondaryMesh);

    const orbitalGeometries: THREE.BufferGeometry[] = [ringPrimaryGeo, ringSecondaryGeo];
    const orbitalMaterials: THREE.Material[] = [ringPrimaryMat, ringSecondaryMat];
    const gateMeshes: THREE.Mesh[] = [];

    for (const spec of TRUST_GATE_NODES) {
      const nodeGeo = new THREE.SphereGeometry(spec.size, 16, 16);
      const nodeMat = new THREE.MeshStandardMaterial({
        color: spec.color,
        emissive: spec.color,
        emissiveIntensity: 2.1,
        roughness: 0.15,
        metalness: 0.3,
      });
      const nodeMesh = new THREE.Mesh(nodeGeo, nodeMat);
      nodeMesh.position.set(
        Math.cos(spec.angle) * spec.radius,
        Math.sin(spec.angle) * spec.radius,
        0,
      );
      if (spec.ringIndex === 0) {
        ringPrimaryGroup.add(nodeMesh);
      } else {
        ringSecondaryGroup.add(nodeMesh);
      }
      orbitalGeometries.push(nodeGeo);
      orbitalMaterials.push(nodeMat);
      gateMeshes.push(nodeMesh);
    }

    let mixer: THREE.AnimationMixer | null = null;
    let loadedModel: THREE.Object3D | null = null;
    const targetPointer = { x: 0, y: 0 };
    const joints: {
      head?: JointRig;
      neck?: JointRig;
      spine02?: JointRig;
      spine01?: JointRig;
    } = {};

    const handlePointerMove = (event: PointerEvent) => {
      const nx = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      targetPointer.x = nx;
      targetPointer.y = ny;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    let disposed = false;
    const timer = new THREE.Timer();
    timer.connect(document);

    const renderOnce = () => {
      composer.render();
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

        // Frame upper torso + head nicely with room for orbital Trust Gate rings
        const headNode = model.getObjectByName('BONE_Head');
        const frameTarget = new THREE.Vector3(0, 0.32, 0);
        if (headNode) {
          model.updateMatrixWorld(true);
          headNode.getWorldPosition(frameTarget);
          frameTarget.y -= 0.08;
        }
        camera.position.set(frameTarget.x, frameTarget.y + 0.05, 2.58);
        camera.lookAt(frameTarget);
        orbitalRig.position.copy(frameTarget);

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

        const frameScale = Math.min(2, delta * 60);
        const breatheX = Math.sin(elapsed * 1.6) * 0.014;
        const yaw = THREE.MathUtils.clamp(targetPointer.x, -1, 1);
        const pitch = THREE.MathUtils.clamp(targetPointer.y, -1, 1);

        const hasRig = Boolean(joints.head || joints.neck || joints.spine02);
        if (hasRig) {
          updateJoint(joints.head, yaw, pitch, 0.36, 0.2, 0.14 * frameScale, breatheX * 0.5);
          updateJoint(joints.neck, yaw, pitch, 0.2, 0.11, 0.095 * frameScale);
          updateJoint(joints.spine02, yaw, pitch, 0.16, 0.08, 0.055 * frameScale, breatheX);
          updateJoint(joints.spine01, yaw, pitch, 0.09, 0.04, 0.032 * frameScale);

          pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, yaw * 0.08, 0.025 * frameScale);
          pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, pitch * 0.03, 0.025 * frameScale);
        } else {
          const targetRotY = THREE.MathUtils.clamp(yaw * 0.5, -0.6, 0.6);
          const targetRotX = THREE.MathUtils.clamp(pitch * 0.25, -0.3, 0.3);
          pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, targetRotY, 0.08 * frameScale);
          pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, targetRotX, 0.08 * frameScale);
        }

        // Gentle orbital rotation & pulse for Trust Gate nodes
        ringPrimaryGroup.rotation.z = -0.22 + elapsed * 0.22;
        ringSecondaryGroup.rotation.z = 0.28 - elapsed * 0.18;
        orbitalRig.rotation.y = Math.sin(elapsed * 0.35) * 0.12;

        for (let i = 0; i < gateMeshes.length; i++) {
          const mesh = gateMeshes[i];
          if (!mesh) continue;
          const pulse = 1 + Math.sin(elapsed * 2.4 + i * 0.9) * 0.14;
          mesh.scale.setScalar(pulse);
        }
      }

      composer.render(delta);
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
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      composer.setSize(width, height);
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

      for (const geo of orbitalGeometries) {
        geo.dispose();
      }
      for (const mat of orbitalMaterials) {
        mat.dispose();
      }

      renderTarget.dispose();
      composer.dispose();
      envTexture.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div ref={containerRef} className="relative h-full w-full">
      {/* Crisp HUD corner badges */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-cyan-400/25 bg-black/60 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-cyan-200 backdrop-blur-md"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[#22d3ee] shadow-[0_0_8px_#22d3ee]" />
        G1–G7 ORBITAL SHIELD
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-pink-400/25 bg-black/60 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-pink-200 backdrop-blur-md"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[#34d399] motion-safe:animate-pulse" />
        3D NEURAL RIG · LIVE
      </div>

      {!loaded && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center font-mono text-xs uppercase tracking-widest text-white/45">
          Initializing Neural Rig…
        </div>
      )}
    </div>
  );
}
