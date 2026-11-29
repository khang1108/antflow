import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createAntStage, type AntStoryState } from './antStage';
import { MASCOT_BEATS } from '../../data/landingContent';
import { MeetBackdrop } from './MeetBackdrop';
import { prefersReducedMotion, useLandingLenis } from '../../motion/landingMotion';

const statusColor = (color: string): CSSProperties => ({ '--c': color }) as CSSProperties;

/**
 * One incident told in six beats while the section stays pinned. Scroll
 * progress through the 620vh section picks the active beat, fills the stage
 * timeline and drives the 3D ant's clip and camera shot.
 */
export function MascotStory() {
  const lenisRef = useLandingLenis();
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const storyState = useRef<AntStoryState>({ f: 0, active: 0 });
  const [active, setActive] = useState(0);
  const [antAvailable, setAntAvailable] = useState(true);

  // Scroll → active beat + timeline fill (fill is written directly to avoid a render per frame).
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const beatCount = MASCOT_BEATS.length;
    let pending = false;
    let frame = 0;
    const update = () => {
      const rect = section.getBoundingClientRect();
      const span = rect.height - window.innerHeight;
      const p = span > 0 ? Math.min(1, Math.max(0, -rect.top / span)) : 0;
      const f = Math.min(beatCount - 0.001, p * beatCount);
      const idx = Math.floor(f);
      storyState.current = { f, active: idx };
      buttonRefs.current.forEach((button, i) => {
        button?.style.setProperty('--fill', `${(Math.min(1, Math.max(0, f - i)) * 100).toFixed(1)}%`);
      });
      setActive(idx);
    };
    const onScroll = () => {
      if (pending) return;
      pending = true;
      frame = requestAnimationFrame(() => {
        pending = false;
        update();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', update);
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', update);
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return createAntStage({
      canvas,
      beats: MASCOT_BEATS,
      getState: () => storyState.current,
      reducedMotion: prefersReducedMotion(),
      onUnavailable: () => setAntAvailable(false),
    });
    // Re-run on failure so the cleanup stops the render loop of the dropped canvas.
  }, [antAvailable]);

  const goToBeat = (i: number) => {
    const section = sectionRef.current;
    if (!section) return;
    const top = section.getBoundingClientRect().top + window.scrollY;
    const span = section.offsetHeight - window.innerHeight;
    const y = top + (span * (i + 0.5)) / MASCOT_BEATS.length;
    const lenis = lenisRef.current;
    if (lenis) lenis.scrollTo(y);
    else window.scrollTo({ top: y, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };

  return (
    <section
      className="meet"
      id="meet"
      ref={sectionRef}
      aria-label="One incident, told by an AntFlow worker"
    >
      <div className="meet-stage">
        <div className="meet-bg" aria-hidden="true" />
        <MeetBackdrop active={active} />
        {antAvailable && (
          <canvas
            ref={canvasRef}
            className="ant"
            role="img"
            aria-label="The AntFlow ant acting out each stage of the incident"
          />
        )}
        <div className="meet-ui">
          <div className="wrap meet-top">
            <p className="pill">One incident · start to finish</p>
          </div>
          <div className="wrap meet-text">
            {MASCOT_BEATS.map((beat, i) => (
              <article
                key={beat.tag}
                className={i === active ? 'beat on' : 'beat'}
                style={statusColor(beat.color)}
                aria-hidden={i === active ? 'false' : 'true'}
              >
                <p className="who">{beat.who}</p>
                <h3>{beat.title}</h3>
                <p>{beat.body}</p>
                <code>
                  {beat.log.before}
                  <b>{beat.log.bold}</b>
                  {beat.log.after}
                </code>
              </article>
            ))}
          </div>
          <div className="wrap mtl" role="group" aria-label="Incident stages">
            {MASCOT_BEATS.map((beat, i) => (
              <button
                key={beat.tag}
                type="button"
                ref={(el) => {
                  buttonRefs.current[i] = el;
                }}
                style={statusColor(beat.color)}
                aria-label={`Stage ${i + 1}: ${beat.tag}`}
                aria-current={i === active ? 'step' : undefined}
                onClick={() => goToBeat(i)}
              >
                <span className="track">
                  <i />
                </span>
                <span className="lb">
                  <span>0{i + 1}</span>
                  {beat.tag}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
