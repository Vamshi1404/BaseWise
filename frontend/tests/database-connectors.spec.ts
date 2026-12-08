import { expect, test } from '@playwright/test';

const date = '2026-12-04T09:00:00Z';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access_token', 'connector-test-token'));
  await page.route('**/api/v1/auth/me', route => route.fulfill({ json: { id: 'test', email: 'test@example.com', created_at: date } }));
  await page.route('**/api/v1/databases', route => route.fulfill({ json: [] }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Add database' }).first().click();
});

for (const [name, type, port, suffix] of [
  ['PostgreSQL', 'postgres', '5432', '/sample?sslmode=require'],
  ['MySQL', 'mysql', '3306', '/sample?ssl_check_hostname=true'],
  ['Oracle Database', 'oracle', '1521', '/?service_name=sample&protocol=tcps'],
] as const) {
  test(`configures and verifies ${name} from the built-in engine card`, async ({ page }, info) => {
    await page.route('**/api/v1/databases/check', route => {
      expect(route.request().postDataJSON()).toEqual({
        db_type: type, connection_url: expect.stringContaining(`tester:p%40ss@db.example:${port}${suffix}`),
      });
      return route.fulfill({ json: { status: 'success', message: 'passed' } });
    });
    await page.route('**/api/v1/databases', route => {
      if (route.request().method() !== 'POST') return route.fallback();
      expect(route.request().postDataJSON()).toMatchObject({ display_name: 'Sample', db_type: type });
      return route.fulfill({ status: 201, json: { id: 'linked', display_name: 'Sample', db_type: type, created_at: date } });
    });
    await page.route('**/api/v1/databases/linked/**', route => route.fulfill({ json: [] }));
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await page.getByLabel('Display name').fill('Sample');
    await page.getByLabel('Hostname').fill('db.example');
    await page.getByLabel(type === 'oracle' ? 'Service name' : 'Database name').fill('sample');
    await page.getByLabel('Username').fill('tester');
    await page.getByLabel('Password').fill('p@ss');
    await page.getByRole('button', { name: 'Test connection' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Schema inspection and SQL connection passed.' })).toBeVisible();
    if (type === 'oracle') await page.screenshot({ path: info.outputPath('oracle-connection.png') });
    await page.getByRole('button', { name: 'Save database' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

test('discovers a Neon endpoint and prefills an editable PostgreSQL form', async ({ page }) => {
  await page.route('**/api/v1/database-providers/neon', route => {
    const body = route.request().postDataJSON();
    expect(body.api_key).toBe('neon-test');
    return route.fulfill({ json: body.project
      ? { endpoints: [{ id: 'ep-1', name: 'Main branch', host: 'ep-test.neon.tech', port: 5432, db_type: 'postgres', database: 'neondb' }] }
      : { projects: [{ id: 'project-1', name: 'Research' }] } });
  });
  await page.getByRole('button', { name: /^Neon/ }).click();
  await page.getByLabel('Neon API key').fill('neon-test');
  await page.getByRole('button', { name: 'Find projects' }).click();
  await page.getByRole('combobox', { name: 'Project', exact: true }).selectOption('project-1');
  await page.getByRole('button', { name: 'Find database endpoints' }).click();
  await page.getByRole('button', { name: /^Main branch/ }).click();
  await expect(page.getByLabel('Hostname')).toHaveValue('ep-test.neon.tech');
  await expect(page.getByLabel('Password')).toBeEmpty();
});

test('discovers AWS RDS and carries the selected engine into setup on mobile', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath('connector-mobile.png') });
  await page.route('**/api/v1/database-providers/aws', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { configured: true, external_id: 'example-id' } });
    expect(route.request().postDataJSON()).toMatchObject({ region: 'us-east-1' });
    return route.fulfill({ json: { endpoints: [{ id: 'rds-1', name: 'inventory', host: 'db.rds.amazonaws.com', port: 3306, db_type: 'mysql', database: 'inventory' }] } });
  });
  await page.getByRole('button', { name: /^AWS RDS/ }).click();
  await expect(page.getByLabel('External ID')).toHaveValue('example-id');
  await page.getByLabel('IAM role ARN').fill('arn:aws:iam::123456789012:role/BaseWise');
  await page.getByRole('button', { name: 'Find database endpoints' }).click();
  await page.getByRole('button', { name: /^inventory/ }).click();
  await expect(page.getByRole('heading', { name: 'Connect MySQL' })).toBeVisible();
  await expect(page.getByLabel('Hostname')).toHaveValue('db.rds.amazonaws.com');
});
