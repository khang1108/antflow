import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { prefersReducedMotion } from '../motion/landingMotion';

const HOLD_MS = 1400;
const EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
});

function formatRemaining(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${d}d ${hh}:${mm}:${ss}`;
}

/**
 * "Signed by humans", made physical: the visitor presses and holds to arm an
 * example containment rule. Releasing early springs the progress back. Once
 * armed, the card shows the signature, a live seven-day expiry and the audit
 * lines AntFlow would write. Works with pointer and with Space/Enter.
 */
export function SignItDemo() {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const progress = useRef(0);
  const holding = useRef(false);
  const frame = useRef(0);
  const last = useRef(0);
  const [armedAt, setArmedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const paint = (p: number) => buttonRef.current?.style.setProperty('--hold', p.toFixed(4));

  const start = () => {
    if (armedAt !== null || holding.current) return;
    holding.current = true;
    cancelAnimationFrame(frame.current);
    last.current = 0;
    const decay = prefersReducedMotion() ? 1 : 2.5;
    // Fills while held; after release it keeps running only to spring back to zero.
    function step(t: number) {
      const dt = last.current ? t - last.current : 16;
      last.current = t;
      progress.current = holding.current
        ? Math.min(1, progress.current + dt / HOLD_MS)
        : Math.max(0, progress.current - (dt / HOLD_MS) * decay);
      paint(progress.current);
      if (progress.current >= 1) {
        holding.current = false;
        last.current = 0;
        setArmedAt(Date.now());
        return;
      }
      if (holding.current || progress.current > 0) frame.current = requestAnimationFrame(step);
      else last.current = 0;
    }
    frame.current = requestAnimationFrame(step);
  };
  const stop = () => {
    if (!holding.current) return;
    holding.current = false;
  };

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(() => {
    if (armedAt === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [armedAt]);

  const reset = () => {
    progress.current = 0;
    paint(0);
    setArmedAt(null);
    requestAnimationFrame(() => buttonRef.current?.focus());
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      start();
    }
  };
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      stop();
    }
  };

  const armed = armedAt !== null;
  const remaining = armed ? formatRemaining(armedAt + EXPIRY_MS - now) : null;
  const stamp = armed ? timeFormat.format(armedAt) : '';

  return (
    <section className="section sign" id="sign" aria-labelledby="signTitle">
      <div className="wrap sign-grid">
        <div className="sign-copy">
          <p className="pill">Human in the loop</p>
          <h2 id="signTitle" className="big sign-title">
            Nothing arms <span className="silver">until you sign.</span>
          </h2>
          <p className="lede">
            Workers can draft a block, a rollout or a pull request. Only a person can approve one.
            Try it: this is the only way an AntFlow containment rule ever goes live.
          </p>
          <ul className="sign-facts">
            <li>Single-use approval, bound to the exact rule fingerprint</li>
            <li>Expires within seven days, by design</li>
            <li>Every signature lands in the audit log</li>
          </ul>
        </div>

        <div className={armed ? 'rule armed' : 'rule'}>
          <div className="rule-head">
            <span className="rule-title">Containment rule</span>
            <span className="rule-example">Example</span>
            <span className="rule-status">
              {armed ? 'Armed · signed by you' : 'Pending approval'}
            </span>
          </div>
          <dl className="rule-body">
            <div>
              <dt>type</dt>
              <dd>block_signature</dd>
            </div>
            <div>
              <dt>target</dt>
              <dd>svc-payments · POST /v1/transfers</dd>
            </div>
            <div>
              <dt>match</dt>
              <dd>
                body contains <b>&quot;__proto__&quot;</b>
              </dd>
            </div>
            <div>
              <dt>replay</dt>
              <dd>0 of 500 recent requests matched</dd>
            </div>
            <div>
              <dt>expiry</dt>
              <dd>{armed ? `lifts in ${remaining}` : '≤ 7 days after arming'}</dd>
            </div>
          </dl>

          {armed ? (
            <div className="rule-after">
              <div className="rule-log">
                <p>
                  <span>{stamp}</span> audit · <b>containment.approved</b> · actor: you
                </p>
                <p>
                  <span>{stamp}</span> gateway · rule armed on svc-payments
                </p>
              </div>
              <button type="button" className="rule-reset" onClick={reset}>
                Revoke and try again
              </button>
            </div>
          ) : (
            <button
              ref={buttonRef}
              type="button"
              className="hold"
              aria-describedby="holdHint"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                start();
              }}
              onPointerUp={stop}
              onPointerCancel={stop}
              onLostPointerCapture={stop}
              onKeyDown={onKeyDown}
              onKeyUp={onKeyUp}
              onClick={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
            >
              <span className="hold-fill" aria-hidden="true" />
              <span className="hold-label">Hold to approve</span>
            </button>
          )}
          <p id="holdHint" className="rule-hint">
            {armed ? 'Rule armed. In the product this needs an org admin or a resolved incident to lift early.' : 'Press and hold for a second and a half.'}
          </p>
          <p className="sr-only" aria-live="polite">
            {armed ? 'Containment rule armed and signed by you. It lifts automatically in seven days.' : ''}
          </p>
        </div>
      </div>
    </section>
  );
}
