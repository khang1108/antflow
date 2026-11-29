import { useEffect, useRef, useState } from 'react';
import { MARK_SRC, NAV_LINKS, REPO_URL } from '../data/landingContent';
import { hideBrokenImage } from '../data/hideBrokenImage';

interface LandingNavProps {
  isAuthenticated: boolean;
  onSignIn: () => void;
  onLaunchConsole?: () => void;
}

/**
 * Floating pill nav. A hairline under it shows reading progress, the link for
 * the section in view is highlighted, and the bar tucks away while scrolling
 * down and returns on the way back up.
 */
export function LandingNav({ isAuthenticated, onSignIn, onLaunchConsole }: LandingNavProps) {
  const consoleAction = isAuthenticated && onLaunchConsole ? onLaunchConsole : onSignIn;
  const headerRef = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    let lastY = window.scrollY;
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      header.style.setProperty('--progress', max > 0 ? (y / max).toFixed(4) : '0');
      // Ignore tiny jitters; never hide near the top or while focus is inside the nav.
      if (Math.abs(y - lastY) > 6) {
        const hide = y > lastY && y > 240 && !header.contains(document.activeElement);
        header.classList.toggle('tucked', hide);
        lastY = y;
      }
      header.classList.toggle('scrolled', y > 24);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onFocusIn = () => header.classList.remove('tucked');
    window.addEventListener('scroll', onScroll, { passive: true });
    header.addEventListener('focusin', onFocusIn);
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      header.removeEventListener('focusin', onFocusIn);
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const sections = NAV_LINKS.map((link) => document.getElementById(link.href.slice(1))).filter(
      (el): el is HTMLElement => el !== null,
    );
    if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return;
    // Track every nav section crossing the middle band; none means the reader is between them.
    const visible = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = `#${entry.target.id}`;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        setCurrent(NAV_LINKS.find((link) => visible.has(link.href))?.href ?? null);
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    for (const section of sections) io.observe(section);
    return () => io.disconnect();
  }, []);

  return (
    <header className="nav" ref={headerRef}>
      <div className="nav-in">
        <a className="brand" href="#top" aria-label="AntFlow home">
          <img src={MARK_SRC} alt="" width={16} height={26} onError={hideBrokenImage} />
          AntFlow
        </a>
        <ul>
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className={current === link.href ? 'on' : undefined}
                aria-current={current === link.href ? 'location' : undefined}
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="nav-end">
          <button type="button" className="nav-sign" onClick={consoleAction}>
            {isAuthenticated ? 'Open console' : 'Sign in'}
          </button>
          <a className="btn btn-main" href={REPO_URL}>
            Get the code
          </a>
        </div>
        <span className="nav-progress" aria-hidden="true" />
      </div>
    </header>
  );
}
