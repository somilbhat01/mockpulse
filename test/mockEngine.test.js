'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MockPulseServer,
  getStarterConfig,
  normalizePath,
  matchRoutePath,
  renderTemplate,
  findMatchingRoute,
  recordToRoute,
  exportCodeStub
} = require('../src/mockEngine');
const { verifyLicenseKey } = require('../src/license');
const { convertOpenApiPath, importOpenApiSpec } = require('../src/openapiImporter');
const { getWebviewHtml } = require('../src/webviewHtml');

test('matchRoutePath supports static, :param, and wildcard routes', () => {
  const exact = matchRoutePath('/api/users/me', '/api/users/me');
  assert.equal(exact.matched, true);

  const param = matchRoutePath('/api/users/:id', '/api/users/42');
  assert.equal(param.matched, true);
  assert.equal(param.params.id, '42');
  assert.ok(exact.score > param.score);

  const wild = matchRoutePath('/webhooks/*', '/webhooks/stripe/v1');
  assert.equal(wild.matched, true);
  assert.equal(wild.params['*'], 'stripe/v1');
});

test('renderTemplate expands built-in tokens and request context safely', () => {
  const rendered = renderTemplate(
    {
      id: '{{$uuid}}',
      userId: '{{params.id}}',
      filter: '{{query.status}}',
      email: '{{body.user.email}}',
      safe: '{{body.__proto__}}'
    },
    {
      params: { id: '99' },
      query: { status: 'active' },
      body: { user: { email: 'dev@mockpulse.local' } }
    }
  );

  assert.match(rendered.id, /^[0-9a-f-]{36}$/i);
  assert.equal(rendered.userId, '99');
  assert.equal(rendered.filter, 'active');
  assert.equal(rendered.email, 'dev@mockpulse.local');
  assert.equal(rendered.safe, '');
});

test('MockPulseServer serves routes, captures logs, and injects chaos faults', async () => {
  const server = new MockPulseServer({
    routes: getStarterConfig().routes
  });

  const port = await server.start(0);
  try {
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Dynamic param route
    const res1 = await fetch(`${baseUrl}/api/users/77`);
    assert.equal(res1.status, 200);
    const json1 = await res1.json();
    assert.equal(json1.id, '77');

    // 2. POST with JSON body interpolation
    const res2 = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'hello@world.dev' })
    });
    assert.equal(res2.status, 201);
    const json2 = await res2.json();
    assert.equal(json2.email, 'hello@world.dev');
    assert.equal(server.logs.length, 2);

    // 3. Chaos fault injection
    server.setChaosConfig({ enabled: true, extraDelayMs: 5, errorRate: 1, errorStatus: 503 });
    const res3 = await fetch(`${baseUrl}/api/health`);
    assert.equal(res3.status, 503);
    assert.equal(server.logs[0].chaosTriggered, true);
  } finally {
    await server.stop();
  }
});

test('recordToRoute and exportCodeStub produce valid route and Go/Node/cURL snippets', () => {
  const captured = {
    method: 'POST',
    path: '/webhooks/github',
    status: 200,
    parsedBody: { event: 'push' }
  };

  const route = recordToRoute(captured);
  assert.equal(route.method, 'POST');
  assert.equal(route.path, '/webhooks/github');

  const curl = exportCodeStub(captured, 'curl', 'http://127.0.0.1:4010');
  assert.match(curl, /curl -X POST/);

  const goCode = exportCodeStub(captured, 'go-handler');
  assert.match(goCode, /func handleWebhooksGithub/);

  const nodeCode = exportCodeStub(captured, 'node-handler');
  assert.match(nodeCode, /export async function handler/);
});

test('verifyLicenseKey validates local preview key and rejects empty keys', async () => {
  const empty = await verifyLicenseKey('');
  assert.equal(empty.valid, false);

  const preview = await verifyLicenseKey('MP-PRO-PREVIEW');
  assert.equal(preview.valid, true);
  assert.equal(preview.tier, 'pro');
});

test('importOpenApiSpec converts paths, resolves $refs, and guards against cycles', () => {
  assert.equal(convertOpenApiPath('/orders/{orderId}/items'), '/orders/:orderId/items');

  const spec = {
    openapi: '3.0.0',
    components: {
      schemas: {
        User: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            email: { type: 'string', format: 'email' },
            manager: { $ref: '#/components/schemas/User' }
          }
        }
      }
    },
    paths: {
      '/users/{id}': {
        get: {
          summary: 'Fetch user',
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/User' }
                }
              }
            }
          }
        }
      }
    }
  };

  const routes = importOpenApiSpec(spec);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].method, 'GET');
  assert.equal(routes[0].path, '/users/:id');
  assert.equal(routes[0].body.id, '{{$uuid}}');
  assert.equal(routes[0].body.email, 'user@example.com');
  assert.deepEqual(routes[0].body.manager, {});
});

test('getWebviewHtml emits syntactically valid inline JavaScript', () => {
  const html = getWebviewHtml('vscode-webview://test');
  const match = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, 'expected inline <script> tag');
  assert.doesNotThrow(() => new Function(match[1]));
});

test('route matching handles trailing slashes, encoded params, disabled routes, and ANY method', () => {
  assert.equal(normalizePath('/api/orders///'), '/api/orders');
  assert.equal(normalizePath('///'), '/');

  const encoded = matchRoutePath('/api/users/:name', '/api/users/Ada%20Lovelace/');
  assert.equal(encoded.matched, true);
  assert.equal(encoded.params.name, 'Ada Lovelace');

  const routes = [
    { id: 'off', enabled: false, method: 'GET', path: '/api/ping' },
    { id: 'any', enabled: true, method: 'ANY', path: '/api/ping' },
    { id: 'post', enabled: true, method: 'POST', path: '/api/ping' }
  ];

  assert.equal(findMatchingRoute(routes, 'GET', '/api/ping')?.route.id, 'any');
  assert.equal(findMatchingRoute(routes, 'POST', '/api/ping')?.route.id, 'post');
  assert.equal(findMatchingRoute(routes, 'GET', '/api/unknown'), null);
});

test('MockPulseServer handles CORS preflight, 404, and concurrent chaos requests cleanly', async () => {
  const server = new MockPulseServer({
    routes: [
      {
        id: 'concurrent-ok',
        enabled: true,
        method: 'GET',
        path: '/api/stress',
        status: 200,
        delayMs: 10,
        errorRate: 0,
        body: { ok: true, id: '{{$uuid}}' }
      }
    ],
    maxLogs: 25
  });

  const port = await server.start(0);
  try {
    const baseUrl = `http://127.0.0.1:${port}`;

    // CORS preflight
    const optRes = await fetch(`${baseUrl}/api/stress`, { method: 'OPTIONS' });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

    // 404 for unmatched route
    const missRes = await fetch(`${baseUrl}/api/nope`);
    assert.equal(missRes.status, 404);

    // 20 simultaneous requests under probabilistic Chaos Mode (50% 429 + 15ms extra delay)
    server.setChaosConfig({ enabled: true, extraDelayMs: 15, errorRate: 0.5, errorStatus: 429 });
    const responses = await Promise.all(
      Array.from({ length: 20 }, () => fetch(`${baseUrl}/api/stress`))
    );

    for (const res of responses) {
      assert.ok(res.status === 200 || res.status === 429, `unexpected status ${res.status}`);
    }

    // 1 (404) + 20 (stress) = 21 logs captured (OPTIONS is not logged)
    assert.equal(server.logs.length, 21);
  } finally {
    await server.stop();
  }
});
