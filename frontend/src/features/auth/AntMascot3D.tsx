import { useEffect, useRef, useState } from 'react';
import logoUrl from '../../assets/Logo.png';
import { initializeMascot } from './mascot/initializeMascot';

export function AntMascot3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    return initializeMascot(containerRef.current, setLoaded, setFailed);
  }, []);

  if (failed) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="grid h-28 w-28 place-items-center rounded-full border border-zinc-700/70 bg-[#131318] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_18px_40px_rgba(0,0,0,0.6)]">
          <img src={logoUrl} alt="AntFlow" className="h-14 w-14 object-contain opacity-90" />
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative h-full w-full">
      {!loaded && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-[11px] text-zinc-400">
          Initializing 3D unit…
        </div>
      )}
    </div>
  );
}
