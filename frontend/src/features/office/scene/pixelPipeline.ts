import {
  updatePixelCamera,
  clampPixelCameraTarget,
  type PixelFocusTween,
} from './pipeline/updateCamera';
import { applyPixelCameraFrustum } from './pipeline/applyPixelCameraFrustum';
import { createPixelPostprocessing } from './pipeline/createPixelPostprocessing';
import { createPixelControls } from './pipeline/createPixelControls';
import { createPixelRenderer } from './pipeline/createPixelRenderer';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OVERVIEW_POS, OVERVIEW_TARGET, MIN_ZOOM, MAX_ZOOM } from './pipeline/cameraConstants';

export interface PixelPipelineOptions {
  container: HTMLElement;
  scene: THREE.Scene;
  backgroundColor?: string;
  reducedMotion?: boolean;
  scrollPassthrough?: boolean;
  horizontalBiasRatio?: number;
}

export class PixelRenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.OrthographicCamera;
  readonly controls: MapControls;
  readonly composer: EffectComposer;
  readonly renderPass: RenderPass;
  readonly bloomPass: UnrealBloomPass;
  readonly outputPass: OutputPass;

  private readonly renderTarget: THREE.WebGLRenderTarget;
  private aspect = 16 / 9;
  private focusTween: PixelFocusTween | null = null;
  private reducedMotion: boolean;
  private readonly scrollPassthrough: boolean;
  private readonly horizontalBiasRatio: number;
  private readonly handleUserInterrupt: () => void;

  constructor(options: PixelPipelineOptions) {
    const {
      container,
      scene,
      backgroundColor,
      reducedMotion = false,
      scrollPassthrough = false,
      horizontalBiasRatio = 0,
    } = options;
    const resolvedBackgroundColor =
      backgroundColor ?? (scrollPassthrough ? '#09090b' : '#0d0d12');
    this.reducedMotion = reducedMotion;
    this.scrollPassthrough = scrollPassthrough;
    this.horizontalBiasRatio = horizontalBiasRatio;

    const width = Math.max(64, container.clientWidth);
    const height = Math.max(64, container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.aspect = width / height;

    const { renderer, canvas } = createPixelRenderer(container, width, height, dpr, resolvedBackgroundColor);
    this.renderer = renderer;

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 4, 96);
    this.applyCameraFrustum(width);
    this.camera.position.copy(OVERVIEW_POS);
    this.camera.lookAt(OVERVIEW_TARGET);

    this.controls = createPixelControls(this.camera, canvas, this.scrollPassthrough);

    const { renderTarget, composer, renderPass, bloomPass, outputPass } = createPixelPostprocessing(
      width, height, dpr, this.renderer, scene, this.camera,
    );
    this.renderTarget = renderTarget;
    this.composer = composer;
    this.renderPass = renderPass;
    this.bloomPass = bloomPass;
    this.outputPass = outputPass;

    this.handleUserInterrupt = () => {
      this.focusTween = null;
    };
    canvas.addEventListener('pointerdown', this.handleUserInterrupt, { passive: true });
    if (!this.scrollPassthrough) {
      canvas.addEventListener('wheel', this.handleUserInterrupt, { passive: true });
    }
  }

  private applyCameraFrustum(viewportWidth: number): void {
    applyPixelCameraFrustum(this.camera, viewportWidth, this.aspect, this.horizontalBiasRatio);
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  isFocusTweenActive(): boolean {
    return this.focusTween !== null;
  }

  resize(width: number, height: number): void {
    const safeW = Math.max(64, Math.floor(width));
    const safeH = Math.max(64, Math.floor(height));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.aspect = safeW / safeH;

    this.applyCameraFrustum(safeW);

    this.renderer.setPixelRatio(nextDpr);
    this.renderer.setSize(safeW, safeH, false);
    this.composer.setPixelRatio(nextDpr);
    this.composer.setSize(safeW, safeH);
    this.bloomPass.setSize(safeW, safeH);
  }

  focusWorldPoint(x: number, z: number, instant = false): void {
    const clampedX = THREE.MathUtils.clamp(x, -12, 12);
    const clampedZ = THREE.MathUtils.clamp(z, -8, 8);
    const nextTarget = new THREE.Vector3(clampedX, 0, clampedZ);
    const targetZoom = 1.45;

    if (instant || this.reducedMotion) {
      const offset = this.camera.position.clone().sub(this.controls.target);
      this.controls.target.copy(nextTarget);
      this.camera.position.copy(nextTarget).add(offset);
      this.camera.zoom = targetZoom;
      this.camera.updateProjectionMatrix();
      this.focusTween = null;
      return;
    }

    this.focusTween = {
      targetPos: nextTarget,
      targetZoom,
    };
  }

  resetOverview(instant = false): void {
    if (instant || this.reducedMotion) {
      this.controls.target.copy(OVERVIEW_TARGET);
      this.camera.position.copy(OVERVIEW_POS);
      this.camera.zoom = 1.0;
      this.camera.updateProjectionMatrix();
      this.focusTween = null;
      return;
    }

    this.camera.position.copy(OVERVIEW_POS);
    this.focusTween = {
      targetPos: OVERVIEW_TARGET.clone(),
      targetZoom: 1.0,
    };
  }

  zoomBy(factor: number): void {
    this.focusTween = null;
    this.camera.zoom = THREE.MathUtils.clamp(
      this.camera.zoom * factor,
      MIN_ZOOM,
      MAX_ZOOM,
    );
    this.camera.updateProjectionMatrix();
  }

  update(delta: number): void {
    this.focusTween = updatePixelCamera(this.focusTween, this.camera, this.controls, delta);
    this.controls.update(delta);
    clampPixelCameraTarget(this.camera, this.controls);
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handleUserInterrupt);
    if (!this.scrollPassthrough) {
      canvas.removeEventListener('wheel', this.handleUserInterrupt);
    }

    this.controls.dispose();
    this.renderPass.dispose?.();
    this.bloomPass.dispose();
    this.outputPass.dispose?.();
    this.renderTarget.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();

    if (canvas.parentNode) {
      canvas.parentNode.removeChild(canvas);
    }
  }
}
