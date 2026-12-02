import * as THREE from 'three';

export function createPodDiagnosticsTexture(
  languageAccent: string,
  statusAccent: string,
): THREE.CanvasTexture {
  const w = 64;
  const h = 24;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#101016';
    ctx.fillRect(0, 0, w, h);

    // Header chrome + language badge + status indicator
    ctx.fillStyle = '#272836';
    ctx.fillRect(1, 1, w - 2, 4);
    ctx.fillStyle = languageAccent;
    ctx.fillRect(3, 2, 8, 2);
    ctx.fillStyle = '#e4e4e7';
    ctx.fillRect(13, 2, 14, 2);
    ctx.fillStyle = statusAccent;
    ctx.fillRect(w - 7, 2, 4, 2);

    // Left panel: AST mini-graph nodes
    ctx.fillStyle = '#1c1d27';
    ctx.fillRect(2, 7, 20, 15);
    ctx.fillStyle = '#525466';
    ctx.fillRect(6, 10, 12, 1);
    ctx.fillRect(11, 10, 1, 7);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(4, 9, 3, 3);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(16, 9, 3, 3);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(10, 16, 3, 3);

    // Center panel: Sandbox / Oracle telemetry waveforms
    ctx.fillStyle = '#1c1d27';
    ctx.fillRect(24, 7, 22, 15);
    const bars: readonly [number, number, string][] = [
      [26, 6, '#34d399'],
      [30, 10, '#38bdf8'],
      [34, 8, '#34d399'],
      [38, 12, '#fbbf24'],
      [42, 7, '#fb7185'],
    ];
    for (const [bx, bh, color] of bars) {
      ctx.fillStyle = color;
      ctx.fillRect(bx, 20 - bh, 2, bh);
    }

    // Right panel: Gatekeeper check strips
    ctx.fillStyle = '#1c1d27';
    ctx.fillRect(48, 7, 14, 15);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i === 3 ? statusAccent : '#34d399';
      ctx.fillRect(50, 9 + i * 3, 10 - i, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}
