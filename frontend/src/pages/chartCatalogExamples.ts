import type { ChartSpec } from '../types';

const rows = [
  { period: '2026-01', count: 20, other: 22 },
  { period: '2026-02', count: 10, other: 15 },
  { period: '2026-03', count: 5, other: 12 },
];
export const catalogTypes = [
  'bar', 'grouped_bar', 'horizontal_bar', 'stacked_bar', 'percent_bar', 'histogram',
  'pareto', 'waterfall', 'line', 'area', 'step_line', 'stacked_area', 'range_area',
  'combo', 'sparkline', 'pie', 'donut', 'scatter', 'bubble', 'funnel', 'treemap',
  'radar', 'heatmap',
] as const satisfies readonly ChartSpec['type'][];
export const catalogExamples: ChartSpec[] = catalogTypes.map(type => {
  const spec: ChartSpec = { type, title: `Catalog ${type}`, data: rows, x_key: 'period', y_keys: ['count', 'other'] };
  if (type === 'scatter' || type === 'bubble') return { ...spec, data: rows.map((row, i) => ({ ...row, size: i + 1 })),
    x_key: 'count', y_keys: ['other'], z_key: type === 'bubble' ? 'size' : undefined };
  if (type === 'heatmap') return { ...spec, data: rows.map(row => ({ ...row, region: 'North' })), y_keys: ['region'], z_key: 'count' };
  if (type === 'treemap') return { ...spec, data: [{ name: 'North', children: [{ name: 'Delivered', value: 10 }, { name: 'Open', value: 6 }] }],
    value_key: 'value', y_keys: ['value'] };
  if (type === 'pie') return { ...spec, value_key: 'count' };
  return spec;
});
