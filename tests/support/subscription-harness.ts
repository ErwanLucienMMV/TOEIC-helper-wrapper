import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

export async function subscriptionHarness() {
  const { openAIMock } = require('../../dist/test/api/test/support/openai-mock.js');
  const { AuthVault } = require('../../dist/test/api/src/auth/vault.js');
  const { ChatGPTAuth } = require('../../dist/test/api/src/auth/chatgpt.js');
  const { ChatGPTProvider } = require('../../dist/test/api/src/auth/provider.js');
  const { Provider } = require('../../dist/test/api/src/provider.js');
  const { AttemptStore } = require('../../dist/test/api/src/store.js');
  const { appModule } = require('../../dist/test/api/src/app.js');
  const { ErrorFilter } = require('../../dist/test/api/src/errors.js');
  const { NestFactory } = require('@nestjs/core');
  const express = require('express');
  const mock = await openAIMock(); const directory = mkdtempSync(join(tmpdir(), 'reading-browser-auth-'));
  let origin = 'http://127.0.0.1:18080';
  const vault = new AuthVault(directory);
  const auth = new ChatGPTAuth(vault, { issuer: mock.issuer, apiBase: mock.apiBase, now: mock.now, origin: () => origin });
  auth.selectProvider('fixture');
  const store = new AttemptStore(':memory:');
  const app = await NestFactory.create(appModule(store, new Provider(undefined, new ChatGPTProvider(auth)), auth), { logger: false });
  app.useGlobalFilters(new ErrorFilter()); app.use(express.static(resolve('dist/web/browser')));
  await app.listen(0, '127.0.0.1'); origin = await app.getUrl();
  return { origin, mock, auth, vault, async close() { await app.close(); store.close(); await mock.close(); rmSync(directory, { recursive: true }); } };
}
