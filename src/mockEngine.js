'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB safety cap for local capture
const DEFAULT_MAX_LOGS = 200;

/**
 * Returns a starter routes configuration for new workspaces.
 */
function getStarterConfig() {
  return {
    version: 1,
    routes: [
      {
        id: 'health-check',
        name: 'Health Check',
        enabled: true,
        method: 'GET',
        path: '/api/health',
        status: 200,
        delayMs: 0,
        errorRate: 0,
        headers: { 'Content-Type': 'application/json' },
        body: {
          ok: true,
          service: 'mockpulse',
          timestamp: '{{$isoDate}}'
        }
      },
      {
        id: 'list-users',
        name: 'List Users',
        enabled: true,
        method: 'GET',
        path: '/api/users',
        status: 200,
        delayMs: 40,
        errorRate: 0,
        headers: { 'Content-Type': 'application/json' },
        body: {
          users: [
            { id: '1', name: 'Aarav Patel', role: 'admin' },
            { id: '2', name: 'Maya Lin', role: 'developer' }
          ],
          total: 2
        }
      },
      {
        id: 'get-user',
        name: 'Get User by ID',
        enabled: true,
        method: 'GET',
        path: '/api/users/:id',
        status: 200,
        delayMs: 60,
        errorRate: 0,
        headers: { 'Content-Type': 'application/json' },
        body: {
          id: '{{params.id}}',
          name: 'User {{params.id}}',
          active: true,
          fetchedAt: '{{$isoDate}}'
        }
      },
      {
        id: 'create-user',
        name: 'Create User',
        enabled: true,
        method: 'POST',
        path: '/api/users',
        status: 201,
        delayMs: 80,
        errorRate: 0,
        headers: { 'Content-Type': 'application/json' },
        body: {
          id: '{{$uuid}}',
          email: '{{body.email}}',
          created: true,
          createdAt: '{{$isoDate}}'
        }
      },
      {
        id: 'stripe-webhook',
        name: 'Webhook Receiver Example',
        enabled: true,
        method: 'POST',
        path: '/webhooks/payments',
        status: 200,
        delayMs: 0,
        errorRate: 0,
        headers: { 'Content-Type': 'application/json' },
        body: {
          received: true,
          eventId: '{{$uuid}}'
        }
      }
    ]
  };
}

/**
 * Normalizes a URL path for consistent route matching.
 * @param {string} rawPath
 * @returns {string}
 */
function normalizePath(rawPath) {
  if (!rawPath) return '/';
  const cleaned = rawPath.split('?')[0].trim();
  if (!cleaned || cleaned === '/') return '/';
  const withSlash = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return withSlash.replace(/\/+$/, '') || '/';
}

/**
 * Matches a route pattern (supports :param and trailing *) against a request path.
 * Returns { matched, params, score } where higher score = more specific match.
 * @param {string} pattern
 * @param {string} actualPath
 */
function matchRoutePath(pattern, actualPath) {
  const normPattern = normalizePath(pattern);
  const normActual = normalizePath(actualPath);

  if (normPattern === normActual) {
    const segments = normPattern === '/' ? 1 : normPattern.slice(1).split('/').length;
    return { matched: true, params: {}, score: segments * 10 };
  }

  const pSegs = normPattern === '/' ? [] : normPattern.slice(1).split('/');
  const aSegs = normActual === '/' ? [] : normActual.slice(1).split('/');

  const params = {};
  let score = 0;

  for (let i = 0; i < pSegs.length; i += 1) {
    const p = pSegs[i];
    if (p === '*') {
      params['*'] = aSegs.slice(i).join('/');
      return { matched: true, params, score };
    }
    if (i >= aSegs.length) {
      return { matched: false, params: {}, score: 0 };
    }
    const a = aSegs[i];
    if (p.startsWith(':') && p.length > 1) {
      params[p.slice(1)] = decodeURIComponentSafe(a);
      score += 5;
    } else if (p === a) {
      score += 10;
    } else {
      return { matched: false, params: {}, score: 0 };
    }
  }

  if (pSegs.length !== aSegs.length) {
    return { matched: false, params: {}, score: 0 };
  }

  return { matched: true, params, score };
}

function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Safely reads a nested property via dot-path without traversing prototype properties.
 * @param {unknown} obj
 * @param {string} dotPath
 * @returns {string}
 */
