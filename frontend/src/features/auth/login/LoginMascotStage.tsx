import { AntMascot3D } from "../AntMascot3D";

export function LoginMascotStage() {
  return (
    <div className="relative flex flex-1 items-center justify-center">
      <div className="relative flex h-[320px] w-[320px] shrink-0 items-center justify-center sm:h-[380px] sm:w-[380px] lg:h-[440px] lg:w-[440px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.07) 36%, rgba(255,255,255,0.015) 58%, transparent 74%)',
          }}
        />
        <div
          className="relative z-10 h-full w-full"
          style={{
            maskImage:
              'radial-gradient(circle at 50% 42%, black 44%, rgba(0,0,0,0.85) 56%, rgba(0,0,0,0.22) 68%, transparent 78%)',
            WebkitMaskImage:
              'radial-gradient(circle at 50% 42%, black 44%, rgba(0,0,0,0.85) 56%, rgba(0,0,0,0.22) 68%, transparent 78%)',
          }}
        >
          <AntMascot3D />
        </div>
      </div>
    </div>
  );
}
