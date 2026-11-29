import { useEffect, useRef } from 'react';
import { gsap, prefersReducedMotion } from '../motion/landingMotion';
import { hideBrokenImage } from '../data/hideBrokenImage';

export interface FrameHotspot {
  /** Position over the screenshot, in percent of its width and height. */
  x: number;
  y: number;
  title: string;
  body: string;
  /** Which side the callout opens toward. */
  side?: 'left' | 'right';
}

interface ProductFrameProps {
  id: string;
  pill?: string;
  title: string;
  titleAccent: string;
  address: string;
  image: { src: string; alt: string; width: number; height: number };
  caption: string;
  hotspots?: readonly FrameHotspot[];
  glow?: boolean;
}

/** A centred headline over a browser-framed screenshot that tilts upright on scroll. */
export function ProductFrame({
  id,
  pill,
  title,
  titleAccent,
  address,
  image,
  caption,
  hotspots = [],
  glow = false,
}: ProductFrameProps) {
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        frame,
        { rotateX: 22, scale: 0.9, opacity: 0.6 },
        {
          rotateX: 0,
          scale: 1,
          opacity: 1,
          ease: 'none',
          scrollTrigger: { trigger: frame, start: 'top 95%', end: 'top 25%', scrub: true },
        },
      );
      gsap.fromTo(
        frame.querySelector('.shot-img'),
        { clipPath: 'inset(0% 0% 38% 0%)' },
        {
          clipPath: 'inset(0% 0% 0% 0%)',
          ease: 'none',
          scrollTrigger: { trigger: frame, start: 'top 90%', end: 'top 30%', scrub: true },
        },
      );
    }, frame);
    return () => ctx.revert();
  }, []);

  return (
    <section className={glow ? 'section glow' : 'section'} id={id}>
      <div className="wrap center">
        {pill && <p className="pill">{pill}</p>}
        <h2 className="h2">
          {title} <span className="silver">{titleAccent}</span>
        </h2>
      </div>
      <div className="wrap frame-stage">
        <div className="frame" ref={frameRef}>
          <div className="frame-bar">
            <span>{address}</span>
          </div>
          <div className="shot">
            <img
              className="shot-img"
              src={image.src}
              alt={image.alt}
              width={image.width}
              height={image.height}
              loading="lazy"
              onError={hideBrokenImage}
            />
            {hotspots.map((spot, i) => (
              <button
                type="button"
                key={spot.title}
                className={spot.side === 'left' ? 'spot left' : 'spot'}
                style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
                aria-label={`${spot.title}: ${spot.body}`}
              >
                <span className="spot-dot" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="spot-card" aria-hidden="true">
                  <b>{spot.title}</b>
                  {spot.body}
                </span>
              </button>
            ))}
          </div>
          {hotspots.length > 0 && (
            <ol className="spot-list" aria-hidden="true">
              {hotspots.map((spot) => (
                <li key={spot.title}>
                  <b>{spot.title}</b> {spot.body}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
      <p className="wrap under">{caption}</p>
    </section>
  );
}
