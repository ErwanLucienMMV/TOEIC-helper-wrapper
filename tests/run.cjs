const http = require('node:http');
const https = require('node:https');
const { spawn } = require('node:child_process');

// Compose's internal hostname is the upstream, while Chromium sees the same
// loopback origin as a real user. This preserves the production origin checks.
async function main() {
  const port = process.env.WEB_PORT || '8080';
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Set a valid WEB_PORT for the test deployment.');
  const upstream = new URL(process.env.BASE_URL || `http://127.0.0.1:${port}`);
  const env = { ...process.env };
  let proxy;
  if (!['127.0.0.1', 'localhost'].includes(upstream.hostname)) {
    const origin = new URL(`http://127.0.0.1:${port}`);
    proxy = http.createServer((request, response) => {
      const target = new URL(request.url, upstream);
      const transport = target.protocol === 'https:' ? https : http;
      const outgoing = transport.request(target, { method: request.method, headers: { ...request.headers, host: origin.host } }, incoming => {
        response.writeHead(incoming.statusCode, incoming.headers); incoming.pipe(response);
      });
      outgoing.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end('Test upstream unavailable.'); });
      request.pipe(outgoing);
    });
    await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(Number(port), '127.0.0.1', resolve); });
    env.BASE_URL = origin.origin;
    console.log(`Browser tests use ${origin.origin} through the Compose network.`);
  }
  const run = args => new Promise((resolve, reject) => {
    const child = spawn('npm', args, { stdio: 'inherit', env });
    child.once('error', reject); child.once('exit', code => resolve(code ?? 1));
  });
  try {
    const api = await run(['test']);
    process.exitCode = api || await run(['run', 'test:e2e']);
  } finally {
    if (proxy) { proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve)); }
  }
}
main().catch(() => { console.error('Test runner could not start or complete. Check the deployment URL and WEB_PORT.'); process.exitCode = 1; });
