import { useEffect, useRef } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import '@fontsource-variable/rethink-sans';
import '@fontsource-variable/geist-mono';
import abResults from 'virtual:landing-benchmarks';
import './landing.css';
import { buildLandingBenchmarks } from './data/landingBenchmarks';
import { GRAPH_HOTSPOTS, landingAsset, OFFICE_HOTSPOTS } from './data/landingContent';
import {
  gsap,
  LandingScrollContext,
  prefersReducedMotion,
  ScrollTrigger,
} from './motion/landingMotion';
import { Benchmarks } from './sections/Benchmarks';
import { CloseCta } from './sections/CloseCta';
import { ContactFooter } from './sections/ContactFooter';
import { ExposureWindow } from './sections/ExposureWindow';
import { Hero } from './sections/Hero';
import { HowItWorks } from './sections/HowItWorks';
import { LandingNav } from './sections/LandingNav';
import { MascotStory } from './sections/mascot/MascotStory';
import { Preloader } from './sections/Preloader';
import { ProductFrame } from './sections/ProductFrame';
import { RoleMarquee } from './sections/RoleMarquee';
import { SignItDemo } from './sections/SignItDemo';
import { Statement } from './sections/Statement';

/** Figures from docs/benchmarks/agent-harness-v2/ab-results.json, inlined at build time. */
const BENCHMARKS = buildLandingBenchmarks(abResults);

export interface LandingPageProps {
  onSignIn: () => void;
  isAuthenticated?: boolean;
  onLaunchConsole?: () => void;
}

export function LandingPage({
  onSignIn,
  isAuthenticated = false,
  onLaunchConsole,
}: LandingPageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);

  // Smooth scrolling: Lenis driven by the GSAP ticker so ScrollTrigger scrubs stay in sync.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || prefersReducedMotion()) return;
    const lenis = new Lenis({ lerp: 0.1 });
    lenisRef.current = lenis;
    lenis.on('scroll', ScrollTrigger.update);
    const raf = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    const onAnchorClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const href = event.target.closest('a[href^="#"]')?.getAttribute('href');
      const target = href && href.length > 1 ? document.getElementById(href.slice(1)) : null;
      if (!target) return;
      event.preventDefault();
      lenis.scrollTo(target, { offset: -80 });
    };
    root.addEventListener('click', onAnchorClick);

    return () => {
      root.removeEventListener('click', onAnchorClick);
      gsap.ticker.remove(raf);
      gsap.ticker.lagSmoothing(500, 33);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  return (
    <LandingScrollContext.Provider value={lenisRef}>
      <div className="af-landing" ref={rootRef}>
        <Preloader />
        <a className="skip" href="#main">
          Skip to content
        </a>
        <LandingNav
          isAuthenticated={isAuthenticated}
          onSignIn={onSignIn}
          onLaunchConsole={onLaunchConsole}
        />
        <main id="main">
          <Hero
            validEdits={BENCHMARKS.hero.validEdits}
            injectionsBlocked={BENCHMARKS.hero.injectionsBlocked}
          />
          <ProductFrame
            id="product"
            glow
            title="Watch the"
            titleAccent="team work."
            address="antflow / 3d-virtual-office"
            image={{
              src: landingAsset('img/office.jpg'),
              alt: 'AntFlow 3D Virtual Office showing the response team list beside an isometric campus of three departments',
              width: 1440,
              height: 900,
            }}
            hotspots={OFFICE_HOTSPOTS}
            caption="Every worker has a desk, a job description and a status. When an incident starts, you see who picked it up and which service they are working in."
          />
          <RoleMarquee />
          <ExposureWindow />
          <HowItWorks />
          <MascotStory />
          <SignItDemo />
          <Benchmarks data={BENCHMARKS} />
          <ProductFrame
            id="graph"
            title="Every service."
            titleAccent="Every path in."
            address="antflow / fleet-graph"
            image={{
              src: landingAsset('img/graph.jpg'),
              alt: 'AntFlow Fleet Knowledge Graph showing two affected services, their shared channels and cross-service attack paths',
              width: 1440,
              height: 1325,
            }}
            hotspots={GRAPH_HOTSPOTS}
            caption="Look up a vulnerable package and AntFlow shows which services reach it, over which HTTP and Kafka channels, and dispatches the fix to the teams that own them."
          />
          <Statement />
          <CloseCta />
        </main>
        <ContactFooter />
      </div>
    </LandingScrollContext.Provider>
  );
}
