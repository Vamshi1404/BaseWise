import { useState } from 'react';
import { curveLinear, curveStepAfter } from 'd3-shape';
import { BarChart } from './bklit/charts/bar-chart';
import { Bar } from './bklit/charts/bar';
import { BarXAxis } from './bklit/charts/bar-x-axis';
import { BarYAxis } from './bklit/charts/bar-y-axis';
import { Grid } from './bklit/charts/grid';
import { useYScale } from './bklit/charts/chart-context';
import { LineChart } from './bklit/charts/line-chart';
import { Line } from './bklit/charts/line';
import { AreaChart } from './bklit/charts/area-chart';
import { Area } from './bklit/charts/area';
import { XAxis } from './bklit/charts/x-axis';
import { PieChart } from './bklit/charts/pie-chart';
import { PieSlice } from './bklit/charts/pie-slice';
import { PieCenter } from './bklit/charts/pie-center';
import { FunnelChart } from './bklit/charts/funnel-chart';
import { ChartTooltip } from './bklit/charts/tooltip/chart-tooltip';
import { formatCompact, formatMetricLabel, formatValue, numberValue, seriesColor } from './chartTheme';

type ChartRow = Record<string, unknown>;
const margins = { left: 46, right: 18, top: 12, bottom: 32 };

function ValueAxis() {
  const scale = useYScale();
  return <g className="bklit-value-axis" textAnchor="end" dominantBaseline="central">
    {scale.ticks(4).map(value => <text key={value} x={-7} y={scale(value)}>{formatCompact(value)}</text>)}
  </g>;
}

function Legend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  return <ul className="chart-legend">{items.map(({ label, value, color }, index) => (
    <li key={index}><span aria-hidden="true" className="chart-legend-dot" style={{ background: color }} />
      <span>{label}{value && ` · ${value}`}</span>
    </li>
  ))}</ul>;
}

type SeriesProps = { type: string; data: ChartRow[]; x: string; keys: string[] };

export function BklitSeries({ type, data, x, keys }: SeriesProps) {
  const horizontal = type === 'horizontal_bar';
  const stacked = type === 'stacked_bar' || type === 'percent_bar';
  const timeSeries = ['line', 'step_line', 'area', 'sparkline'].includes(type);
  const indexed = data.map(row => {
    const label = String(row[x] ?? 'Missing');
    return { label, row, date: /^\d{4}-\d{2}/.test(label) ? Date.parse(label.replace(' ', 'T')) : NaN };
  });
  const realDates = timeSeries && indexed.every(point => Number.isFinite(point.date))
    && new Set(indexed.map(point => point.date)).size === indexed.length;
  if (realDates) indexed.sort((a, b) => a.date - b.date);

  // Use internal series keys so a database column name cannot collide with metadata.
  const rows = indexed.map(({ row, label, date }, index) => ({
    label,
    axis: timeSeries ? new Date(realDates ? date : Date.UTC(2000, 0, index + 1)) : String(index),
    ...Object.fromEntries(keys.map((key, i) => [`metric${i}`, numberValue(row[key])])),
  }));
  const labels = rows.map(row => row.label);
  const legend = keys.map((key, i) => ({ label: formatMetricLabel(key), color: seriesColor(i) }));
  const tooltip = <ChartTooltip showDatePill={false} content={({ point }) => (
    <div className="chart-tooltip">
      <strong>{String(point.label)}</strong>
      {legend.map(({ label, color }, i) => <div key={i}>
        <span style={{ color }} aria-hidden="true">● </span>{label} {formatValue(point[`metric${i}`])}{type === 'percent_bar' ? '%' : ''}
      </div>)}
    </div>
  )} />;
  const options = { data: rows, xDataKey: 'axis', className: 'bklit-plot', aspectRatio: '', animationDuration: 350 };

  if (timeSeries) {
    const Frame = type === 'area' ? AreaChart : LineChart;
    const compact = type === 'sparkline';
    return <div className="bklit-series">
      {!compact && <Legend items={legend} />}
      <Frame {...options} margin={compact ? { left: 12, right: 12, top: 10, bottom: 10 } : margins}>
        {!compact && <Grid numTicksRows={4} fadeHorizontal={false} />}
        {!compact && <ValueAxis />}
        {keys.map((key, i) => type === 'area'
          ? <Area key={key} dataKey={`metric${i}`} fill={seriesColor(i)} fillOpacity={0.22} stroke={seriesColor(i)} curve={curveLinear} animate={false} />
          : <Line key={key} dataKey={`metric${i}`} stroke={seriesColor(i)} strokeWidth={2.5} curve={type === 'step_line' ? curveStepAfter : curveLinear} animate={false} />)}
        {!compact && <XAxis labels={labels} />}
        {tooltip}
      </Frame>
    </div>;
  }

  return <div className="bklit-series">
    <Legend items={legend} />
    <BarChart {...options} margin={horizontal ? { ...margins, left: 112 } : margins} xDataKey="label"
      orientation={horizontal ? 'horizontal' : 'vertical'} stacked={stacked} stackGap={stacked ? 1 : 0}>
      {!horizontal && <Grid numTicksRows={4} fadeHorizontal={false} />}
      {!horizontal && <ValueAxis />}
      {keys.map((key, i) => <Bar key={key} dataKey={`metric${i}`} fill={seriesColor(i)}
        lineCap={type === 'histogram' ? 0 : 3} showValue={horizontal && keys.length === 1} animate={false} />)}
      {horizontal ? <BarYAxis /> : <BarXAxis />}
      {tooltip}
    </BarChart>
  </div>;
}

export function BklitShare({ data, x, metric, donut }: { data: ChartRow[]; x: string; metric: string; donut: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const slices = data.map((row, i) => ({
    label: String(row[x] ?? 'Missing'),
    value: numberValue(row[metric]) ?? 0,
    color: seriesColor(i),
  })).filter(slice => slice.value > 0);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  return <div className="bklit-share">
    <PieChart data={slices} innerRadius={donut ? 52 : 0} className="bklit-pie" padAngle={0.025}
      cornerRadius={3} hoveredIndex={active} onHoverChange={setActive}>
      {slices.map((slice, index) => <PieSlice key={index} index={index} color={slice.color} hoverEffect="grow" animate={false} />)}
      {donut && <PieCenter />}
    </PieChart>
    <Legend items={slices.map(slice => ({
      ...slice,
      value: `${formatValue(slice.value)} (${formatValue(100 * slice.value / total)}%)`,
    }))} />
  </div>;
}

export function BklitFunnel({ data, x, metric }: { data: ChartRow[]; x: string; metric: string }) {
  return <FunnelChart
    className="bklit-notebook-funnel"
    orientation="vertical" layers={3} style={{ width: '100%', height: '100%' }}
    data={data.map((row, i) => ({
      label: String(row[x] ?? 'Missing'), value: numberValue(row[metric]) ?? 0, color: seriesColor(i),
    }))}
    showLabels showValues showPercentage formatValue={formatValue}
    staggerDelay={0.04} enterTransition={{ duration: 0.35 }}
  />;
}
