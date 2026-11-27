import { useT } from '../lib/i18n';

/** "+12.3%" / "−4.1%" against the previous period; green when it's good news. */
export function Delta({ cur, prev, invert = false, className = '' }: { cur: number; prev: number; invert?: boolean; className?: string }) {
  const t = useT();
  if (!prev) return cur ? <span className={`text-xs font-medium text-emerald-600 ${className}`}>{t('portfolio.trend.new')}</span> : <span className={`text-xs text-stone-400 ${className}`}>—</span>;
  const pct = (cur - prev) / prev;
  if (!Number.isFinite(pct)) return null;
  const up = pct >= 0;
  const flat = Math.abs(pct) < 0.005;
  const good = invert ? !up : up;
  const v = Math.abs(pct * 100);
  return (
    <span className={`text-xs font-medium tabular-nums ${flat ? 'text-stone-400' : good ? 'text-emerald-600' : 'text-red-500'} ${className}`}>
      {up ? '+' : '−'}
      {v >= 100 ? Math.round(v) : v.toFixed(1)}%
    </span>
  );
}

/** Absolute change for averages like position or DR ("+0.4", "−1.2"). Lower position is better. */
export function DeltaAbs({ cur, prev, invert = false, digits = 1 }: { cur: number | null; prev: number | null; invert?: boolean; digits?: number }) {
  if (cur === null || prev === null || !prev) return null;
  const d = cur - prev;
  if (Math.abs(d) < 0.05) return <span className="text-xs tabular-nums text-stone-400">±0</span>;
  const good = invert ? d < 0 : d > 0;
  return (
    <span className={`text-xs font-medium tabular-nums ${good ? 'text-emerald-600' : 'text-red-500'}`}>
      {d > 0 ? '+' : '−'}
      {Math.abs(d).toFixed(digits)}
    </span>
  );
}
