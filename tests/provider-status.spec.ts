import { test, expect } from '@playwright/test';

test('fixture mode is visible before preparing and saved source survives a provider change', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Fixture mode · sample lessons', { exact: true })).toBeVisible();
  await expect(page.getByText('Sample questions are enabled.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Prepare lesson' }).click();
  await expect(page.locator('.lesson-source')).toContainText('Sample lesson · fixture mode');
  await page.route('**/api/v1/provider-status', route => route.fulfill({ json: {
    provider: 'openai', state: 'authentication_error', model: 'test-model', checkedAt: new Date().toISOString(),
    message: 'The API key was rejected. Update your API configuration.',
  } }));
  await page.reload();
  await expect(page.getByText('OpenAI key rejected', { exact: true })).toBeVisible();
  await expect(page.locator('.lesson-source')).toContainText('Sample lesson · fixture mode');
  await page.getByRole('button', { name: 'Start lesson', exact: true }).click();
  await expect(page.locator('.question-card')).toHaveCount(6);
  await expect(page.locator('.question-card').first().getByRole('radio').first()).toBeEnabled();
});

test('rejected credentials stop generation up front and checking again recovers', async ({ page }) => {
  let state: 'authentication_error' | 'connected' = 'authentication_error';
  let generationRequests = 0;
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/v1/attempts')) generationRequests++; });
  await page.route('**/api/v1/provider-status', route => route.fulfill({ json: {
    provider: 'openai', state, model: 'test-model', checkedAt: new Date().toISOString(),
    message: state === 'connected' ? 'API key accepted and configured model accessible.' : 'The API key was rejected. Update your API configuration.',
  } }));
  await page.goto('/');
  await expect(page.getByText('OpenAI key rejected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Prepare lesson' }).click();
  await expect(page.getByRole('alert')).toContainText('API key was rejected');
  expect(generationRequests).toBe(0);
  await expect(page.getByRole('button', { name: 'Start lesson', exact: true })).toHaveCount(0);
  state = 'connected';
  await page.getByRole('button', { name: 'Check provider connection again' }).click();
  await expect(page.getByText('OpenAI connected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Prepare lesson' }).click();
  await expect(page.getByRole('button', { name: 'Start lesson', exact: true })).toBeVisible();
  expect(generationRequests).toBe(1);
  // The actual API remains fixture-mode: source describes saved content, not the mocked connection.
  await expect(page.locator('.lesson-source')).toContainText('Sample lesson · fixture mode');
});
