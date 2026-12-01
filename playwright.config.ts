import { defineConfig } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

const envPath = resolve(__dirname, '.env');
const localEnv = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : {};
const port = process.env.WEB_PORT || localEnv.WEB_PORT || '8080';

export default defineConfig({
  testDir: './tests', timeout: 45_000, workers: 1,
  use: { baseURL: process.env.BASE_URL || `http://127.0.0.1:${port}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  reporter: [['list']],
});
