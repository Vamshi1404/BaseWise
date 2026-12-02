/*
 * Chart theme — derived from the app's existing dark theme
 * (index.css tokens + Tailwind slate/cyan/blue/violet palette used across
 * Navbar, badges, cards and buttons) so charts feel native to Basewise.
 */

export interface ChartColor {
  top: string;
  base: string;
}

/** Solid palette — used for pie/donut slices and legend dots. */
export const PALETTE: string[] = ['#d6b77b', '#8fa9a0', '#9daac0', '#c48f82', '#a99cb5', '#8dabae', '#c2b1a1', '#a2b88f', '#cb9d6d', '#9e9f98'];

/** Flat series colors keep charts legible without decorative gradients. */
export const GRADIENTS: ChartColor[] = PALETTE.map(color => ({ top: color, base: color }));

export const CHART_FONT = "'Inter', system-ui, -apple-system, sans-serif";

export const AXIS_TICK_COLOR = '#94A3B8';            // slate-400
export const AXIS_LINE_COLOR = '#1E293B';            // slate-800
export const GRID_COLOR = 'rgba(148, 163, 184, 0.10)';
export const TOOLTIP_BG = 'rgba(15, 23, 42, 0.96)'; // slate-900
export const TOOLTIP_BORDER = '#334155';            // slate-700

const compactFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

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
