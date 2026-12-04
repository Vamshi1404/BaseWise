import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

// Dev preview harness — open http://localhost:5173/#/chart-preview
const isChartPreview =
  typeof window !== 'undefined' && window.location.hash === '#/chart-preview';

const root = createRoot(document.getElementById('root')!);
if (isChartPreview) {
  root.render(<p className="app-loading" role="status">Loading chart preview…</p>);
  import('./pages/ChartPreviewPage.tsx').then(({ ChartPreviewPage }) => {
    root.render(<StrictMode><ChartPreviewPage /></StrictMode>);
  }).catch(() => {
    root.render(<p className="app-loading" role="alert">Could not load the chart preview.</p>);
  });
} else {
  root.render(<StrictMode><App /></StrictMode>);
}
