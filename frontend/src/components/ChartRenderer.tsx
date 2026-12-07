import {
  Area, Bar, CartesianGrid, ComposedChart, Legend, Line, PolarAngleAxis,
  PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { ChartSpec } from '../types';
import { QueryResultTable } from './QueryResultTable';
import { ReplyMarkdown } from './ReplyMarkdown';
import { ChartTooltip } from './charts/ChartTooltip';
import { ScatterViz } from './charts/ScatterChart';
import { FunnelViz } from './charts/FunnelChart';
import { TreemapViz } from './charts/TreemapChart';
import { BklitFunnel, BklitSeries, BklitShare } from './charts/BklitCharts';
import { AXIS_TICK_COLOR, formatCompact, formatMetricLabel, formatValue, GRID_COLOR, numberValue, seriesColor } from './charts/chartTheme';

const seriesTypes = new Set(['bar', 'grouped_bar', 'horizontal_bar', 'stacked_bar', 'percent_bar',
  'histogram', 'line', 'area', 'step_line', 'sparkline']);
const composedTypes = new Set(['stacked_area', 'range_area', 'combo', 'pareto', 'waterfall']);
const tick = { fill: AXIS_TICK_COLOR, fontSize: 11 };

type Row = ChartSpec['data'][number];

function Heatmap({ rows, x, y, metric }: { rows: Row[]; x: string; y: string; metric: string }) {
  const rowLabels = [...new Set(rows.map(row => String(row[y])))];
  const columns = [...new Set(rows.map(row => String(row[x])))];
  const grid = new Map(rows.map(row => [JSON.stringify([String(row[y]), String(row[x])]), numberValue(row[metric])]));
  const values = [...grid.values()].filter(value => value !== null);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return <div className="chart-heatmap">
    <table aria-label={formatMetricLabel(metric)}>
      <thead><tr><th scope="col">{formatMetricLabel(y)} / {formatMetricLabel(x)}</th>
        {columns.map(label => <th key={label} scope="col">{label}</th>)}
      </tr></thead>
      <tbody>{rowLabels.map(label => <tr key={label}><th scope="row">{label}</th>
        {columns.map(column => {
          const value = grid.get(JSON.stringify([label, column]));
          const intensity = value == null ? 0 : max === min ? 35 : 12 + 58 * (value - min) / (max - min);
          return <td key={column} style={{ background: `color-mix(in srgb, var(--chart-olive) ${intensity}%, var(--paper))` }}>
            {formatValue(value)}
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}

export function ChartRenderer({ spec }: { spec?: ChartSpec | null }) {
  if (!spec || !Array.isArray(spec.data) || !spec.data.length) return null;
  const { type = 'bar', title } = spec;
  const rows = spec.data;
  const fields = [...new Set(rows.flatMap(Object.keys))];
  const x = spec.x_key || fields[0];
  const keys = [...new Set(spec.y_keys?.length ? spec.y_keys : fields.filter(key => key !== x))];
  const metric = spec.value_key || keys[0];
  const z = spec.z_key;
  const table = <QueryResultTable rows={rows} rowCount={rows.length} />;
  if (type === 'table') return table;

  const numericFields = new Set([...keys, metric, spec.z_key, ...(['scatter', 'bubble'].includes(type) ? [x] : [])]);
  const normalize = (items: Row[]): Row[] => items.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key, key === 'children' && Array.isArray(value) ? normalize(value)
      : numericFields.has(key) ? numberValue(value) : value,
  ])));
  let data = normalize(rows);
  const numericKeys = keys.filter(key => data.some(row => row[key] != null));
  const normalizedSpec = { ...spec, data, x_key: x, y_keys: numericKeys };
  const withContainer = (chart: React.ReactElement) => <ResponsiveContainer width="100%" height="100%">{chart}</ResponsiveContainer>;
  const nonnegative = !!metric && data.every(row => typeof row[metric] === 'number' && row[metric] >= 0);
  let plot: React.ReactNode;
  let engine = 'recharts';

  if (seriesTypes.has(type) && numericKeys.length) {
    if (type === 'percent_bar') {
      data = data.flatMap(row => {
        const total = numericKeys.reduce((sum, key) => sum + (row[key] ?? 0), 0);
        if (total <= 0 || numericKeys.some(key => row[key] < 0)) return [];
        return [{ ...row, ...Object.fromEntries(numericKeys.map(key => [key, row[key] == null ? null : row[key] * 100 / total])) }];
      });
    }
    if (data.length) {
      engine = 'bklit';
      plot = <BklitSeries type={type} data={data} x={x} keys={numericKeys} />;
    }
  } else if (['pie', 'donut'].includes(type) && nonnegative && data.some(row => row[metric] > 0)) {
    engine = 'bklit';
    plot = <BklitShare data={data} x={x} metric={metric} donut={type === 'donut' || !spec.value_key} />;
  } else if (type === 'funnel' && nonnegative && data[0][metric] > 0) {
    if (data.every((row, i) => i === 0 || row[metric] <= data[i - 1][metric])) {
      engine = 'bklit';
      plot = <BklitFunnel data={data} x={x} metric={metric} />;
    } else {
      plot = withContainer(<FunnelViz spec={normalizedSpec} />);
    }
  } else if (['scatter', 'bubble'].includes(type) && numericKeys.length) {
    const points = data.filter(row => row[x] != null && row[numericKeys[0]] != null
      && (type === 'scatter' || (spec.z_key && row[spec.z_key] >= 0 && row[spec.z_key] != null)));
    if (points.length) plot = withContainer(<ScatterViz spec={{ ...normalizedSpec, data: points }} />);
  } else if (type === 'treemap' && data.some(row => Array.isArray(row.children))) {
    plot = withContainer(<TreemapViz spec={normalizedSpec} />);
  } else if (type === 'heatmap' && z && keys[0] && data.some(row => row[z] != null)) {
    engine = 'html';
    plot = <Heatmap rows={rows} x={x} y={keys[0]} metric={z} />;
  } else if (type === 'radar' && numericKeys.length && data.length >= 3) {
    plot = withContainer(<RadarChart data={data} margin={{ top: 12, right: 32, bottom: 12, left: 32 }}>
      <PolarGrid stroke={GRID_COLOR} /><PolarAngleAxis dataKey={x} tick={tick} />
      <PolarRadiusAxis tick={tick} /><Tooltip content={props => <ChartTooltip {...props} />} /><Legend />
      {numericKeys.map((key, i) => <Radar key={key} dataKey={key} name={formatMetricLabel(key)}
        stroke={seriesColor(i)} fill={seriesColor(i)} fillOpacity={0.18} isAnimationActive={false} />)}
    </RadarChart>);
  } else if (composedTypes.has(type) && numericKeys.length) {
    const [first, second] = numericKeys;
    let derived = '__chart_amount';
    while (fields.includes(derived)) derived = `_${derived}`;
    const isPareto = type === 'pareto' && nonnegative;
    if (isPareto) {
      const total = data.reduce((sum, row) => sum + row[metric], 0);
      let cumulative = 0;
      if (total > 0) data = [...data].sort((a, b) => b[metric] - a[metric]).map(row => ({
        ...row, [derived]: 100 * (cumulative += row[metric]) / total,
      }));
    }
    if (type === 'range_area') data = data.map(row => ({ ...row,
      [derived]: row[first] != null && row[second] != null && row[first] <= row[second] ? [row[first], row[second]] : null,
    }));
    if (type === 'waterfall') {
      let current = 0;
      data = data.map(row => {
        if (row[first] == null) return row;
        const next = current + row[first];
        const start = current;
        current = next;
        return { ...row, [derived]: [start, next] };
      });
    }
    if ((type !== 'pareto' && type !== 'range_area') || data.some(row => row[derived] != null)) {
      plot = withContainer(<ComposedChart data={data} margin={{ top: 8, right: 14, bottom: 12 }}>
        <CartesianGrid vertical={false} stroke={GRID_COLOR} strokeDasharray="4 6" />
        <XAxis dataKey={x} tick={tick} minTickGap={14} /><YAxis tick={tick} tickFormatter={formatCompact} />
        {isPareto && <YAxis yAxisId="percent" orientation="right" domain={[0, 100]} tick={tick} tickFormatter={value => `${value}%`} />}
        <Tooltip content={props => <ChartTooltip {...props} />} /><Legend />
        {type === 'stacked_area' && numericKeys.map((key, i) => <Area key={key} dataKey={key} name={formatMetricLabel(key)}
          stackId="total" stroke={seriesColor(i)} fill={seriesColor(i)} fillOpacity={0.48} isAnimationActive={false} />)}
        {type === 'range_area' && <Area dataKey={derived} name={`${formatMetricLabel(first)} – ${formatMetricLabel(second)}`}
          stroke={seriesColor(0)} fill={seriesColor(0)} fillOpacity={0.24} isAnimationActive={false} />}
        {type === 'waterfall' && <Bar dataKey={derived} name="Running total range" fill={seriesColor(0)} isAnimationActive={false} />}
        {isPareto && <Bar dataKey={metric} name={formatMetricLabel(metric)} fill={seriesColor(0)} isAnimationActive={false} />}
        {isPareto && <Line yAxisId="percent" dataKey={derived} name="Cumulative %" stroke={seriesColor(4)} strokeWidth={2} isAnimationActive={false} />}
        {type === 'combo' && <Bar dataKey={first} name={formatMetricLabel(first)} fill={seriesColor(0)} isAnimationActive={false} />}
        {type === 'combo' && numericKeys.slice(1).map((key, i) => <Line key={key} dataKey={key} name={formatMetricLabel(key)}
          stroke={seriesColor(i + 3)} strokeWidth={2} isAnimationActive={false} />)}
      </ComposedChart>);
    }
  }

  return <section className="chart-panel" aria-label={title || `${type} chart`}>
    {title && <h4>{title}</h4>}
    {spec.summary && <div className="chart-summary"><ReplyMarkdown>{spec.summary}</ReplyMarkdown></div>}
    {plot ? <div className="chart-plot" data-chart-type={type} data-chart-engine={engine}>{plot}</div> : table}
  </section>;
}
