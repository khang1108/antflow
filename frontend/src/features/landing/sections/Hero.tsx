import { useEffect, useRef } from 'react';
import { HERO_VIDEO_SRC } from '../data/landingContent';
import { gsap, prefersReducedMotion } from '../motion/landingMotion';
import { hideBrokenImage } from '../data/hideBrokenImage';
import { MagneticLink } from '../components/MagneticLink';
import { ShiftTicker } from '../components/ShiftTicker';

interface HeroProps {
  validEdits: string;
  injectionsBlocked: string;
}

export function Hero({ validEdits, injectionsBlocked }: HeroProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || prefersReducedMotion()) return;
    // Set imperatively: React does not reliably reflect `muted`, and browsers only
    // autoplay muted media.
    video.muted = true;
    void video.play().catch(() => {});
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    const content = contentRef.current;
    if (!section || !content || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.to(content, {
        yPercent: -18,
        opacity: 0,
        ease: 'none',
        scrollTrigger: { trigger: section, start: 'top top', end: 'bottom top', scrub: true },
      });
      gsap.to('.hero-grid', {
        yPercent: 12,
        ease: 'none',
        scrollTrigger: { trigger: section, start: 'top top', end: 'bottom top', scrub: true },
      });
    }, section);
    return () => ctx.revert();
  }, []);

  return (
    <section className="hero" id="top" ref={sectionRef}>
      <div className="hero-grain" aria-hidden="true" />
      <div className="hero-grid" aria-hidden="true">
        <div className="hero-grid-plane" />
        <span className="hero-scan" />
      </div>
      <video
        ref={videoRef}
        className="bgv"
        src={HERO_VIDEO_SRC}
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        tabIndex={-1}
        onError={hideBrokenImage}
      />
      <div className="wrap">
        <div className="hero-in" ref={contentRef} data-enter="">
          <h1 aria-label="Found in minutes. Signed by humans.">
            <span className="line" aria-hidden="true">
              <span>Found in minutes.</span>
            </span>
            <span className="line" aria-hidden="true">
              <span className="silver">Signed by humans.</span>
            </span>
          </h1>
          <p className="lede">
            Eight AI security workers watch your code and traffic around the clock. They find a
            vulnerability, prove it and contain it. A person approves every block, rollout and pull
            request.
          </p>
          <div className="actions">
            <MagneticLink href="#meet" variant="main">
              Meet the team
            </MagneticLink>
            <MagneticLink href="#sign" variant="line">
              Try the approval
            </MagneticLink>
          </div>
          <div className="stats">
            <p>
              <b>8</b>core workers
            </p>
            <p>
              <b>{validEdits}</b>edits land valid
            </p>
            <p>
              <b>{injectionsBlocked}</b>injections blocked
            </p>
          </div>
        </div>
      </div>
      <ShiftTicker />
    </section>
  );
}
