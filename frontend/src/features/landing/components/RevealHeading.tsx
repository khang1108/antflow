import { useEffect, useRef } from 'react';
import { gsap, prefersReducedMotion } from '../motion/landingMotion';

interface RevealHeadingProps {
  text: string;
}

/** A large h2 whose words brighten one by one as it scrolls through the viewport. */
export function RevealHeading({ text }: RevealHeadingProps) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.to(el.querySelectorAll('.w'), {
        opacity: 1,
        stagger: 0.1,
        ease: 'none',
        scrollTrigger: { trigger: el, start: 'top 80%', end: 'bottom 45%', scrub: true },
      });
    }, el);
    return () => ctx.revert();
  }, []);

  return (
    <h2 className="big reveal" ref={ref}>
      {text.split(/(\s+)/).map((token, i) =>
        token.trim() ? (
          <span className="w" key={i}>
            {token}
          </span>
        ) : (
          token
        ),
      )}
    </h2>
  );
}