function getNestedValue(obj, dotPath) {
  if (!obj || typeof obj !== 'object' || !dotPath) return '';
  const parts = dotPath.split('.');
  let current = obj;
  for (const part of parts) {
    if (
      current === null ||
      typeof current !== 'object' ||
      !Object.prototype.hasOwnProperty.call(current, part)
    ) {
      return '';
    }
    current = current[part];
  }
  if (current === null || current === undefined) return '';
  return typeof current === 'object' ? JSON.stringify(current) : String(current);
}

/**
 * Replaces template tokens like {{$uuid}}, {{$isoDate}}, {{params.id}}, {{body.email}}.
 * @param {unknown} value
 * @param {{ params?: Record<string, string>, query?: Record<string, string>, body?: unknown }} ctx
 * @returns {unknown}
 */
function renderTemplate(value, ctx) {
  if (typeof value === 'string') {
    return value.replace(/\{\{([^}]+)\}\}/g, (_, rawToken) => {
      const token = rawToken.trim();
      if (token === '$uuid') return crypto.randomUUID();
      if (token === '$timestamp') return String(Date.now());
      if (token === '$isoDate') return new Date().toISOString();

      const randMatch = /^\$randomInt\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/.exec(token);
      if (randMatch) {
        const min = Number.parseInt(randMatch[1], 10);
        const max = Number.parseInt(randMatch[2], 10);
        const low = Math.min(min, max);
        const high = Math.max(min, max);
        return String(crypto.randomInt(low, high + 1));
      }

      if (token.startsWith('params.')) {
        return getNestedValue(ctx.params, token.slice('params.'.length));
      }
      if (token.startsWith('query.')) {
        return getNestedValue(ctx.query, token.slice('query.'.length));
      }
      if (token.startsWith('body.')) {
        return getNestedValue(ctx.body, token.slice('body.'.length));
      }
      return '';
    });
  }

  if (Array.isArray(value)) {
    return value.map((item) => renderTemplate(item, ctx));
  }

  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = renderTemplate(v, ctx);
    }
    return out;
  }

  return value;
}

/**
 * Finds the best matching enabled route for the request method + path.
 */
function findMatchingRoute(routes, method, reqPath) {
  const upperMethod = String(method || 'GET').toUpperCase();
  let best = null;

  for (const route of routes) {
    if (route.enabled === false) continue;
    const routeMethod = String(route.method || 'GET').toUpperCase();
    if (routeMethod !== upperMethod && routeMethod !== '*' && routeMethod !== 'ANY') {
      continue;
    }
    const result = matchRoutePath(route.path || '/', reqPath);
    if (!result.matched) continue;

    // Slight tie-breaker bonus for exact method over wildcard method
    const methodBonus = routeMethod === upperMethod ? 1 : 0;
    const totalScore = result.score + methodBonus;
    if (!best || totalScore > best.score) {
      best = { route, params: result.params, score: totalScore };
    }
  }

  return best;
}

/**
 * Converts a captured request log entry into a reusable mock route object.
 */
function recordToRoute(captured) {
  const method = String(captured.method || 'GET').toUpperCase();
  const cleanPath = normalizePath(captured.path || '/');
  const slug = cleanPath
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'root';

  let bodyPayload = { ok: true, echoedFrom: `${method} ${cleanPath}` };
  if (captured.parsedBody && typeof captured.parsedBody === 'object') {
    bodyPayload = {
      ok: true,
      received: captured.parsedBody,
      timestamp: '{{$isoDate}}'
    };
  }

  return {
    id: `recorded-${method.toLowerCase()}-${slug}-${Date.now().toString().slice(-4)}`,
    name: `Recorded ${method} ${cleanPath}`,
    enabled: true,
    method,
    path: cleanPath,
    status: captured.status && captured.status !== 404 ? captured.status : 200,
    delayMs: 0,
    errorRate: 0,
    headers: { 'Content-Type': 'application/json' },
    body: bodyPayload
  };
}

/**
 * Generates clean Go, Node.js, or cURL code stubs from a route or captured request.
 * @param {{ method?: string, path?: string, body?: unknown, parsedBody?: unknown, headers?: Record<string, string> }} item
 * @param {'curl' | 'go-handler' | 'node-handler'} lang
 * @param {string} [baseUrl]
 * @returns {string}
 */
