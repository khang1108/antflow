import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export function createPixelPostprocessing(
  width: number,
  height: number,
  dpr: number,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.OrthographicCamera,
) {
  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(64, Math.floor(width * dpr)),
    Math.max(64, Math.floor(height * dpr)),
    {
      samples: 4,
      type: THREE.HalfFloatType,
    },
  );

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(dpr);
  composer.setSize(width, height);

  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.12,
    0.32,
    0.98,
  );
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  bloomPass.setSize(width, height);
  composer.addPass(outputPass);

  return { renderTarget, composer, renderPass, bloomPass, outputPass };
}
