import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { CampusResources } from './createCampusResources';

export function createCampusBloom({
  renderer,
  scene,
  camera,
  dpr,
}: CampusResources) {
  let bloomPipeline: {
    renderTarget: THREE.WebGLRenderTarget;
    composer: EffectComposer;
    renderPass: RenderPass;
    bloomPass: UnrealBloomPass;
    outputPass: OutputPass;
  } | null = null;

  const ensureBloomPipeline = (w: number, h: number) => {
    if (bloomPipeline) return bloomPipeline;
    const halfW = Math.max(64, Math.floor(w * 0.5));
    const halfH = Math.max(64, Math.floor(h * 0.5));
    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(64, Math.floor(w * dpr)),
      Math.max(64, Math.floor(h * dpr)),
      {
        samples: 2,
        type: THREE.HalfFloatType,
      },
    );
    const composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(halfW, halfH),
      0.14,
      0.32,
      0.96,
    );
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
    bloomPipeline = { renderTarget, composer, renderPass, bloomPass, outputPass };
    return bloomPipeline;
  };

  const disposeBloomPipeline = () => {
    if (!bloomPipeline) return;
    bloomPipeline.renderPass.dispose?.();
    bloomPipeline.bloomPass.dispose();
    bloomPipeline.outputPass.dispose?.();
    bloomPipeline.renderTarget.dispose();
    bloomPipeline.composer.dispose();
    bloomPipeline = null;
  };

  const resize = (safeW: number, safeH: number, nextDpr: number) => {
    if (bloomPipeline) {
      bloomPipeline.composer.setPixelRatio(nextDpr);
      bloomPipeline.composer.setSize(safeW, safeH);
      bloomPipeline.bloomPass.setSize(
        Math.max(64, Math.floor(safeW * 0.5)),
        Math.max(64, Math.floor(safeH * 0.5)),
      );
    }
  };

  return { ensureBloomPipeline, disposeBloomPipeline, resize, hasPipeline: () => bloomPipeline !== null };
}

export type CampusBloom = ReturnType<typeof createCampusBloom>;