function exportCodeStub(item, lang, baseUrl = 'http://127.0.0.1:4010') {
  const method = String(item.method || 'GET').toUpperCase();
  const routePath = normalizePath(item.path || '/api/example');
  const sampleBody = item.parsedBody ?? item.body ?? { ok: true };
  const prettyJson = typeof sampleBody === 'string'
    ? sampleBody
    : JSON.stringify(sampleBody, null, 2);

  if (lang === 'curl') {
    const lines = [`curl -X ${method} "${baseUrl}${routePath}"`];
    lines.push('  -H "Content-Type: application/json"');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && prettyJson) {
      const compact = typeof sampleBody === 'string' ? sampleBody : JSON.stringify(sampleBody);
      lines.push(`  -d '${compact.replace(/'/g, "'\\''")}'`);
    }
    return lines.join(' \\\n');
  }

  if (lang === 'go-handler') {
    const suffix = routePath
      .split('/')
      .filter(Boolean)
      .map((s) => s.replace(/[^a-zA-Z0-9]/g, ''))
      .filter(Boolean)
      .map((s) => s[0].toUpperCase() + s.slice(1))
      .join('');
    const fnName = 'handle' + (suffix || 'Root');

    const methodCheck = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(method)
      ? [
          `\tif r.Method != http.Method${method[0] + method.slice(1).toLowerCase()} {`,
          '\t\thttp.Error(w, "method not allowed", http.StatusMethodNotAllowed)',
          '\t\treturn',
          '\t}',
          ''
        ]
      : [];

    return [
      'package main',
      '',
      'import (',
      '\t"encoding/json"',
      '\t"net/http"',
      ')',
      '',
      `// ${fnName} handles ${method} ${routePath}`,
      `func ${fnName}(w http.ResponseWriter, r *http.Request) {`,
      ...methodCheck,
      '\tw.Header().Set("Content-Type", "application/json")',
      '\tw.WriteHeader(http.StatusOK)',
      `\t_ = json.NewEncoder(w).Encode(map[string]any{`,
      '\t\t"ok": true,',
      `\t\t"path": ${JSON.stringify(routePath)},`,
      '\t})',
      '}'
    ].join('\n');
  }

  // node-handler
  return [
    `// Handler for ${method} ${routePath}`,
    `export async function handler(req, res) {`,
    `  if (req.method !== '${method}') {`,
    `    res.writeHead(405, { 'Content-Type': 'application/json' });`,
    `    return res.end(JSON.stringify({ error: 'Method Not Allowed' }));`,
    '  }',
    '',
    `  const payload = ${prettyJson.split('\n').join('\n  ')};`,
    `  res.writeHead(200, { 'Content-Type': 'application/json' });`,
    '  res.end(JSON.stringify(payload));',
    '}'
  ].join('\n');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeded 1 MB limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

class MockPulseServer extends EventEmitter {
  /**
   * @param {{ routes?: Array<object>, maxLogs?: number }} [options]
   */
  constructor(options = {}) {
    super();
    this.routes = Array.isArray(options.routes) ? options.routes : [];
    this.maxLogs = options.maxLogs || DEFAULT_MAX_LOGS;
    this.logs = [];
    this.server = null;
    this.port = null;
    this.host = '127.0.0.1';
    this.chaos = {
      enabled: false,
      extraDelayMs: 400,
      errorRate: 0.25,
      errorStatus: 503
    };
  }

  isRunning() {
    return Boolean(this.server && this.server.listening);
  }

  getBaseUrl() {
    return this.port ? `http://${this.host}:${this.port}` : null;
  }

  setRoutes(routes) {
    this.routes = Array.isArray(routes) ? routes : [];
    this.emit('routesChanged', this.routes);
  }

  setChaosConfig(chaos) {
    this.chaos = {
      enabled: Boolean(chaos?.enabled),
      extraDelayMs: Math.max(0, Number(chaos?.extraDelayMs) || 0),
      errorRate: Math.min(1, Math.max(0, Number(chaos?.errorRate) || 0)),
      errorStatus: Number(chaos?.errorStatus) || 503
    };
    this.emit('chaosChanged', this.chaos);
  }

  clearLogs() {
    this.logs = [];
    this.emit('logsCleared');
  }

