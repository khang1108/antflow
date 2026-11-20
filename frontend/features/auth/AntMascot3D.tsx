import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import mascotGlbUrl from '../../assets/dws-ant-3d/DWS_Ant_Tall_MultiJoint.glb?url';

export function AntMascot3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100,
    );
    camera.position.set(0, 0, 6.2);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    container.appendChild(renderer.domElement);

    // Subtle studio PBR reflections (dimmed so it blends into pure black)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    scene.environmentIntensity = 0.28;

    // Clean white key + rim lighting
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(2.2, 3.0, 3.5);
    scene.add(keyLight);

    const whiteRim = new THREE.DirectionalLight(0xffffff, 2.0);
    whiteRim.position.set(3.0, 1.2, -2.5);
    scene.add(whiteRim);

    const coolFill = new THREE.DirectionalLight(0x94a3b8, 0.55);
    coolFill.position.set(-3.0, -1.0, 2.0);
    scene.add(coolFill);

    const pivot = new THREE.Group();
    scene.add(pivot);

    let mixer: THREE.AnimationMixer | null = null;
    const clock = new THREE.Clock();
    const targetPointer = { x: 0, y: 0 };

    type JointRig = {
      node: THREE.Object3D;
      baseX: number;
      baseY: number;
      curX: number;
      curY: number;
    };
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
    const loader = new GLTFLoader();
    loader.load(
      mascotGlbUrl,
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;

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

        // Zoom in on the head only (hide the body below the frame)
        const headNode = model.getObjectByName('BONE_Head');
        const headTarget = new THREE.Vector3(0, 0.42, 0);
        if (headNode) {
          model.updateMatrixWorld(true);
          headNode.getWorldPosition(headTarget);
          headTarget.y += 0.04;
        }
        camera.position.set(headTarget.x, headTarget.y + 0.03, 2.04);
        camera.lookAt(headTarget);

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
      },
      undefined,
      () => {
        setLoaded(true);
      },
    );

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const width = container.clientWidth;
      const height = Math.max(1, container.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let elapsed = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const delta = clock.getDelta();
      elapsed += delta;
      if (mixer) {
        mixer.update(delta);
      }

      // Subtle breathing idle motion
      const breatheX = Math.sin(elapsed * 1.6) * 0.015;

      // Natural human-like follow-through: head turns first, then neck, chest, waist, and body subtly shifts
      const yaw = THREE.MathUtils.clamp(targetPointer.x, -1, 1);
      const pitch = THREE.MathUtils.clamp(targetPointer.y, -1, 1);

      const updateJoint = (
        joint: JointRig | undefined,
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

      const hasRig = Boolean(joints.head || joints.neck || joints.spine02);
      if (hasRig) {
        updateJoint(joints.head, 0.38, 0.22, 0.14, breatheX * 0.5);
        updateJoint(joints.neck, 0.22, 0.12, 0.095);
        updateJoint(joints.spine02, 0.18, 0.08, 0.055, breatheX);
        updateJoint(joints.spine01, 0.10, 0.04, 0.032);

        // Very subtle whole-body weight shift
        pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, yaw * 0.08, 0.02);
        pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, pitch * 0.03, 0.02);
      } else {
        const targetRotY = THREE.MathUtils.clamp(yaw * 0.55, -0.65, 0.65);
        const targetRotX = THREE.MathUtils.clamp(pitch * 0.28, -0.35, 0.35);
        pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, targetRotY, 0.08);
        pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, targetRotX, 0.08);
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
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
      {!loaded && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-white/40">
          Loading 3D Mascot…
        </div>
      )}
    </div>
  );
}
