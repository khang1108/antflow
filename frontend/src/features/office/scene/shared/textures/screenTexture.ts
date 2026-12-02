import * as THREE from 'three';
import { makeCanvas, finalizePixelTexture } from './pixelCanvas';

export function createScreenTexture(
  variant:
    | 'code'
    | 'diff'
    | 'radar'
    | 'kanban'
    | 'docker'
    | 'scoreboard'
    | 'pr_launch'
    | 'arcade',
): THREE.CanvasTexture {
  const w = 48;
  const h = 28;
  const [canvas, ctx] = makeCanvas(w, h);
  if (ctx) {
    ctx.fillStyle = '#101016';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#262733';
    ctx.fillRect(1, 1, w - 2, 4);

    if (variant === 'code') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(3, 2, 4, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(9, 2, 4, 2);
      const lines = [
        [7, 18, '#38bdf8'],
        [10, 28, '#e4e4e7'],
        [13, 22, '#34d399'],
        [16, 30, '#fbbf24'],
        [19, 16, '#a1a1aa'],
        [22, 24, '#38bdf8'],
      ] as const;
      for (const [y, len, color] of lines) {
        ctx.fillStyle = '#525466';
        ctx.fillRect(3, y, 2, 1);
        ctx.fillStyle = color;
        ctx.fillRect(7, y, len, 1);
      }
    } else if (variant === 'diff') {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(3, 2, 7, 2);
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(3, 8, 28, 2);
      ctx.fillRect(3, 11, 20, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(3, 15, 34, 2);
      ctx.fillRect(3, 18, 26, 2);
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(3, 22, 18, 2);
    } else if (variant === 'radar') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(3, 2, 8, 2);
      // Concentric square radar rings & blips
      ctx.strokeStyle = '#1f536e';
      ctx.lineWidth = 1;
      ctx.strokeRect(6, 7, 18, 18);
      ctx.strokeRect(10, 11, 10, 10);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(14, 15, 2, 2);
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(19, 10, 2, 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(9, 20, 2, 2);
      // Right-hand feed bars
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i === 0 ? '#fb7185' : i < 3 ? '#fbbf24' : '#38bdf8';
        ctx.fillRect(28, 8 + i * 4, 15 - i * 2, 2);
      }
    } else if (variant === 'kanban') {
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(3, 2, 10, 2);
      const cols = [
        { x: 3, color: '#fb7185', cards: 3 },
        { x: 18, color: '#fbbf24', cards: 2 },
        { x: 33, color: '#34d399', cards: 3 },
      ];
      for (const col of cols) {
        ctx.fillStyle = '#1c1d27';
        ctx.fillRect(col.x, 7, 12, 19);
        for (let c = 0; c < col.cards; c++) {
          ctx.fillStyle = col.color;
          ctx.fillRect(col.x + 2, 9 + c * 5, 8, 3);
        }
      }
    } else if (variant === 'docker') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(3, 2, 9, 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(38, 2, 6, 2);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#1c1d27';
        ctx.fillRect(3, 7 + i * 5, 42, 4);
        ctx.fillStyle = i === 3 ? '#34d399' : '#38bdf8';
        ctx.fillRect(4, 8 + i * 5, 16 + i * 6, 2);
      }
    } else if (variant === 'scoreboard') {
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(3, 2, 10, 2);
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(20, 2, 8, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(35, 2, 10, 2);
      // Red vs Blue score columns + G1-G7 center strip
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(4, 9, 10, 12);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(34, 9, 10, 12);
      for (let g = 0; g < 7; g++) {
        ctx.fillStyle = g < 6 ? '#34d399' : '#fbbf24';
        ctx.fillRect(19, 7 + g * 3, 10, 2);
      }
    } else if (variant === 'pr_launch') {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(3, 2, 12, 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(34, 2, 10, 2);
      // PR card + TT-77 seal
      ctx.fillStyle = '#1c1d27';
      ctx.fillRect(3, 7, 26, 18);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(5, 9, 18, 2);
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(5, 13, 20, 2);
      ctx.fillRect(5, 17, 14, 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(32, 9, 12, 12);
      ctx.fillStyle = '#101016';
      ctx.fillRect(35, 12, 6, 6);
    } else {
      // 16-bit Retro Arcade pixel space shooter
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(3, 2, 10, 2);
      ctx.fillStyle = '#fb7185';
      for (const ax of [8, 16, 24, 32, 40]) {
        ctx.fillRect(ax - 2, 8, 4, 3);
      }
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(22, 21, 5, 3);
      ctx.fillRect(24, 19, 1, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(24, 13, 1, 4);
    }
  }
  return finalizePixelTexture(canvas);
}
