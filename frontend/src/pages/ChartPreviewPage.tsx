import React, { useState } from 'react';
import { ChartRenderer } from '../components/ChartRenderer';
import type { ChartSpec } from '../types';
import { catalogExamples } from './chartCatalogExamples';

/* Dev-only preview harness — open with #/chart-preview in the URL.
 * Renders realistic query results for bar / line / donut charts to visually
 * verify styling and animations against the dark theme. */

const ridesPerCity: ChartSpec = {
  type: 'bar',
  title: 'Rides per City',
  x_key: 'city',
  y_keys: ['rides'],
  data: [
    { city: 'San Francisco', rides: 4820 },
    { city: 'Los Angeles', rides: 3955 },
    { city: 'New York', rides: 3410 },
    { city: 'Austin', rides: 2875 },
    { city: 'Seattle', rides: 2130 },
    { city: 'Chicago', rides: 1685 },
    { city: 'Denver', rides: 1204 },
    { city: 'Miami', rides: 984 },
  ],
  summary: 'San Francisco leads with 4,820 rides — about 21% of all rides.',
};

const signupsPerMonth: ChartSpec = {
  type: 'line',
  title: 'Signups per Month',
  x_key: 'month',
  y_keys: ['signups'],
  data: [
    { month: 'Sep', signups: 312 },
    { month: 'Oct', signups: 468 },
    { month: 'Nov', signups: 402 },
    { month: 'Dec', signups: 705 },
    { month: 'Jan', signups: 891 },
    { month: 'Feb', signups: 1042 },
    { month: 'Mar', signups: 1230 },
    { month: 'Apr', signups: 1188 },
    { month: 'May', signups: 1475 },
    { month: 'Jun', signups: 1690 },
    { month: 'Jul', signups: 1902 },
    { month: 'Aug', signups: 2144 },
  ],
  summary: 'Signups grew steadily from 312 to 2,144 per month — up 6.8x year over year.',
};

const rideStatus: ChartSpec = {
  type: 'pie',
  title: 'Ride Status Breakdown',
  x_key: 'status',
  y_keys: ['count'],
  data: [
    { status: 'completed', count: 12450 },
    { status: 'in_progress', count: 2130 },
    { status: 'scheduled', count: 3420 },
    { status: 'cancelled', count: 1580 },
    { status: 'pending', count: 640 },
  ],
  summary: 'Completed rides make up 61% of all ride activity.',
};

const largeCities: ChartSpec = {
  type: 'bar',
  title: 'Rides across 24 Cities (large set stress test)',
  x_key: 'city',
  y_keys: ['rides'],
  data: Array.from({ length: 24 }, (_, i) => ({
    city: `City Number ${i + 1}`,
    rides: Math.round(600 + ((i * 7919) % 4100)),
  })),
  summary: 'Longer labels exercise tick rotation; 24 categories check animation smoothness.',
};

const secondStatus: ChartSpec = {
  type: 'pie',
  title: 'Ride Status Breakdown',
  x_key: 'status',
  y_keys: ['count'],
  data: [
    { status: 'completed', count: 14800 },
    { status: 'in_progress', count: 3050 },
    { status: 'scheduled', count: 4110 },
    { status: 'cancelled', count: 980 },
    { status: 'pending', count: 420 },
  ],
  summary: 'Completed rides grew to 63% — cancellation rate dropped this month.',
};

/* Dev-only seam: scripts (or the user) can inject a notebook analysis chart
 * spec before load to render the exact data the backend produced. */
declare global {
  interface Window {
    __PREVIEW_ANALYSIS__?: ChartSpec | ChartSpec[];
  }
}

const analysisInjection: ChartSpec[] = (() => {
  const injected = typeof window !== 'undefined' ? window.__PREVIEW_ANALYSIS__ : undefined;
  if (!injected) return [];
  return Array.isArray(injected) ? injected : [injected];
})();

const Card: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="chart-preview-card space-y-3">
    <div className="text-xs font-semibold">
      {label}
    </div>
    {children}
  </div>
);

export const ChartPreviewPage: React.FC = () => {
  const [toggle, setToggle] = useState(false);

  return (
    <div className="app-canvas">
      <div className="app-frame chart-preview space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">
              Chart gallery
            </h1>
            <p className="text-sm mt-1">
              23 chart types from the notebook, shown with sample data.
            </p>
          </div>
          <button
            onClick={() => setToggle((t) => !t)}
            className="primary-button"
          >
            Update donut data (morph test)
          </button>
        </header>

        <Card label="Bar — rides per city (gradient fills, grow-in animation)">
          <ChartRenderer spec={ridesPerCity} />
        </Card>

        {analysisInjection.map((spec, i) => (
          <Card key={`analysis-${i}`} label="Notebook analysis chart">
            <ChartRenderer spec={spec} />
          </Card>
        ))}

        <div className="chart-catalog-grid">
          {catalogExamples.map(spec => <ChartRenderer key={spec.type} spec={spec} />)}
        </div>

        <Card label="Line — signups per month (monotone + gradient area, draw-on animation)">
          <ChartRenderer spec={signupsPerMonth} />
        </Card>

        <Card label="Donut — ride status breakdown (centered total, sweep animation)">
          <ChartRenderer spec={toggle ? secondStatus : rideStatus} />
        </Card>

        <Card label="Stress — 24 categories, rotated labels">
          <ChartRenderer spec={largeCities} />
        </Card>
      </div>
    </div>
  );
};
