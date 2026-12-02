import type {
  TelemetryWindow
} from '@/shared/api/telemetryApi';
import { Select } from '@/shared/ui/Select';

const WINDOW_OPTIONS: ReadonlyArray<{ value: TelemetryWindow; label: string }> = [
  { value: '15m', label: 'Last 15m' },
  { value: '1h', label: 'Last 1h' },
  { value: '24h', label: 'Last 24h' },
  { value: '7d', label: 'Last 7d' },
  { value: '30d', label: 'Last 30d' },
];

export function TrafficChartHeader({
  window,
  onWindowChange,
}: {
  window: TelemetryWindow;
  onWindowChange?: (window: TelemetryWindow) => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
          Security Traffic
        </h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Requests and attacks over time.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[0.72rem] text-zinc-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#34d399]" />
            Legit Traffic
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#fbbf24]" />
            Blocked Attacks
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#fb7185]" />
            Passed Attacks
          </span>
        </div>

        {onWindowChange && (
          <Select
            ariaLabel="Chart time window"
            value={window}
            onChange={(val) => onWindowChange(val as TelemetryWindow)}
            className="h-8 font-medium"
            menuAlign="right"
            options={WINDOW_OPTIONS}
          />
        )}
      </div>
    </div>
  );
}
