import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import mascotGlbUrl from '../../../assets/dws-ant-3d/DWS_Ant_Tall_MultiJoint.glb?url';
import { createMascotScene } from './createMascotScene';
import { updateMascotPose, type JointRig } from './mascotPose';

export function initializeMascot(container: HTMLDivElement | null, setLoaded: (value: boolean) => void, setFailed: (value: boolean) => void) {
  if (!container) return;

  let disposed = false;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch {
    queueMicrotask(() => {
      if (disposed) return;
      setFailed(true);
      setLoaded(true);
    });
    return () => {
      disposed = true;
    };
  }

  const { reducedMotion, scene, camera, pmrem, room, envTarget, pivot } = createMascotScene(container, renderer);

  let mixer: THREE.AnimationMixer | null = null;
  const clock = new THREE.Clock();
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
  if (!reducedMotion) {
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
  }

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
          const action = mixer.clipAction(firstClip);
          action.play();
          if (reducedMotion) {
            mixer.update(0);
          }
        }
      }
      setLoaded(true);
      renderer.render(scene, camera);
    },
    undefined,
    () => {
      if (disposed) return;
      setFailed(true);
      setLoaded(true);
    },
  );

  const resizeObserver = new ResizeObserver(() => {
    if (!container || disposed) return;
    const width = container.clientWidth;
    const height = Math.max(1, container.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    if (reducedMotion) {
      renderer.render(scene, camera);
    }
  });
  resizeObserver.observe(container);

  let rafId = 0;
  let elapsed = 0;
  const animate = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    const delta = clock.getDelta();
    elapsed += delta;
    if (mixer) {
      mixer.update(delta);
    }

    updateMascotPose(pivot, joints, targetPointer, elapsed);
    renderer.render(scene, camera);
  };

  if (!reducedMotion) {
    animate();
  } else {
    renderer.render(scene, camera);
  }

  return () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    if (!reducedMotion) {
      window.removeEventListener('pointermove', handlePointerMove);
    }
    envTarget.dispose();
    room.dispose();
    pmrem.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };
}
