import { useEffect, useRef, useState, type ReactNode } from 'react';

/* ---- Inline monochrome line icons (18px, currentColor) ---- */
const P = (d: string): ReactNode => <path d={d} />;
function Svg({ children }: { children: ReactNode }): JSX.Element {
  return (
    <svg
      className="ico"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}
export const Icon = {
  dashboard: (): JSX.Element => (
    <Svg>{P('M4 13h7V4H4zM13 20h7v-9h-7zM13 8h7V4h-7zM4 20h7v-5H4z')}</Svg>
  ),
  play: (): JSX.Element => <Svg>{P('M7 5.5v13l11-6.5z')}</Svg>,
  shadow: (): JSX.Element => <Svg>{P('M3 12h3l2.5 6L13 4l2.5 8H21')}</Svg>,
  policy: (): JSX.Element => (
    <Svg>
      {P('M4 7h10M18 7h2M4 17h2M10 17h10')}
      <circle cx="16" cy="7" r="2.2" />
      <circle cx="8" cy="17" r="2.2" />
    </Svg>
  ),
  receipt: (): JSX.Element => <Svg>{P('M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3')}</Svg>,
  retest: (): JSX.Element => <Svg>{P('M20 11a8 8 0 1 0-1.4 5M20 5v6h-6')}</Svg>,
  spark: (): JSX.Element => (
    <Svg>
      {P('M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18')}
    </Svg>
  ),
  check: (): JSX.Element => <Svg>{P('M5 12.5 10 17l9-10')}</Svg>,
  arrow: (): JSX.Element => <Svg>{P('M5 12h14M13 6l6 6-6 6')}</Svg>,
  flag: (): JSX.Element => <Svg>{P('M6 21V4M6 4h11l-2 4 2 4H6')}</Svg>,
  download: (): JSX.Element => <Svg>{P('M12 3v12M7 11l5 4 5-4M5 21h14')}</Svg>,
  upload: (): JSX.Element => <Svg>{P('M12 21V9M7 13l5-4 5 4M5 3h14')}</Svg>,
};

export function Badge({
  children,
  variant = 'default',
}: {
  children: ReactNode;
  variant?: 'default' | 'solid' | 'dim';
}): JSX.Element {
  return (
    <span className={`badge ${variant}`}>
      <span className="led" />
      {children}
    </span>
  );
}

export function useCountUp(target: number, digits = 0, ms = 800): string {
  const [v, setV] = useState(0);
  const ref = useRef(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const from = ref.current;
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setV(from + (target - from) * eased);
      if (t < 1) raf = requestAnimationFrame(step);
      else ref.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v.toFixed(digits);
}

export function Stat({
  label,
  value,
  sub,
  i = 0,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  i?: number;
}): JSX.Element {
  return (
    <div className="stat reveal" style={{ ['--i' as string]: i }}>
      <div className="k">{label}</div>
      <div className="v">{value}</div>
      {sub !== undefined && <div className="sub">{sub}</div>}
    </div>
  );
}

/** Posterior meter with mean fill + credible-interval band. Values in [0,1]. */
export function IntervalMeter({
  mean,
  lo,
  hi,
}: {
  mean: number;
  lo: number;
  hi: number;
}): JSX.Element {
  return (
    <div className="meter interval" title={`${(lo * 100).toFixed(0)}–${(hi * 100).toFixed(0)}%`}>
      <span style={{ width: `${mean * 100}%` }} />
      <div className="band" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
      <div className="tick" style={{ left: `${mean * 100}%` }} />
    </div>
  );
}

export function Meter({ value }: { value: number }): JSX.Element {
  return (
    <div className="meter">
      <span style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}
