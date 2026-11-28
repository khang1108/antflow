import { useEffect, useState } from 'react';

const clockFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
});

/**
 * The hero's bottom strip: the eight core workers on shift, a live
 * Ho Chi Minh City clock, and the one number that never moves: actions
 * taken without a human signature.
 */
export function ShiftTicker() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="ticker" aria-label="Response team status">
      <div className="ticker-team">
        <span>
          <b>8/8</b> workers on shift
        </span>
      </div>
      <div className="ticker-clock">
        HCMC <time dateTime={now.toISOString()}>{clockFormat.format(now)}</time>
      </div>
      <div className="ticker-sign">
        <b>0</b> actions without a human signature
      </div>
    </div>
  );
}
