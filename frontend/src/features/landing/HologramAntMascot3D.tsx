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

function toBrushedMonochromeMaterial(material: THREE.Material) {
  if (!(material instanceof THREE.MeshStandardMaterial)) {
    return;
  }

  const hsl = { h: 0, s: 0, l: 0 };
  material.color.getHSL(hsl);
  const monochromeL = THREE.MathUtils.clamp(hsl.l * 0.92 + 0.08, 0.14, 0.72);
  material.color.setHSL(0.62, 0.03, monochromeL);

  if (material.emissiveIntensity > 0) {
    material.emissive.setHex(0xd4d4d8);
    material.emissiveIntensity = Math.min(material.emissiveIntensity, 0.22);
  }

  material.metalness = Math.max(material.metalness, 0.58);
  material.roughness = THREE.MathUtils.clamp(material.roughness, 0.3, 0.58);
  material.needsUpdate = true;
}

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
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0, 0.34, 2.42);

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
    renderer.toneMappingExposure = 1.02;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const roomEnvironment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(roomEnvironment, 0.04).texture;
    roomEnvironment.dispose();
    scene.environment = envTexture;
    scene.environmentIntensity = 0.42;

    // Clean monochrome studio lighting: neutral key + cool silver/zinc rims
    const keyLight = new THREE.DirectionalLight(0xf4f4f5, 1.55);
    keyLight.position.set(2.4, 3.4, 3.6);
    scene.add(keyLight);

    const silverRimLeft = new THREE.DirectionalLight(0xd4d4d8, 2.15);
    silverRimLeft.position.set(-3.2, 1.6, -2.2);
    scene.add(silverRimLeft);

    const zincRimRight = new THREE.DirectionalLight(0xa1a1aa, 1.45);
    zincRimRight.position.set(3.0, 1.0, -2.5);
    scene.add(zincRimRight);

    const graphiteFill = new THREE.DirectionalLight(0x71717a, 0.65);
    graphiteFill.position.set(0, -2.2, 2.4);
    scene.add(graphiteFill);

    const pivot = new THREE.Group();
    scene.add(pivot);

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
      renderer.render(scene, camera);
    };

    const loader = new GLTFLoader();
    loader.load(
      mascotGlbUrl,
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        loadedModel = model;

        model.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const mat of mats) {
              if (mat) {
                toBrushedMonochromeMaterial(mat);
              }
            }
          }
        });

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
        const frameTarget = new THREE.Vector3(0, 0.3, 0);
        if (headNode) {
          model.updateMatrixWorld(true);
          headNode.getWorldPosition(frameTarget);
          frameTarget.y -= 0.1;
        }
        camera.position.set(frameTarget.x, frameTarget.y + 0.04, 2.42);
        camera.lookAt(frameTarget);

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
        const breatheX = Math.sin(elapsed * 1.4) * 0.012;
        const yaw = THREE.MathUtils.clamp(targetPointer.x, -1, 1);
        const pitch = THREE.MathUtils.clamp(targetPointer.y, -1, 1);

        const hasRig = Boolean(joints.head || joints.neck || joints.spine02);
        if (hasRig) {
          updateJoint(joints.head, yaw, pitch, 0.34, 0.18, 0.12 * frameScale, breatheX * 0.5);
          updateJoint(joints.neck, yaw, pitch, 0.18, 0.1, 0.09 * frameScale);
          updateJoint(joints.spine02, yaw, pitch, 0.14, 0.07, 0.05 * frameScale, breatheX);
          updateJoint(joints.spine01, yaw, pitch, 0.08, 0.04, 0.03 * frameScale);

          pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, yaw * 0.07, 0.025 * frameScale);
          pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, pitch * 0.025, 0.025 * frameScale);
        } else {
          const targetRotY = THREE.MathUtils.clamp(yaw * 0.45, -0.55, 0.55);
          const targetRotX = THREE.MathUtils.clamp(pitch * 0.22, -0.28, 0.28);
          pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, targetRotY, 0.07 * frameScale);
          pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, targetRotX, 0.07 * frameScale);
        }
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
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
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
      aria-label="Monochrome brushed zinc and matte silver 3D AntFlow security automaton"
      className="relative h-full w-full"
    >
      {!loaded && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm text-zinc-400">
          Loading automaton…
        </div>
      )}
    </div>
  );
}
