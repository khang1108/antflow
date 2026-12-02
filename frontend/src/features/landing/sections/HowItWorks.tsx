import type { PointerEvent } from 'react';
import { HOW_IT_WORKS_CELLS } from '../data/landingContent';
import { RevealHeading } from '../components/RevealHeading';

function ArrowIcon() {
  return (
    <svg viewBox="0 0 30 30" fill="none" stroke="currentColor" strokeWidth={1.2} aria-hidden="true">
      <circle cx="15" cy="15" r="14.4" />
      <path d="M11 19l8-8M12 11h7v7" />
    </svg>
  );
}

/** Writes the cursor position into the hovered cell so its spotlight can follow it. */
function trackSpotlight(e: PointerEvent<HTMLDivElement>) {
  if (e.pointerType !== 'mouse' || !(e.target instanceof Element)) return;
  const cell = e.target.closest<HTMLElement>('.cell');
  if (!cell) return;
  const r = cell.getBoundingClientRect();
  cell.style.setProperty('--sx', `${e.clientX - r.left}px`);
  cell.style.setProperty('--sy', `${e.clientY - r.top}px`);
}

export function HowItWorks() {
  return (
    <section className="section" id="how">
      <div className="wrap">
        <RevealHeading text="Full capability to explore. Zero trust to verify." />
        <div className="split">
          <p className="lede">
            Agents get frontier models, scoped tools and a knowledge graph of your repositories.
            Everything they claim is then replayed by an independent judge and signed off by a person.
          </p>
        </div>
        <div className="grid" onPointerMove={trackSpotlight}>
          {HOW_IT_WORKS_CELLS.map((cell) => (
            <div className="cell" key={cell.label}>
              <ArrowIcon />
              <p className="lb">{cell.label}</p>
              <div>
                <h3>{cell.title}</h3>
                <p>{cell.body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
