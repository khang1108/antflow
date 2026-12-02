
interface LoginBackdropProps {
  GRAIN_BACKGROUND_URL: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";
}

export function LoginBackdrop({ GRAIN_BACKGROUND_URL }: LoginBackdropProps) {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(55% 50% at 30% 50%, rgba(39, 39, 46, 0.55), transparent 72%)',
        }}
      />
      <div
        className="absolute inset-0"
        style={{ perspective: '520px' }}
      >
        <div
          className="absolute -left-[60%] -right-[60%] -bottom-[6%] h-[62%]"
          style={{
            transformOrigin: '50% 100%',
            transform: 'rotateX(74deg)',
            backgroundImage:
              'linear-gradient(rgba(161, 161, 170, 0.11) 1px, transparent 1px), linear-gradient(90deg, rgba(161, 161, 170, 0.11) 1px, transparent 1px)',
            backgroundSize: '72px 72px',
            maskImage: 'linear-gradient(0deg, #000 0%, transparent 80%)',
            WebkitMaskImage: 'linear-gradient(0deg, #000 0%, transparent 80%)',
          }}
        />
      </div>
      <div
        className="absolute inset-0 opacity-[0.035]"
        style={{ backgroundImage: GRAIN_BACKGROUND_URL }}
      />
    </div>
  );
}
