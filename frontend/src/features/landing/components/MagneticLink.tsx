import type { ReactNode } from 'react';
import { useMagnetic } from '../motion/useMagnetic';

interface MagneticLinkProps {
  href: string;
  variant: 'main' | 'line';
  children: ReactNode;
}

/** A pill CTA that leans toward the cursor; its label leans a little further. */
export function MagneticLink({ href, variant, children }: MagneticLinkProps) {
  const ref = useMagnetic<HTMLAnchorElement>();
  return (
    <a ref={ref} className={`btn btn-${variant} magnetic`} href={href}>
      <span className="btn-label">{children}</span>
    </a>
  );
}
