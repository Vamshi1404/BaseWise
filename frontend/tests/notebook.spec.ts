import { expect, test } from '@playwright/test';

const date = '2026-12-04T09:00:00Z';
const db = { id: 'freight', display_name: 'Freight Ops', db_type: 'postgres', created_at: date };
const queryThread = { id: 'query', mode: 'query', linked_database_id: db.id, created_at: date, title: 'Carrier performance' };
const oldThread = { ...queryThread, id: 'old-analysis', mode: 'analysis', created_at: '2026-12-03T09:00:00Z', title: 'Shipment trends' };
const newThread = { ...queryThread, id: 'new-thread', title: 'New conversation' };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access_token', 'notebook-test-token'));
  const availableThreads = [queryThread, oldThread];
  const savedMessages: Record<string, unknown[]> = {};
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: { id: 'user', email: 'test@example.com', created_at: date } });
    if (path === '/databases') return route.fulfill({ json: [db] });
    if (path === '/databases/freight') return route.fulfill({ json: db });
    if (path === '/databases/freight/schema') {
      return route.fulfill({ json: {
        dialect: 'postgres',
        scanned_at: date,
        tables: [{
          name: 'shipments',
          columns: [{ name: 'carrier', type: 'text', nullable: false, primary_key: false }],
          row_count: 2,
        }],
      } });
    }
    if (path === '/databases/freight/conversations') {
      if (request.method() === 'POST') {
        availableThreads.unshift(newThread);
        return route.fulfill({ status: 201, json: newThread });
      }
      if (url.searchParams.get('search') === 'previous shipment') return route.fulfill({ json: [oldThread] });
      // The old analysis thread is only visible when the app requests both categories.
      return route.fulfill({ json: url.searchParams.get('mode') === 'all' ? availableThreads : [queryThread] });
    }
    if (path === '/conversations/old-analysis/messages') {
      return route.fulfill({ json: [{
        id: 'old-answer', role: 'assistant', conversation_id: oldThread.id, created_at: date,
        content: [
          'Previous shipment analysis.',
          '',
          '## Recommendations',
          '',
          '1. **Boost driver acceptance rate**',
          '   - *Finding:* Only 33.3% of ride requests are accepted.',
          '   - Check the `accepted_requests` metric.',
          '',
          '| Metric | Rate |',
          '| --- | --- |',
          '| Acceptance | 33.3% |',
        ].join('\n'),
      }] });
    }
    if (path.endsWith('/messages') && request.method() === 'GET') return route.fulfill({ json: savedMessages[path] ?? [] });
    if (path === '/conversations/query/messages' && request.method() === 'POST') {
      const { content } = request.postDataJSON();
      const report = content === 'Review carrier performance and delivery reliability';
      const noMatches = content === 'Find the unknown carrier';
      if (content === 'Fail this request') {
        return route.fulfill({
          contentType: 'text/event-stream',
          body: 'event: token\ndata: {"delta":"Incomplete response"}\n\nevent: error\ndata: {"message":"Could not run this request"}\n\n',
        });
      }
      const funnel = content.startsWith('Show funnel');
      const analysis = content.startsWith('Plot') || funnel;
      const result = {
        status: 'success',
        execution_ms: 42,
        message: {
          id: analysis ? 'analysis-answer' : 'sql-answer', role: 'assistant',
          conversation_id: queryThread.id, created_at: date,
          content: noMatches ? 'No records matched this query.' : report
            ? 'Lake Freight shipped nearly twice as many orders as Harbor Logistics, but its on-time rate was lower.\n\nLake completed 96 of 120 shipments on time (80%). Harbor completed 51 of 60 on time (85%). Lake accounted for 24 of the 33 late shipments, making it the clearest place to investigate delays.\n\nStart by breaking down Lake’s late shipments by route and time of day. The carrier figures alone cannot establish the cause.'
            : analysis ? 'Delivery times increased with distance.' : 'Two carriers shipped orders. Lake Freight handled half the shipments.',
          sql_generated: analysis ? null : 'SELECT carrier FROM shipments',
          reasoning: analysis ? null : 'The shipments table has the **carrier** field.',
          confidence_score: analysis ? null : 0.91,
          confidence_label: analysis ? null : 'high',
          chart_data: report ? {
            type: 'bar', title: 'On-time delivery by carrier', data: [{ carrier: 'Lake Freight', on_time_pct: 80 }, { carrier: 'Harbor', on_time_pct: 85 }],
            x_key: 'carrier', y_keys: ['on_time_pct'],
          } : funnel
            ? { type: 'funnel', title: 'Shipment funnel', data: [{ stage: 'Requested', count: 20 }, { stage: 'Completed after carrier confirmation', count: 5 }], x_key: 'stage', y_keys: ['count'] }
            : analysis ? {
              type: 'scatter', title: 'Distance and delivery time', data: [{ distance: 10, time: 20 }], x_key: 'distance', y_keys: ['time'],
              additional_charts: [{ type: 'bar', title: 'Deliveries by carrier', data: [{ carrier: 'Lake Freight', deliveries: 2 }], x_key: 'carrier', y_keys: ['deliveries'] }],
            } : null,
        },
        results: noMatches ? [] : report
          ? [{ carrier: 'Lake Freight', shipments: 120, on_time: 96 }, { carrier: 'Harbor Logistics', shipments: 60, on_time: 51 }]
          : analysis ? null : [{ carrier: 'Lake Freight' }, { carrier: 'Harbor Logistics' }],
        row_count: noMatches ? 0 : 2,
        operation_type: 'read',
      };
      const { message, ...savedResult } = result;
      savedMessages[path] = [...(savedMessages[path] ?? []), { ...message, result: savedResult }];
      return route.fulfill({
        contentType: 'text/event-stream',
        body: `event: result\ndata: ${JSON.stringify(result)}\n\nevent: done\ndata: [DONE]\n\n`,
      });
    }
    return route.fulfill({ status: 404, json: { detail: `Unexpected test route: ${path}` } });
  });
});