  /**
   * @param {number} [port=4010]
   * @param {string} [host='127.0.0.1']
   * @returns {Promise<number>}
   */
  start(port = 4010, host = '127.0.0.1') {
    if (this.isRunning()) {
      return Promise.resolve(this.port);
    }

    this.host = host;
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        this._handleRequest(req, res).catch((err) => {
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: err.message || 'Internal mock error' }));
          }
        });
      });

      server.once('error', (err) => {
        this.server = null;
        this.port = null;
        reject(err);
      });

      server.listen(port, host, () => {
        const addr = server.address();
        this.server = server;
        this.port = typeof addr === 'object' && addr ? addr.port : port;
        this.emit('statusChanged', { running: true, port: this.port, host: this.host });
        resolve(this.port);
      });
    });
  }

  /**
   * Stops the HTTP server immediately, closing active keep-alive connections.
   * @returns {Promise<void>}
   */
  stop() {
    if (!this.server) {
      return Promise.resolve();
    }
    const srv = this.server;
    this.server = null;
    this.port = null;

    return new Promise((resolve) => {
      if (typeof srv.closeAllConnections === 'function') {
        srv.closeAllConnections();
      }
      srv.close(() => {
        this.emit('statusChanged', { running: false, port: null, host: this.host });
        resolve();
      });
    });
  }

  async _handleRequest(req, res) {
    const startedAt = Date.now();
    const method = String(req.method || 'GET').toUpperCase();
    const rawUrl = req.url || '/';
    const parsedUrl = new URL(rawUrl, `http://${this.host}:${this.port || 4010}`);
    const reqPath = normalizePath(parsedUrl.pathname);

    const query = {};
    for (const [k, v] of parsedUrl.searchParams.entries()) {
      query[k] = v;
    }

    // Standard CORS headers so browser apps can call local mocks immediately
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*'
    };

    if (method === 'OPTIONS') {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    const rawBody = await readRequestBody(req);
    let parsedBody = null;
    if (rawBody) {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        parsedBody = null;
      }
    }

    const match = findMatchingRoute(this.routes, method, reqPath);
    let status = 404;
    let matchedRouteId = null;
    let chaosTriggered = false;
    let responseHeaders = { ...corsHeaders, 'Content-Type': 'application/json' };
    let responseBody = JSON.stringify({
      error: 'No mock route matched',
      method,
      path: reqPath,
      hint: 'Use MockPulse Inspector -> "Save as Mock Route" to mock this endpoint.'
    }, null, 2);

    if (match) {
      const { route, params } = match;
      matchedRouteId = route.id || null;

      const routeDelay = Math.max(0, Number(route.delayMs) || 0);
      const chaosDelay = this.chaos.enabled ? this.chaos.extraDelayMs : 0;
      const totalDelay = routeDelay + chaosDelay;
      if (totalDelay > 0) {
        await sleep(totalDelay);
      }

      const routeErrorRate = Math.min(1, Math.max(0, Number(route.errorRate) || 0));
      const effectiveErrorRate = this.chaos.enabled
        ? Math.max(routeErrorRate, this.chaos.errorRate)
        : routeErrorRate;

      if (effectiveErrorRate > 0 && Math.random() < effectiveErrorRate) {
        chaosTriggered = true;
        status = Number(route.errorStatus) || this.chaos.errorStatus || 503;
        responseBody = JSON.stringify({
          error: 'Chaos fault injected by MockPulse',
          routeId: matchedRouteId,
          status
        }, null, 2);
      } else {
        status = Number(route.status) || 200;
        if (route.headers && typeof route.headers === 'object') {
          responseHeaders = { ...corsHeaders, ...route.headers };
        }
        const rendered = renderTemplate(route.body ?? {}, {
          params,
          query,
          body: parsedBody
        });
        responseBody = typeof rendered === 'string'
          ? rendered
          : JSON.stringify(rendered, null, 2);
      }
    }

    if (res.destroyed || res.writableEnded) {
      return;
    }

    res.writeHead(status, responseHeaders);
    res.end(responseBody);

    const logEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      method,
      url: rawUrl,
      path: reqPath,
      query,
      headers: req.headers,
      body: rawBody,
      parsedBody,
      matchedRouteId,
      status,
      durationMs: Date.now() - startedAt,
      chaosTriggered
    };

    this.logs.unshift(logEntry);
    if (this.logs.length > this.maxLogs) {
      this.logs.length = this.maxLogs;
    }

    this.emit('request', logEntry);
  }
}

module.exports = {
  MockPulseServer,
  getStarterConfig,
  normalizePath,
  matchRoutePath,
  renderTemplate,
  findMatchingRoute,
  recordToRoute,
  exportCodeStub
};
