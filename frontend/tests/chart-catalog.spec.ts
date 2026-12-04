import { expect, test } from '@playwright/test';
import { catalogTypes } from '../src/pages/chartCatalogExamples';

test('renders all 23 notebook chart types with actual marks', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/chart-preview');
  for (const type of catalogTypes) {
    const plot = page.getByRole('region', { name: `Catalog ${type}`, exact: true }).locator(`[data-chart-type="${type}"]`);
    await expect(plot, type).toBeVisible();
    const marks = type === 'heatmap' ? 'td' : 'svg path[d]:not([d=""]), svg rect[fill]:not([fill="none"]), svg circle[r]';
    await expect(plot.locator(marks).first(), type).toBeAttached();
    expect(await plot.locator('svg [d*="NaN"], svg [x*="NaN"], svg [y*="NaN"]').count(), type).toBe(0);
  }
  const bar = page.getByRole('region', { name: 'Catalog bar', exact: true });
  const barMark = bar.locator('svg rect[fill="var(--chart-olive)"]').first();
  await expect(barMark).toBeVisible();
  await barMark.hover();
  await expect(bar.getByText('2026-01', { exact: true }).last()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bar).toBeVisible();
  expect(await bar.evaluate(element => element.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});
