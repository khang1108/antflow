import { useEffect, useRef, type CSSProperties } from 'react';
import { prefersReducedMotion, ScrollTrigger } from '../motion/landingMotion';

const MANUAL_STEPS = ['Advisory published', 'Triage queue', 'Reproduce', 'Patch', 'Review', 'Deploy'] as const;
const ANTFLOW_STEPS: readonly { label: string; at: number }[] = [
  { label: 'Signal', at: 0 },
  { label: 'Proof', at: 18 },
  { label: 'Red vs Blue', at: 44 },
  { label: 'Your signature', at: 74 },
  { label: 'Draft PR', at: 100 },
];
const DEMO_MINUTES = 17;

const stepStyle = (at: number): CSSProperties => ({ left: `${at}%`, '--at': at }) as CSSProperties;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * The page's signature moment. While pinned, scroll first fills a long manual
 * remediation track ("Weeks."), then swaps to AntFlow's demo incident and
 * counts 00 → 17 minutes along a five-step track. Progress is written to CSS
 * variables, so scrubbing never re-renders React.
 */
export function ExposureWindow() {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const minutesRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage || prefersReducedMotion()) return;
    stage.classList.add('scrub');
    const trigger = ScrollTrigger.create({
      trigger: section,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: ({ progress }) => {
        const p1 = clamp01(progress / 0.42);
        const p2 = clamp01((progress - 0.52) / 0.4);
        stage.style.setProperty('--p1', p1.toFixed(4));
        stage.style.setProperty('--p2', p2.toFixed(4));
        stage.classList.toggle('fast', progress >= 0.48);
        if (minutesRef.current) {
          minutesRef.current.textContent = String(Math.round(p2 * DEMO_MINUTES)).padStart(2, '0');
        }
      },
    });
    return () => {
      trigger.kill();
      stage.classList.remove('scrub', 'fast');
    };
  }, []);

  return (
    <section className="window" id="window" ref={sectionRef} aria-labelledby="windowTitle">
      <div className="window-stage" ref={stageRef}>
        <div className="wrap">
          <p className="pill">The exposure window</p>
          <h2 id="windowTitle" className="sr-only">
            A typical fix takes weeks. AntFlow&apos;s demo incident took 17 minutes.
          </h2>

          <div className="window-row slow" aria-hidden="true">
            <p className="window-kicker">A typical fix takes</p>
            <p className="window-big">Weeks.</p>
            <div className="track">
              <span className="track-fill" />
              {MANUAL_STEPS.map((step, i) => (
                <span
                  key={step}
                  className="track-step"
                  style={stepStyle((i / (MANUAL_STEPS.length - 1)) * 100)}
                >
                  {step}
                </span>
              ))}
            </div>
            <p className="window-note">Manual path, illustrative. Every day in the queue is a day the hole is open.</p>
          </div>

          <div className="window-row quick" aria-hidden="true">
            <p className="window-kicker">AntFlow closed it in</p>
            <p className="window-big">
              <span ref={minutesRef}>{DEMO_MINUTES}</span>
              <span className="silver"> minutes.</span>
            </p>
            <div className="track">
              <span className="track-fill" />
              {ANTFLOW_STEPS.map((step) => (
                <span key={step.label} className="track-step" style={stepStyle(step.at)}>
                  {step.label}
                </span>
              ))}
            </div>
            <p className="window-note">
              One demo incident on svc-payments, <span className="mono">02:14 → 02:31</span>. A person signed
              the containment rule; merge stayed with the engineers.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
