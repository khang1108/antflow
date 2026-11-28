import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const OVERVIEW_POS = new THREE.Vector3(28, 23, 28);
const OVERVIEW_TARGET = new THREE.Vector3(0, 0, 0);
const BASE_FRUSTUM_HEIGHT = 19.5;
const MIN_ZOOM = 0.65;
const MAX_ZOOM = 2.4;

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
  private focusTween: {
    targetPos: THREE.Vector3;
    targetZoom: number;
  } | null = null;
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

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.setClearColor(resolvedBackgroundColor, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 4, 96);
    this.applyCameraFrustum(width);
    this.camera.position.copy(OVERVIEW_POS);
    this.camera.lookAt(OVERVIEW_TARGET);

    this.controls = new MapControls(this.camera, canvas);
    this.controls.target.copy(OVERVIEW_TARGET);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.minZoom = MIN_ZOOM;
    this.controls.maxZoom = MAX_ZOOM;
    this.controls.zoomSpeed = 0.9;
    this.controls.minPolarAngle = Math.PI / 5.5;
    this.controls.maxPolarAngle = Math.PI / 2.6;
    this.controls.minAzimuthAngle = -Math.PI / 6;
    this.controls.maxAzimuthAngle = Math.PI / 2 + Math.PI / 6;

    if (this.scrollPassthrough) {
      // Allow vertical wheel & mobile swipe scrolling to pass through to the host page.
      this.controls.enableZoom = false;
      canvas.style.touchAction = 'pan-y';
    }

    this.renderTarget = new THREE.WebGLRenderTarget(
      Math.max(64, Math.floor(width * dpr)),
      Math.max(64, Math.floor(height * dpr)),
      {
        samples: 4,
        type: THREE.HalfFloatType,
      },
    );

    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    this.renderPass = new RenderPass(scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.12,
      0.32,
      0.98,
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.bloomPass.setSize(width, height);
    this.composer.addPass(this.outputPass);

    this.handleUserInterrupt = () => {
      this.focusTween = null;
    };
    canvas.addEventListener('pointerdown', this.handleUserInterrupt, { passive: true });
    if (!this.scrollPassthrough) {
      canvas.addEventListener('wheel', this.handleUserInterrupt, { passive: true });
    }
  }

  private applyCameraFrustum(viewportWidth: number): void {
    const halfH = BASE_FRUSTUM_HEIGHT / 2;
    const halfW = halfH * this.aspect;
    const biasOffset =
      viewportWidth >= 1024 && this.horizontalBiasRatio !== 0
        ? -halfW * this.horizontalBiasRatio
        : 0;

    this.camera.left = -halfW + biasOffset;
    this.camera.right = halfW + biasOffset;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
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
    if (this.focusTween) {
      const alpha = 1 - Math.exp(-delta * 5.2);
      const offset = this.camera.position.clone().sub(this.controls.target);
      this.controls.target.lerp(this.focusTween.targetPos, alpha);
      this.camera.position.copy(this.controls.target).add(offset);
      this.camera.zoom = THREE.MathUtils.lerp(
        this.camera.zoom,
        this.focusTween.targetZoom,
        alpha,
      );
      this.camera.updateProjectionMatrix();

      if (
        this.controls.target.distanceTo(this.focusTween.targetPos) < 0.03 &&
        Math.abs(this.camera.zoom - this.focusTween.targetZoom) < 0.015
      ) {
        this.controls.target.copy(this.focusTween.targetPos);
        this.camera.zoom = this.focusTween.targetZoom;
        this.camera.updateProjectionMatrix();
        this.focusTween = null;
      }
    }

    this.controls.update(delta);

    // Clamp target within floor bounds while preserving camera offset
    const beforeX = this.controls.target.x;
    const beforeZ = this.controls.target.z;
    const clampedX = THREE.MathUtils.clamp(beforeX, -12, 12);
    const clampedZ = THREE.MathUtils.clamp(beforeZ, -8, 8);
    if (clampedX !== beforeX || clampedZ !== beforeZ || this.controls.target.y !== 0) {
      this.camera.position.x += clampedX - beforeX;
      this.camera.position.z += clampedZ - beforeZ;
      this.controls.target.set(clampedX, 0, clampedZ);
    }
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
