/*
 * Olive & Clay chart theme.
 */

export interface ChartColor {
  top: string;
  base: string;
}

/** Solid palette — used for pie/donut slices and legend dots. */
export const PALETTE: string[] = ['var(--chart-olive)', '#adcf20', '#999a96', '#d1ab9b', '#a27660', '#797853', '#bec1a3', '#b88e73', '#74706a', '#a7955a'];
export const seriesColor = (index: number) => PALETTE[index % PALETTE.length];

export function numberValue(value: unknown): number | null {
  if (typeof value === 'string' && value.trim()) value = Number(value.replace(/,/g, ''));
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Flat series colors keep charts legible without decorative gradients. */
export const GRADIENTS: ChartColor[] = PALETTE.map(color => ({ top: color, base: color }));

export const CHART_FONT = "'Inter', system-ui, -apple-system, sans-serif";

export const AXIS_TICK_COLOR = 'var(--muted)';
export const AXIS_LINE_COLOR = 'var(--muted)';
export const GRID_COLOR = 'var(--line)';

const compactFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function formatMetricLabel(key: string) {
  const label = key.replace(/_/g, ' ').replace(/\bpct\b/gi, '%').trim();
  return label ? label[0].toLocaleUpperCase() + label.slice(1) : key;
}

/** 1234 -> "1,234", 1.2M+, 45k style for axis ticks. */
export function formatCompact(value: unknown): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return String(value ?? '');
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return compactFormatter.format(value);
}

/** Friendly value formatting for tooltips (no 1.23456 spam). */
export function formatValue(value: unknown): string {
  if (typeof value === 'number' && !Number.isNaN(value)) {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);
  }
  if (value === null || value === undefined) return '—';
  return String(value);
}
