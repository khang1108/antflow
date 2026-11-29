import { useEffect, useRef, useState } from 'react';
import { MARK_SRC } from '../data/landingContent';
import { prefersReducedMotion } from '../motion/landingMotion';

const SEEN_KEY = 'antflow.landing.booted';
const BOOT_LINES = [
  'loading job descriptions · 8/8',
  'binding capability grants · deny-first',
  'arming approval gate · human signature required',
  'night shift online',
] as const;
const DURATION_MS = 1500;

function shouldBoot(): boolean {
  if (typeof window === 'undefined' || prefersReducedMotion()) return false;
  try {
    return window.sessionStorage.getItem(SEEN_KEY) !== '1';
  } catch {
    return false;
  }
}

/**
 * A short ops-terminal boot sequence on the first visit of a session: a
 * counter, four boot lines, then a wipe that reveals the hero. Purely
 * decorative (aria-hidden); the page underneath is already rendered and
 * reachable. Click or any key skips it.
 */
export function Preloader() {
  const [visible, setVisible] = useState(shouldBoot);
  const [leaving, setLeaving] = useState(false);
  const countRef = useRef<HTMLSpanElement>(null);
  const [line, setLine] = useState(0);

  useEffect(() => {
    if (!visible) return;
    try {
      window.sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      // Storage blocked: the boot simply plays again next visit.
    }
    const root = document.documentElement;
    root.classList.add('af-booting');
    let frame = 0;
    let exitTimer = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / DURATION_MS);
      const eased = 1 - Math.pow(1 - p, 3);
      if (countRef.current) countRef.current.textContent = String(Math.round(eased * 100)).padStart(3, '0');
      setLine(Math.min(BOOT_LINES.length - 1, Math.floor(p * BOOT_LINES.length)));
      if (p < 1) frame = requestAnimationFrame(tick);
      else finish();
    };
    const finish = () => {
      cancelAnimationFrame(frame);
      root.classList.remove('af-booting');
      setLeaving(true);
      exitTimer = window.setTimeout(() => setVisible(false), 750);
    };
    const skip = () => finish();
    frame = requestAnimationFrame(tick);
    window.addEventListener('keydown', skip, { once: true });
    window.addEventListener('pointerdown', skip, { once: true });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(exitTimer);
      window.removeEventListener('keydown', skip);
      window.removeEventListener('pointerdown', skip);
      root.classList.remove('af-booting');
    };
  }, [visible]);

  if (!visible) return null;
  return (
    <div className={leaving ? 'boot out' : 'boot'} aria-hidden="true">
      <div className="boot-in">
        <img src={MARK_SRC} alt="" width={22} height={36} />
        <div className="boot-lines">
          {BOOT_LINES.slice(0, line + 1).map((text, i) => (
            <p key={text} className={i === line ? 'now' : undefined}>
              <span>{i === BOOT_LINES.length - 1 ? '→' : '✓'}</span>
              {text}
            </p>
          ))}
        </div>
      </div>
      <span className="boot-count" ref={countRef}>
        000
      </span>
      <span className="boot-bar" />
    </div>
  );
}
