'use strict';

const crypto = require('node:crypto');

/**
 * Generates the Webview HTML for the MockPulse Inspector Dashboard.
 * @param {string} cspSource
 * @returns {string}
 */
function getWebviewHtml(cspSource) {
  const nonce = crypto.randomBytes(16).toString('base64');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <title>MockPulse Inspector</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background);
      --panel: var(--vscode-sideBar-background, var(--vscode-editor-background));
      --border: var(--vscode-panel-border, #333);
      --text: var(--vscode-foreground);
      --muted: var(--vscode-descriptionForeground);
      --accent: var(--vscode-button-background, #0e639c);
      --accent-hover: var(--vscode-button-hoverBackground, #1177bb);
      --accent-fg: var(--vscode-button-foreground, #fff);
      --input-bg: var(--vscode-input-background);
      --input-fg: var(--vscode-input-foreground);
      --input-border: var(--vscode-input-border, #444);
      --ok: #2ea043;
      --warn: #d29922;
      --err: #f85149;
      --info: #388bfd;
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: var(--vscode-font-family, system-ui, sans-serif);
      font-size: 13px;
      color: var(--text);
      background: var(--bg);
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--border);
      background: var(--panel);
      flex-wrap: wrap;
    }

    .chaos-bar {
      display: none;
      align-items: center;
      gap: 12px;
      padding: 7px 14px;
      border-bottom: 1px solid var(--border);
      background: rgba(248, 81, 73, 0.08);
      font-size: 12px;
      flex-wrap: wrap;
    }
    .chaos-bar.visible { display: flex; }

    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      font-size: 14px;
    }

    .dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--muted);
      display: inline-block;
    }
    .dot.live { background: var(--ok); box-shadow: 0 0 8px var(--ok); }

    .controls {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    input, select, textarea {
      background: var(--input-bg);
      color: var(--input-fg);
      border: 1px solid var(--input-border);
      border-radius: 4px;
      padding: 5px 8px;
      font-family: inherit;
      font-size: 12px;
    }

    button {
      background: var(--accent);
      color: var(--accent-fg);
      border: none;
      border-radius: 4px;
      padding: 5px 10px;
      font-size: 12px;
      cursor: pointer;
      font-weight: 500;
    }
    button:hover { background: var(--accent-hover); }
    button.secondary {
      background: transparent;
      color: var(--text);
      border: 1px solid var(--border);
    }
    button.secondary:hover { background: rgba(128,128,128,0.15); }
    button.danger { background: #b62324; color: #fff; }
    button.danger:hover { background: #d03132; }

    .badge {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .badge.pro { border-color: var(--warn); color: var(--warn); }

    .tabs {
      display: flex;
      gap: 2px;
      padding: 0 14px;
      border-bottom: 1px solid var(--border);
      background: var(--panel);
    }

    .tab {
      background: transparent;
      color: var(--muted);
      border: none;
      border-bottom: 2px solid transparent;
      border-radius: 0;
      padding: 8px 12px;
      font-weight: 500;
    }
    .tab.active {
      color: var(--text);
      border-bottom-color: var(--accent);
    }

    .main {
      flex: 1;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    .view { display: none; flex: 1; overflow: hidden; }
    .view.active { display: flex; }

    .split {
      display: grid;
      grid-template-columns: 340px 1fr;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
    @media (max-width: 720px) {
      .split { grid-template-columns: 1fr; grid-template-rows: 210px 1fr; }
    }

    .pane-left {
      border-right: 1px solid var(--border);
      overflow-y: auto;
      display: flex;
      flex-direction: column;
    }
    .pane-right {
      overflow-y: auto;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .pane-toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      font-size: 12px;
      color: var(--muted);
      gap: 6px;
    }

    .filter-bar {
      display: flex;
      gap: 6px;
      padding: 6px 8px;
      border-bottom: 1px solid var(--border);
      background: var(--panel);
    }
    .filter-bar input { flex: 1; min-width: 0; }

    .log-item {
      padding: 9px 10px;
      border-bottom: 1px solid var(--border);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .log-item:hover { background: rgba(128,128,128,0.08); }
    .log-item.selected { background: rgba(56,139,253,0.14); border-left: 3px solid var(--info); }

    .row { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
    .method { font-weight: 700; font-size: 11px; padding: 1px 5px; border-radius: 3px; }
    .m-GET { color: var(--ok); background: rgba(46,160,67,0.15); }
    .m-POST { color: var(--info); background: rgba(56,139,253,0.15); }
    .m-PUT, .m-PATCH { color: var(--warn); background: rgba(210,153,34,0.15); }
    .m-DELETE { color: var(--err); background: rgba(248,81,73,0.15); }

    .status-ok { color: var(--ok); font-weight: 600; }
    .status-err { color: var(--err); font-weight: 600; }

    .mono { font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; }
    pre {
      margin: 0;
      padding: 10px;
      border-radius: 5px;
      border: 1px solid var(--border);
      background: var(--panel);
      overflow-x: auto;
      white-space: pre-wrap;
      word-break: break-word;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 12px;
    }

    .card {
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 12px;
      background: var(--panel);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .routes-wrap {
      padding: 14px;
      overflow-y: auto;
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .grid-5 {
      display: grid;
      grid-template-columns: 95px 1fr 80px 85px 85px;
      gap: 8px;
    }

    .empty {
      padding: 28px 16px;
      text-align: center;
      color: var(--muted);
    }

    .toast {
      position: fixed;
      bottom: 12px;
      right: 12px;
      background: var(--accent);
      color: var(--accent-fg);
      padding: 7px 12px;
      border-radius: 4px;
      font-size: 12px;
      display: none;
    }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="brand">
      <span id="statusDot" class="dot"></span>
      <span>MockPulse</span>
      <span id="tierBadge" class="badge">FREE</span>
      <span id="baseUrlText" class="mono" style="color: var(--muted);">Stopped</span>
    </div>
    <div class="controls">
      <label style="font-size: 12px; color: var(--muted);">Port</label>
      <input id="portInput" type="number" value="4010" min="1024" max="65535" style="width: 78px;" />
      <button id="toggleServerBtn">Start Server</button>
      <button id="copyUrlBtn" class="secondary">Copy URL</button>
      <button id="chaosToggleBtn" class="secondary">Chaos: OFF</button>
      <button id="activateProBtn" class="secondary">Activate Pro</button>
    </div>
  </div>

  <div id="chaosBar" class="chaos-bar">
    <strong>Chaos Injection Active:</strong>
    <label>Extra Delay (ms) <input id="chaosDelayInput" type="number" min="0" max="30000" value="400" style="width:72px;" /></label>
    <label>Error Rate (%) <input id="chaosRateInput" type="number" min="0" max="100" value="25" style="width:62px;" /></label>
    <label>Error Status
      <select id="chaosStatusSelect">
        <option value="503">503 Service Unavailable</option>
        <option value="500">500 Internal Server Error</option>
        <option value="429">429 Too Many Requests</option>
        <option value="504">504 Gateway Timeout</option>
      </select>
    </label>
    <button id="applyChaosBtn" class="secondary">Apply</button>
  </div>

  <div class="tabs">
    <button class="tab active" data-tab="inspector">Live Inspector (<span id="logCount">0</span>)</button>
    <button class="tab" data-tab="routes">Mock Routes (<span id="routeCount">0</span>)</button>
    <button class="tab" data-tab="tester">Quick Tester</button>
  </div>

  <div class="main">
    <!-- TAB 1: LIVE INSPECTOR -->
    <div id="tab-inspector" class="view active">
      <div class="split">
        <div class="pane-left">
          <div class="pane-toolbar">
            <span>Incoming Requests &amp; Webhooks</span>
            <button id="clearLogsBtn" class="secondary" style="padding: 2px 7px;">Clear</button>
          </div>
          <div class="filter-bar">
            <input id="logSearchInput" placeholder="Filter by path or status..." />
            <select id="logMethodFilter">
              <option value="ALL">ALL</option>
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
              <option value="PATCH">PATCH</option>
              <option value="DELETE">DELETE</option>
            </select>
          </div>
          <div id="logList">
            <div class="empty">Start the server and send a request to inspect live traffic.</div>
          </div>
        </div>
        <div class="pane-right" id="logDetail">
          <div class="empty">Select a captured request on the left to inspect headers, body, and export code stubs.</div>
        </div>
      </div>
    </div>

    <!-- TAB 2: MOCK ROUTES -->
    <div id="tab-routes" class="view">
      <div class="routes-wrap">
        <div class="card">
          <div class="row">
            <strong id="routeFormTitle">Add New Mock Route</strong>
            <div class="controls">
              <button id="importOpenApiBtn" class="secondary">Import OpenAPI JSON</button>
              <button id="openRoutesFileBtn" class="secondary">Open routes.json</button>
            </div>
          </div>
          <div class="grid-5">
            <select id="newMethod">
              <option>GET</option>
              <option>POST</option>
              <option>PUT</option>
              <option>PATCH</option>
              <option>DELETE</option>
            </select>
            <input id="newPath" placeholder="/api/orders/:id" />
            <input id="newStatus" type="number" value="200" title="HTTP Status" placeholder="Status" />
            <input id="newDelay" type="number" value="0" title="Delay ms" placeholder="Delay ms" />
            <input id="newErrorRate" type="number" value="0" min="0" max="100" title="Error rate %" placeholder="Err %" />
          </div>
          <textarea id="newBody" rows="4" class="mono" placeholder='{"id": "{{params.id}}", "createdAt": "{{$isoDate}}"}'>{
  "ok": true,
  "id": "{{$uuid}}",
  "timestamp": "{{$isoDate}}"
}</textarea>
          <div class="row">
            <span style="color: var(--muted); font-size: 11px;">Tokens: <code>{{$uuid}}</code>, <code>{{$isoDate}}</code>, <code>{{params.id}}</code>, <code>{{body.field}}</code></span>
            <div class="controls">
              <button id="cancelEditBtn" class="secondary" style="display:none;">Cancel</button>
              <button id="addRouteBtn">Add Route</button>
            </div>
          </div>
        </div>

        <div id="routesList" style="display: flex; flex-direction: column; gap: 8px;"></div>
      </div>
    </div>

    <!-- TAB 3: QUICK TESTER -->
    <div id="tab-tester" class="view">
      <div class="routes-wrap">
        <div class="card">
          <strong>Send Test Request to Local Server</strong>
          <div class="grid-2">
            <select id="testMethod">
              <option>GET</option>
              <option>POST</option>
              <option>PUT</option>
              <option>DELETE</option>
            </select>
            <input id="testPath" value="/api/health" placeholder="/api/users" />
          </div>
          <textarea id="testBody" rows="4" class="mono" placeholder='{"email": "dev@example.com"}'></textarea>
          <div class="row">
            <span style="color: var(--muted); font-size: 11px;">Hits your running MockPulse server and logs to Live Inspector.</span>
            <button id="sendTestBtn">Send Request</button>
          </div>
        </div>
        <div class="card">
          <strong>Response</strong>
          <pre id="testResponse">No request sent yet.</pre>
        </div>
      </div>
    </div>
  </div>

  <div id="toast" class="toast"></div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();

    let state = {
      running: false,
      port: 4010,
      baseUrl: null,
      tier: 'free',
      chaos: { enabled: false, extraDelayMs: 400, errorRate: 0.25, errorStatus: 503 },
      routes: [],
      logs: []
    };
    let selectedLogId = null;
    let editingRouteId = null;

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function showToast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.style.display = 'block';
      setTimeout(() => { el.style.display = 'none'; }, 2400);
    }

    function readChaosInputs(enabled) {
      const delay = Math.max(0, Number(document.getElementById('chaosDelayInput').value) || 0);
      const pct = Math.min(100, Math.max(0, Number(document.getElementById('chaosRateInput').value) || 0));
      const status = Number(document.getElementById('chaosStatusSelect').value) || 503;
      return {
        enabled,
        extraDelayMs: delay,
        errorRate: pct / 100,
        errorStatus: status
      };
    }

    function resetRouteForm() {
      editingRouteId = null;
      document.getElementById('routeFormTitle').textContent = 'Add New Mock Route';
      document.getElementById('addRouteBtn').textContent = 'Add Route';
      document.getElementById('cancelEditBtn').style.display = 'none';
      document.getElementById('newMethod').value = 'GET';
      document.getElementById('newPath').value = '';
      document.getElementById('newStatus').value = '200';
      document.getElementById('newDelay').value = '0';
      document.getElementById('newErrorRate').value = '0';
      document.getElementById('newBody').value = JSON.stringify(
        { ok: true, id: '{{$uuid}}', timestamp: '{{$isoDate}}' },
        null,
        2
      );
    }

    // Tab switching
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      });
    });

    // Topbar controls
    document.getElementById('toggleServerBtn').addEventListener('click', () => {
      const port = Number(document.getElementById('portInput').value) || 4010;
      vscode.postMessage({ type: state.running ? 'stopServer' : 'startServer', port });
    });

    document.getElementById('copyUrlBtn').addEventListener('click', () => {
      const url = state.baseUrl || ('http://127.0.0.1:' + (document.getElementById('portInput').value || 4010));
      vscode.postMessage({ type: 'copyText', text: url, label: 'Base URL' });
    });

    document.getElementById('chaosToggleBtn').addEventListener('click', () => {
      vscode.postMessage({ type: 'setChaos', chaos: readChaosInputs(!state.chaos.enabled) });
    });

    document.getElementById('applyChaosBtn').addEventListener('click', () => {
      vscode.postMessage({ type: 'setChaos', chaos: readChaosInputs(true) });
      showToast('Chaos settings updated');
    });

    document.getElementById('activateProBtn').addEventListener('click', () => {
      vscode.postMessage({ type: 'activateLicense' });
    });

    document.getElementById('clearLogsBtn').addEventListener('click', () => {
      selectedLogId = null;
      vscode.postMessage({ type: 'clearLogs' });
    });

    document.getElementById('logSearchInput').addEventListener('input', renderLogs);
    document.getElementById('logMethodFilter').addEventListener('change', renderLogs);

    document.getElementById('importOpenApiBtn').addEventListener('click', () => {
      vscode.postMessage({ type: 'importOpenApi' });
    });

    document.getElementById('openRoutesFileBtn').addEventListener('click', () => {
      vscode.postMessage({ type: 'openRoutesFile' });
    });

    document.getElementById('cancelEditBtn').addEventListener('click', resetRouteForm);

    document.getElementById('addRouteBtn').addEventListener('click', () => {
      let bodyVal = document.getElementById('newBody').value;
      try {
        bodyVal = JSON.parse(bodyVal);
      } catch {
        // Keep raw string if not JSON
      }
      const payload = {
        method: document.getElementById('newMethod').value,
        path: document.getElementById('newPath').value || '/api/custom',
        status: Number(document.getElementById('newStatus').value) || 200,
        delayMs: Number(document.getElementById('newDelay').value) || 0,
        errorRate: Math.min(1, Math.max(0, (Number(document.getElementById('newErrorRate').value) || 0) / 100)),
        headers: { 'Content-Type': 'application/json' },
        body: bodyVal
      };

      if (editingRouteId) {
        vscode.postMessage({ type: 'updateRoute', route: { ...payload, id: editingRouteId } });
        resetRouteForm();
      } else {
        vscode.postMessage({ type: 'addRoute', route: payload });
      }
    });

    document.getElementById('sendTestBtn').addEventListener('click', () => {
      vscode.postMessage({
        type: 'sendTestRequest',
        method: document.getElementById('testMethod').value,
        path: document.getElementById('testPath').value || '/api/health',
        body: document.getElementById('testBody').value
      });
    });

    function renderTopbar() {
      const dot = document.getElementById('statusDot');
      const urlText = document.getElementById('baseUrlText');
      const btn = document.getElementById('toggleServerBtn');
      const tierBadge = document.getElementById('tierBadge');
      const chaosBtn = document.getElementById('chaosToggleBtn');
      const chaosBar = document.getElementById('chaosBar');

      dot.className = state.running ? 'dot live' : 'dot';
      urlText.textContent = state.running ? state.baseUrl : 'Stopped';
      btn.textContent = state.running ? 'Stop Server' : 'Start Server';
      btn.className = state.running ? 'danger' : '';

      tierBadge.textContent = state.tier === 'pro' ? 'PRO' : 'FREE';
      tierBadge.className = state.tier === 'pro' ? 'badge pro' : 'badge';

      chaosBtn.textContent = state.chaos.enabled ? 'Chaos: ON' : 'Chaos: OFF';
      chaosBtn.className = state.chaos.enabled ? 'danger' : 'secondary';
      chaosBar.className = state.chaos.enabled ? 'chaos-bar visible' : 'chaos-bar';

      document.getElementById('chaosDelayInput').value = String(state.chaos.extraDelayMs ?? 400);
      document.getElementById('chaosRateInput').value = String(Math.round((state.chaos.errorRate ?? 0.25) * 100));
      document.getElementById('chaosStatusSelect').value = String(state.chaos.errorStatus || 503);

      if (state.port) {
        document.getElementById('portInput').value = String(state.port);
      }
    }

    function renderLogs() {
      document.getElementById('logCount').textContent = String(state.logs.length);
      const list = document.getElementById('logList');

      const search = (document.getElementById('logSearchInput').value || '').trim().toLowerCase();
      const methodFilter = document.getElementById('logMethodFilter').value;

      const filtered = state.logs.filter((log) => {
        if (methodFilter !== 'ALL' && log.method !== methodFilter) return false;
        if (search) {
          const hay = (log.path + ' ' + log.status + ' ' + log.method).toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      if (!filtered.length) {
        list.innerHTML = state.logs.length
          ? '<div class="empty">No requests match your filter.</div>'
          : '<div class="empty">No requests captured yet.</div>';
        renderLogDetail(null);
        return;
      }

      list.innerHTML = filtered.map((log) => {
        const cls = log.id === selectedLogId ? 'log-item selected' : 'log-item';
        const statusCls = log.status >= 400 ? 'status-err' : 'status-ok';
        const chaosTag = log.chaosTriggered ? ' [CHAOS]' : '';
        return '<div class="' + cls + '" data-id="' + esc(log.id) + '">' +
          '<div class="row">' +
            '<span><span class="method m-' + esc(log.method) + '">' + esc(log.method) + '</span> <span class="mono">' + esc(log.path) + '</span></span>' +
            '<span class="' + statusCls + '">' + esc(log.status) + '</span>' +
          '</div>' +
          '<div class="row" style="font-size:11px; color:var(--muted);">' +
            '<span>' + esc(log.durationMs) + ' ms' + esc(chaosTag) + '</span>' +
            '<span>' + esc(new Date(log.timestamp).toLocaleTimeString()) + '</span>' +
          '</div>' +
        '</div>';
      }).join('');

      list.querySelectorAll('.log-item').forEach((el) => {
        el.addEventListener('click', () => {
          selectedLogId = el.dataset.id;
          renderLogs();
        });
      });

      const active = filtered.find((l) => l.id === selectedLogId) || filtered[0];
      selectedLogId = active ? active.id : null;
      renderLogDetail(active);
    }

    function renderLogDetail(log) {
      const container = document.getElementById('logDetail');
      if (!log) {
        container.innerHTML = '<div class="empty">Select a captured request to inspect details.</div>';
        return;
      }

      const bodyDisplay = log.parsedBody
        ? JSON.stringify(log.parsedBody, null, 2)
        : (log.body || '(empty body)');

      container.innerHTML =
        '<div class="row">' +
          '<div><span class="method m-' + esc(log.method) + '">' + esc(log.method) + '</span> <strong class="mono">' + esc(log.url) + '</strong></div>' +
          '<div class="controls">' +
            '<button id="saveMockBtn">Save as Mock Route</button>' +
            '<button id="expCurlBtn" class="secondary">cURL</button>' +
            '<button id="expGoBtn" class="secondary">Go Stub</button>' +
            '<button id="expNodeBtn" class="secondary">Node Stub</button>' +
          '</div>' +
        '</div>' +
        '<div class="card"><strong>Headers</strong><pre>' + esc(JSON.stringify(log.headers, null, 2)) + '</pre></div>' +
        '<div class="card"><strong>Body</strong><pre>' + esc(bodyDisplay) + '</pre></div>' +
        '<div id="stubPreviewWrap" class="card" style="display:none;"><div class="row"><strong id="stubTitle">Exported Stub</strong><button id="copyStubBtn" class="secondary">Copy</button></div><pre id="stubPreview"></pre></div>';

      document.getElementById('saveMockBtn').addEventListener('click', () => {
        vscode.postMessage({ type: 'saveLogAsRoute', logId: log.id });
      });
      document.getElementById('expCurlBtn').addEventListener('click', () => {
        vscode.postMessage({ type: 'exportStub', logId: log.id, lang: 'curl' });
      });
      document.getElementById('expGoBtn').addEventListener('click', () => {
        vscode.postMessage({ type: 'exportStub', logId: log.id, lang: 'go-handler' });
      });
      document.getElementById('expNodeBtn').addEventListener('click', () => {
        vscode.postMessage({ type: 'exportStub', logId: log.id, lang: 'node-handler' });
      });
    }

    function renderRoutes() {
      document.getElementById('routeCount').textContent = String(state.routes.length);
      const wrap = document.getElementById('routesList');
      if (!state.routes.length) {
        wrap.innerHTML = '<div class="empty">No mock routes configured yet.</div>';
        return;
      }

      wrap.innerHTML = state.routes.map((r) => {
        const bodyStr = typeof r.body === 'string' ? r.body : JSON.stringify(r.body, null, 2);
        const errPct = Math.round((Number(r.errorRate) || 0) * 100);
        return '<div class="card">' +
          '<div class="row">' +
            '<div><span class="method m-' + esc(r.method) + '">' + esc(r.method) + '</span> <strong class="mono">' + esc(r.path) + '</strong> <span class="badge">' + esc(r.status) + '</span> <span class="badge">' + esc(r.delayMs || 0) + 'ms</span>' + (errPct > 0 ? ' <span class="badge pro">' + esc(errPct) + '% err</span>' : '') + '</div>' +
            '<div class="controls">' +
              '<button class="secondary editRouteBtn" data-id="' + esc(r.id) + '">Edit</button>' +
              '<button class="secondary toggleRouteBtn" data-id="' + esc(r.id) + '">' + (r.enabled === false ? 'Enable' : 'Disable') + '</button>' +
              '<button class="danger deleteRouteBtn" data-id="' + esc(r.id) + '">Delete</button>' +
            '</div>' +
          '</div>' +
          '<pre>' + esc(bodyStr) + '</pre>' +
        '</div>';
      }).join('');

      wrap.querySelectorAll('.editRouteBtn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = state.routes.find((item) => item.id === btn.dataset.id);
          if (!r) return;
          editingRouteId = r.id;
          document.getElementById('routeFormTitle').textContent = 'Editing Route: ' + r.path;
          document.getElementById('addRouteBtn').textContent = 'Save Changes';
          document.getElementById('cancelEditBtn').style.display = 'inline-block';
          document.getElementById('newMethod').value = r.method || 'GET';
          document.getElementById('newPath').value = r.path || '/';
          document.getElementById('newStatus').value = String(r.status || 200);
          document.getElementById('newDelay').value = String(r.delayMs || 0);
          document.getElementById('newErrorRate').value = String(Math.round((Number(r.errorRate) || 0) * 100));
          document.getElementById('newBody').value = typeof r.body === 'string' ? r.body : JSON.stringify(r.body, null, 2);
          document.querySelector('.routes-wrap').scrollTop = 0;
        });
      });

      wrap.querySelectorAll('.toggleRouteBtn').forEach((btn) => {
        btn.addEventListener('click', () => {
          vscode.postMessage({ type: 'toggleRoute', routeId: btn.dataset.id });
        });
      });

      wrap.querySelectorAll('.deleteRouteBtn').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (editingRouteId === btn.dataset.id) resetRouteForm();
          vscode.postMessage({ type: 'deleteRoute', routeId: btn.dataset.id });
        });
      });
    }

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'state') {
        state = msg.state;
        renderTopbar();
        renderLogs();
        renderRoutes();
      } else if (msg.type === 'toast') {
        showToast(msg.message);
      } else if (msg.type === 'stubResult') {
        const wrap = document.getElementById('stubPreviewWrap');
        const title = document.getElementById('stubTitle');
        const pre = document.getElementById('stubPreview');
        if (wrap && pre && title) {
          wrap.style.display = 'flex';
          title.textContent = 'Exported ' + msg.lang;
          pre.textContent = msg.code;
          document.getElementById('copyStubBtn').onclick = () => {
            vscode.postMessage({ type: 'copyText', text: msg.code, label: msg.lang });
          };
        }
      } else if (msg.type === 'testResult') {
        document.getElementById('testResponse').textContent = msg.output;
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}

module.exports = { getWebviewHtml };