async function openNotebook(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Freight Ops\b/ }).click();
  await expect(page.getByRole('heading', { name: 'Query notebook' })).toBeVisible();
}

test('tests a saved connection without opening or unlinking it', async ({ page }) => {
  await page.route('**/api/v1/databases/freight/test', route => route.fulfill({
    json: { status: 'success', message: 'Connection successful' },
  }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Test connection to Freight Ops' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Connection successful' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Databases' })).toBeVisible();
});

test('shows the failure instead of a success summary for an old failed query', async ({ page }) => {
  await page.route('**/api/v1/conversations/query/messages*', route => route.fulfill({ json: [{
    id: 'failed-sql', role: 'assistant', conversation_id: queryThread.id, created_at: date,
    content: 'I ran the query, but there are no result rows to summarize.',
    sql_generated: "INSERT INTO users (name) VALUES ('tester')",
    confidence_score: .64, result: { status: 'error', error: 'A value is required for column "email".' },
  }] }));
  await openNotebook(page);
  await expect(page.getByRole('alert').filter({ hasText: 'A value is required for column "email".' })).toBeVisible();
  await expect(page.getByText('I ran the query', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show SQL' }).click();
  await expect(page.getByLabel('SQL statement')).toContainText('INSERT INTO users');
});

test('shows one empty result and retains the SQL after reload', async ({ page }) => {
  await openNotebook(page);
  await page.getByRole('textbox', { name: 'Ask your database a question' }).fill('Find the unknown carrier');
  await page.getByRole('button', { name: 'Run query' }).click();
  const answer = page.getByText('No records matched this query.', { exact: true });
  await expect(answer).toBeVisible();
  await expect(page.getByText('Query executed cleanly but returned 0 rows.')).toHaveCount(0);
  await page.reload();
  await expect(answer).toBeVisible();
  await expect(page.getByText('Query executed cleanly but returned 0 rows.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show SQL' }).click();
  await expect(page.getByLabel('SQL statement')).toContainText('SELECT carrier FROM shipments');
});

test('uses the plain-English composer for a database change', async ({ page }) => {
  const prompt = 'Update the carrier from Harbor Logistics to Lake Freight';
  const sql = "UPDATE shipments SET carrier = 'Lake Freight' WHERE carrier = 'Harbor Logistics'";
  await page.route('**/api/v1/conversations/query/messages', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    expect(route.request().postDataJSON()).toEqual({ content: prompt, explanation_style: 'simple' });
    const result = {
      status: 'success', operation_type: 'write', rows_affected: 1, execution_ms: 14,
      message: { id: 'write-result', role: 'assistant', conversation_id: queryThread.id, created_at: date,
        content: 'Updated the carrier for one shipment.', sql_generated: sql },
    };
    return route.fulfill({ contentType: 'text/event-stream', body: `event: result\ndata: ${JSON.stringify(result)}\n\n` });
  });
  await openNotebook(page);
  await expect(page.getByRole('button', { name: 'SQL', exact: true })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Ask your database a question' }).fill(prompt);
  await page.getByRole('button', { name: 'Run query' }).click();
  await expect(page.getByText('Updated the carrier for one shipment.')).toBeVisible();
  await expect(page.getByText('1 row(s) affected')).toBeVisible();
  await page.getByRole('button', { name: 'Show SQL' }).click();
  await expect(page.getByLabel('SQL statement')).toContainText(sql);
});

test('sends SQL and chart requests through one thread with per-request explanation detail', async ({ page }) => {
  await openNotebook(page);
  const sidebar = page.getByRole('complementary', { name: 'Database schema' });
  const tools = page.getByRole('group', { name: 'Workspace tools' });
  await expect(sidebar).toBeHidden();
  await expect(tools.getByRole('button', { name: 'Refresh schema' })).toBeVisible();
  await tools.getByRole('button', { name: 'Browse schema' }).click();
  await expect(sidebar).toBeVisible();
  await tools.getByRole('button', { name: 'Hide schema' }).click();
  await expect(sidebar).toBeHidden();
  await expect(tools.getByRole('button', { name: 'Browse schema' })).toBeVisible();
  const input = page.getByRole('textbox', { name: 'Ask your database a question' });
  const detail = page.getByLabel('Explanation detail');
  const run = page.getByRole('button', { name: 'Run query' });
  const sqlPrompt = 'List the carriers';
  await input.fill(sqlPrompt);
  const sqlRequest = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/conversations/query/messages'));
  await run.click();
  expect((await sqlRequest).postDataJSON()).toEqual({ content: sqlPrompt, explanation_style: 'simple' });
  const reply = page.getByRole('article', { name: 'Response', exact: true });
  await expect(reply.locator('.answer-lead')).toHaveText('Two carriers shipped orders.');
  await expect(reply.getByText('Lake Freight handled half the shipments.')).toBeVisible();
  const footer = reply.locator('footer');
  const reason = footer.getByRole('button', { name: 'Why this query' });
  await expect(footer.getByText('42 ms')).toBeVisible();
  await expect(footer.getByText('Confidence 91% (high)')).toBeVisible();
  await expect(reason).toHaveAttribute('aria-expanded', 'false');
  await reason.click();
  await expect(footer.getByText('The shipments table has the carrier field.')).toBeVisible();
  await expect(footer.locator('strong')).toHaveText('carrier');
  await expect(reply).toHaveCSS('border-top-width', '2px');
  await expect(reply).toHaveCSS('border-top-color', 'rgb(0, 0, 0)');
  await expect(page.getByText('SELECT carrier FROM shipments')).toBeHidden();
  await page.getByRole('button', { name: 'Show SQL' }).click();
  await expect(page.getByText('SELECT carrier FROM shipments')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Filter results' }).fill('Lake');
  await expect(page.getByRole('cell', { name: 'Lake Freight' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Harbor Logistics' })).toBeHidden();

  const chartPrompt = 'Plot delivery time by distance';
  await detail.selectOption('detailed');
  await input.fill(chartPrompt);
  const chartRequest = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/conversations/query/messages'));
  await run.click();
  expect((await chartRequest).postDataJSON()).toEqual({ content: chartPrompt, explanation_style: 'detailed' });
  await expect(page.getByRole('region', { name: 'Distance and delivery time' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deliveries by carrier' })).toBeVisible();
  await expect(page.getByText('Two carriers shipped orders.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'BaseWise', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^(Analysis|Query) result$/ })).toHaveCount(0);
});

test('gives an overflowing funnel the full notebook width and fits its labels on phones', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 900 });
  await openNotebook(page);
  await page.getByRole('textbox', { name: 'Ask your database a question' }).fill('Show funnel for shipments');
  await page.getByRole('button', { name: 'Run query' }).click();
  const chart = page.getByRole('region', { name: 'Shipment funnel' });
  await expect(chart.getByText('25%', { exact: true })).toBeVisible();
  await expect(chart.getByText('NaN%')).toHaveCount(0);
  await expect(chart).toHaveCSS('border-top-width', '1px');
  const body = page.locator('.notebook-result-body').filter({ has: chart });
  const stage = chart.getByText('Completed after carrier confirmation', { exact: true });
  await expect(body).toHaveAttribute('data-wide-charts', 'true');
  await expect.poll(async () => (await body.boundingBox())!.width - (await chart.boundingBox())!.width).toBeLessThan(2);
  const desktop = await chart.boundingBox();
  await page.setViewportSize({ width: 375, height: 760 });
  await expect.poll(async () => (await chart.boundingBox())?.width ?? Infinity).toBeLessThan(desktop!.width);
  await expect.poll(async () => {
    const [labelBox, chartBox] = await Promise.all([stage.boundingBox(), chart.boundingBox()]);
    return labelBox!.x + labelBox!.width - (chartBox!.x + chartBox!.width);
  }).toBeLessThanOrEqual(0);
  await expect.poll(() => page.locator('.chat-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('keeps older threads accessible after creating a new notebook thread', async ({ page }) => {
  await openNotebook(page);
  const history = page.getByRole('complementary', { name: 'Conversation history' });
  await history.getByRole('searchbox', { name: 'Search conversations' }).fill('previous shipment');
  await expect(history.getByRole('list', { name: 'Search results' })).toBeVisible();
  await history.getByRole('button', { name: oldThread.title }).click();
  await expect(page.getByText('Previous shipment analysis.')).toBeVisible();
  await expect(page).toHaveURL(/thread=old-analysis/);
  await page.reload();
  await expect(page.getByText('Previous shipment analysis.')).toBeVisible();
  const savedReply = page.getByRole('article', { name: 'Response' });
  await expect(savedReply.getByRole('heading', { name: 'Recommendations' })).toBeVisible();
  await expect(savedReply.locator('ol > li strong')).toHaveText('Boost driver acceptance rate');
  await expect(savedReply.locator('ol > li > ul em')).toHaveText('Finding:');
  await expect(savedReply.locator('code')).toHaveText('accepted_requests');
  await expect(savedReply.getByRole('cell', { name: '33.3%' })).toBeVisible();
  await page.getByRole('button', { name: 'New query thread' }).click();
  await expect(history.getByRole('button', { name: newThread.title })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('heading', { name: 'Ask your first question' })).toBeVisible();
  await history.getByRole('button', { name: oldThread.title }).click();
  await expect(page.getByText('Previous shipment analysis.')).toBeVisible();
});

test('restores a previous result table and timing after a full reload', async ({ page }) => {
  await openNotebook(page);
  await page.getByRole('textbox', { name: 'Ask your database a question' }).fill('List the carriers');
  await page.getByRole('button', { name: 'Run query' }).click();
  await expect(page.getByRole('cell', { name: 'Lake Freight' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('cell', { name: 'Lake Freight' })).toBeVisible();
  await expect(page.getByText('42 ms')).toBeVisible();
  await expect(page).toHaveURL(/db=freight&thread=query/);
});

test('loads earlier messages without losing the current conversation', async ({ page }) => {
  const recent = Array.from({ length: 40 }, (_, index) => ({
    id: `recent-${index}`, role: 'assistant', conversation_id: queryThread.id,
    created_at: date, content: `Recent message ${index + 1}`,
  }));
  await page.route('**/api/v1/conversations/query/messages?*', async route => {
    const url = new URL(route.request().url());
    const before = url.searchParams.get('before');
    expect(url.searchParams.get('limit')).toBe('40');
    if (!before) return route.fulfill({ json: recent });
    expect(before).toBe(recent[0].id);
    return route.fulfill({ json: [{ ...recent[0], id: 'earlier', content: 'Earlier context' }] });
  });
  await openNotebook(page);
  await expect(page.getByText('Recent message 40', { exact: true })).toBeVisible();
  await expect(page.getByText('Earlier context')).toHaveCount(0);
  await page.locator('.chat-scroll').evaluate(node => { node.scrollTop = 0; });
  await page.getByRole('button', { name: 'Load earlier messages' }).click();
  await expect(page.getByText('Earlier context')).toBeVisible();
  await expect(page.getByText('Recent message 40', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Load earlier messages' })).toHaveCount(0);
});

test('preserves a multiline draft when switching threads', async ({ page }) => {
  await openNotebook(page);
  const input = page.getByRole('textbox', { name: 'Ask your database a question' });
  await input.fill('Compare carriers');
  await input.press('Shift+Enter');
  await input.press('End');
  await page.keyboard.insertText('Use the last month.');
  const history = page.getByRole('complementary', { name: 'Conversation history' });
  await history.getByRole('button', { name: oldThread.title }).click();
  await expect(input).toHaveValue('');
  await history.getByRole('button', { name: queryThread.title }).click();
  await expect(input).toHaveValue('Compare carriers\nUse the last month.');
  await input.press('Enter');
  await expect(page.getByText('Two carriers shipped orders.')).toBeVisible();
});

test('renews an expired session before retrying an unauthorized stream', async ({ page }) => {
  await openNotebook(page);
  await page.evaluate(() => localStorage.setItem('refresh_token', 'test-refresh'));
  let attempts = 0;
  await page.route('**/api/v1/auth/refresh', async route => {
    expect(route.request().postDataJSON()).toEqual({ refresh_token: 'test-refresh' });
    await route.fulfill({ json: { access_token: 'renewed-token', refresh_token: 'new-refresh' } });
  });
  await page.route('**/api/v1/conversations/query/messages', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 401, json: { detail: 'Expired' } });
    expect(route.request().headers().authorization).toBe('Bearer renewed-token');
    return route.fallback();
  });
  await page.getByRole('textbox', { name: 'Ask your database a question' }).fill('List the carriers');
  await page.getByRole('button', { name: 'Run query' }).click();
  await expect(page.getByText('Two carriers shipped orders.')).toBeVisible();
  expect(attempts).toBe(2);
});

test('shows the desktop notebook with history, analysis and results', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openNotebook(page);
  await page.getByRole('textbox', { name: 'Ask your database a question' }).fill('Review carrier performance and delivery reliability');
  await page.getByLabel('Explanation detail').selectOption('detailed');
  await page.getByRole('button', { name: 'Run query' }).click();
  await expect(page.getByRole('region', { name: 'On-time delivery by carrier' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '120', exact: true })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Conversation history' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace.png'), animations: 'disabled' });
});

test('persists theme and text size across reloads', async ({ page }) => {
  await openNotebook(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByLabel('Theme').selectOption('dark');
  await settings.getByLabel('Text size').selectOption('extra-large');
  await expect(page.locator('html')).toHaveCSS('font-size', '21px');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();

  await page.reload();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(page.locator('html')).toHaveCSS('font-size', '21px');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(settings.getByLabel('Theme')).toHaveValue('dark');
  await expect(settings.getByLabel('Text size')).toHaveValue('extra-large');
});

test('recovers from a failed stream and keeps the notebook usable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await openNotebook(page);
  await page.getByRole('button', { name: 'Browse schema' }).click();
  await expect(page.getByRole('button', { name: /shipments/ })).toBeVisible();
  await page.getByRole('button', { name: 'Hide schema' }).click();
  const input = page.getByRole('textbox', { name: 'Ask your database a question' });
  await input.fill('Fail this request');
  await page.getByRole('button', { name: 'Run query' }).click();
  await expect(page.getByRole('alert')).toHaveText('Could not run this request');
  await expect(page.getByText('Incomplete response')).toHaveCount(0);
  await expect(input).toBeEnabled();
  await input.fill('List the carriers');
  await page.getByRole('button', { name: 'Run query' }).click();
  await expect(page.getByText('Two carriers shipped orders.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
