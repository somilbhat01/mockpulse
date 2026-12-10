'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const {
  MockPulseServer,
  getStarterConfig,
  recordToRoute,
  exportCodeStub
} = require('./mockEngine');
const { getWebviewHtml } = require('./webviewHtml');
const { FREE_ROUTE_LIMIT, verifyLicenseKey } = require('./license');
const { importOpenApiSpec } = require('./openapiImporter');

/**
 * Resolves the active workspace's routes file path.
 * Falls back to extension globalStorage if no workspace folder is open.
 * @param {vscode.ExtensionContext} context
 * @returns {string}
 */
function resolveRoutesFilePath(context) {
  const cfg = vscode.workspace.getConfiguration('mockpulse');
  const relPath = cfg.get('routesFile', '.mockpulse/routes.json');
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    return path.join(folders[0].uri.fsPath, relPath);
  }
  return path.join(context.globalStorageUri.fsPath, 'routes.json');
}

function loadRoutesFromDisk(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      return getStarterConfig().routes;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.routes) ? parsed.routes : [];
  } catch {
    return getStarterConfig().routes;
  }
}

function saveRoutesToDisk(filePath, routes) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    filePath,
    JSON.stringify({ version: 1, routes }, null, 2) + '\n',
    'utf8'
  );
}

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  let routesFilePath = resolveRoutesFilePath(context);
  const server = new MockPulseServer({
    routes: loadRoutesFromDisk(routesFilePath)
  });

  let panel = null;

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = 'mockpulse.openDashboard';
  context.subscriptions.push(statusBar);

  function getTier() {
    return context.globalState.get('mockpulse.tier', 'free');
  }

  function updateStatusBar() {
    if (server.isRunning()) {
      statusBar.text = `$(pulse) MockPulse: :${server.port} (${server.logs.length})`;
      statusBar.tooltip = `MockPulse running at ${server.getBaseUrl()} — click to open Inspector`;
    } else {
      statusBar.text = '$(radio-tower) MockPulse: Stopped';
      statusBar.tooltip = 'Click to open MockPulse Inspector';
    }
    statusBar.show();
  }

  function pushStateToWebview() {
    if (!panel) return;
    panel.webview.postMessage({
      type: 'state',
      state: {
        running: server.isRunning(),
        port: server.port || vscode.workspace.getConfiguration('mockpulse').get('port', 4010),
        baseUrl: server.getBaseUrl(),
        tier: getTier(),
        chaos: server.chaos,
        routes: server.routes,
        logs: server.logs
      }
    });
  }

  server.on('request', () => {
    updateStatusBar();
    pushStateToWebview();
  });
  server.on('statusChanged', () => {
    updateStatusBar();
    pushStateToWebview();
  });
  server.on('routesChanged', pushStateToWebview);
  server.on('chaosChanged', pushStateToWebview);
  server.on('logsCleared', pushStateToWebview);

  async function startMockServer(requestedPort) {
    routesFilePath = resolveRoutesFilePath(context);
    server.setRoutes(loadRoutesFromDisk(routesFilePath));
    const port = requestedPort || vscode.workspace.getConfiguration('mockpulse').get('port', 4010);
    try {
      const boundPort = await server.start(port);
      vscode.window.showInformationMessage(`MockPulse listening on http://127.0.0.1:${boundPort}`);
    } catch (err) {
      if (err && err.code === 'EADDRINUSE') {
        const choice = await vscode.window.showErrorMessage(
          `Port ${port} is already in use (maybe MockPulse CLI or another server is running).`,
          `Try Port ${port + 1}`,
          'Pick Any Free Port'
        );
        if (choice === `Try Port ${port + 1}`) {
          await startMockServer(port + 1);
        } else if (choice === 'Pick Any Free Port') {
          const boundPort = await server.start(0);
          vscode.window.showInformationMessage(`MockPulse listening on http://127.0.0.1:${boundPort}`);
        }
        return;
      }
      vscode.window.showErrorMessage(`MockPulse failed to start: ${err.message}`);
    }
  }

  async function runLicensePrompt() {
    const key = await vscode.window.showInputBox({
      prompt: 'Enter your MockPulse Pro license key (or MP-PRO-PREVIEW to test locally)',
      placeHolder: 'XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX',
      ignoreFocusOut: true
    });
    if (!key) return;

    const result = await verifyLicenseKey(key);
    if (result.valid) {
      await context.globalState.update('mockpulse.tier', 'pro');
      await context.globalState.update('mockpulse.licenseKey', key);
      vscode.window.showInformationMessage(result.message);
      pushStateToWebview();
    } else {
      vscode.window.showWarningMessage(result.message);
    }
  }

  function addRouteChecked(newRoute) {
    if (getTier() !== 'pro' && server.routes.length >= FREE_ROUTE_LIMIT) {
      vscode.window.showWarningMessage(
        `Free tier supports up to ${FREE_ROUTE_LIMIT} routes. Activate MockPulse Pro for unlimited routes.`
      );
      return false;
    }
    const routeObj = {
      id: newRoute.id || `route-${Date.now()}`,
      name: newRoute.name || `${newRoute.method} ${newRoute.path}`,
      enabled: true,
      method: String(newRoute.method || 'GET').toUpperCase(),
      path: newRoute.path || '/api/custom',
      status: Number(newRoute.status) || 200,
      delayMs: Number(newRoute.delayMs) || 0,
      errorRate: Number(newRoute.errorRate) || 0,
      headers: newRoute.headers || { 'Content-Type': 'application/json' },
      body: newRoute.body ?? { ok: true }
    };
    const next = [routeObj, ...server.routes];
    saveRoutesToDisk(routesFilePath, next);
    server.setRoutes(next);
    return true;
  }

  function updateRouteById(updated) {
    if (!updated || !updated.id) return false;
    const next = server.routes.map((r) => {
      if (r.id !== updated.id) return r;
      return {
        ...r,
        name: updated.name || `${updated.method || r.method} ${updated.path || r.path}`,
        method: String(updated.method || r.method).toUpperCase(),
        path: updated.path || r.path,
        status: Number(updated.status) || 200,
        delayMs: Math.max(0, Number(updated.delayMs) || 0),
        errorRate: Math.min(1, Math.max(0, Number(updated.errorRate) || 0)),
        body: updated.body !== undefined ? updated.body : r.body
      };
    });
    saveRoutesToDisk(routesFilePath, next);
    server.setRoutes(next);
    return true;
  }

  async function importOpenApiFromDialog() {
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: false,
      openLabel: 'Import OpenAPI / Swagger JSON',
      filters: { 'OpenAPI JSON': ['json'] }
    });
    if (!picked || picked.length === 0) return;

    try {
      const raw = fs.readFileSync(picked[0].fsPath, 'utf8');
      const spec = JSON.parse(raw);
      const imported = importOpenApiSpec(spec);
      if (imported.length === 0) {
        vscode.window.showWarningMessage('No HTTP endpoints found in that OpenAPI spec.');
        return;
      }

      const isPro = getTier() === 'pro';
      let toAdd = imported;
      if (!isPro && server.routes.length + imported.length > FREE_ROUTE_LIMIT) {
        const remaining = Math.max(0, FREE_ROUTE_LIMIT - server.routes.length);
        if (remaining === 0) {
          vscode.window.showWarningMessage(
            `Free tier limit (${FREE_ROUTE_LIMIT} routes) reached. Activate MockPulse Pro to import all ${imported.length} endpoints.`
          );
          return;
        }
        toAdd = imported.slice(0, remaining);
        vscode.window.showWarningMessage(
          `Imported ${toAdd.length} of ${imported.length} OpenAPI routes (Free tier limit: ${FREE_ROUTE_LIMIT}). Activate Pro for unlimited routes.`
        );
      } else {
        vscode.window.showInformationMessage(`Imported ${toAdd.length} routes from OpenAPI spec!`);
      }

      const next = [...toAdd, ...server.routes];
      saveRoutesToDisk(routesFilePath, next);
      server.setRoutes(next);
      panel?.webview.postMessage({ type: 'toast', message: `Imported ${toAdd.length} OpenAPI routes!` });
    } catch (err) {
      vscode.window.showErrorMessage(`OpenAPI import failed: ${err.message}`);
    }
  }

  function openDashboard() {
    if (panel) {
      panel.reveal(vscode.ViewColumn.One);
      pushStateToWebview();
      return;
    }

    const created = vscode.window.createWebviewPanel(
      'mockpulseDashboard',
      'MockPulse Inspector',
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    attachPanel(created);
  }

  function attachPanel(targetPanel) {
    panel = targetPanel;
    panel.webview.options = { enableScripts: true };
    panel.webview.html = getWebviewHtml(panel.webview.cspSource);

    panel.onDidDispose(() => {
      if (panel === targetPanel) {
        panel = null;
      }
    });

    panel.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'ready':
          pushStateToWebview();
          break;
        case 'startServer':
          await startMockServer(msg.port);
          break;
        case 'stopServer':
          await server.stop();
          break;
        case 'clearLogs':
          server.clearLogs();
          break;
        case 'setChaos':
          server.setChaosConfig(msg.chaos);
          break;
        case 'activateLicense':
          await runLicensePrompt();
          break;
        case 'copyText':
          await vscode.env.clipboard.writeText(String(msg.text || ''));
          panel?.webview.postMessage({ type: 'toast', message: `${msg.label || 'Text'} copied!` });
          break;
        case 'openRoutesFile': {
          if (!fs.existsSync(routesFilePath)) {
            saveRoutesToDisk(routesFilePath, server.routes);
          }
          const doc = await vscode.workspace.openTextDocument(routesFilePath);
          await vscode.window.showTextDocument(doc);
          break;
        }
        case 'addRoute':
          if (addRouteChecked(msg.route)) {
            panel?.webview.postMessage({ type: 'toast', message: 'Route added!' });
          }
          break;
        case 'updateRoute':
          if (updateRouteById(msg.route)) {
            panel?.webview.postMessage({ type: 'toast', message: 'Route updated!' });
          }
          break;
        case 'importOpenApi':
          await importOpenApiFromDialog();
          break;
        case 'toggleRoute': {
          const next = server.routes.map((r) =>
            r.id === msg.routeId ? { ...r, enabled: r.enabled === false } : r
          );
          saveRoutesToDisk(routesFilePath, next);
          server.setRoutes(next);
          break;
        }
        case 'deleteRoute': {
          const next = server.routes.filter((r) => r.id !== msg.routeId);
          saveRoutesToDisk(routesFilePath, next);
          server.setRoutes(next);
          break;
        }
        case 'saveLogAsRoute': {
          const target = server.logs.find((l) => l.id === msg.logId);
          if (target && addRouteChecked(recordToRoute(target))) {
            panel?.webview.postMessage({ type: 'toast', message: 'Saved request as mock route!' });
          }
          break;
        }
        case 'exportStub': {
          if (msg.lang !== 'curl' && getTier() !== 'pro') {
            panel?.webview.postMessage({
              type: 'toast',
              message: 'Go & Node handler export requires Pro (click Activate Pro -> MP-PRO-PREVIEW).'
            });
            return;
          }
          const target = server.logs.find((l) => l.id === msg.logId);
          if (target) {
            const code = exportCodeStub(target, msg.lang, server.getBaseUrl() || 'http://127.0.0.1:4010');
            panel?.webview.postMessage({ type: 'stubResult', lang: msg.lang, code });
          }
          break;
        }
        case 'sendTestRequest': {
          if (!server.isRunning()) {
            await startMockServer();
          }
          const baseUrl = server.getBaseUrl();
          if (!baseUrl) return;
          const cleanPath = String(msg.path || '/api/health').startsWith('/')
            ? msg.path
            : `/${msg.path}`;
          try {
            const method = String(msg.method || 'GET').toUpperCase();
            const init = {
              method,
              headers: { 'Content-Type': 'application/json' }
            };
            if (!['GET', 'HEAD'].includes(method) && msg.body) {
              init.body = msg.body;
            }
            const res = await fetch(`${baseUrl}${cleanPath}`, init);
            const text = await res.text();
            panel?.webview.postMessage({
              type: 'testResult',
              output: `HTTP ${res.status}\n\n${text}`
            });
          } catch (err) {
            panel?.webview.postMessage({
              type: 'testResult',
              output: `Request failed: ${err.message}`
            });
          }
          break;
        }
      }
    });
  }

  // Hot-reload when .mockpulse/routes.json changes on disk
  const watcher = vscode.workspace.createFileSystemWatcher('**/.mockpulse/routes.json');
  const reloadRoutes = () => {
    routesFilePath = resolveRoutesFilePath(context);
    server.setRoutes(loadRoutesFromDisk(routesFilePath));
  };
  watcher.onDidChange(reloadRoutes);
  watcher.onDidCreate(reloadRoutes);
  context.subscriptions.push(watcher);

  context.subscriptions.push(
    vscode.window.registerWebviewPanelSerializer('mockpulseDashboard', {
      async deserializeWebviewPanel(restoredPanel) {
        attachPanel(restoredPanel);
      }
    }),
    vscode.commands.registerCommand('mockpulse.openDashboard', openDashboard),
    vscode.commands.registerCommand('mockpulse.startServer', () => startMockServer()),
    vscode.commands.registerCommand('mockpulse.stopServer', () => server.stop()),
    vscode.commands.registerCommand('mockpulse.activateLicense', runLicensePrompt),
    vscode.commands.registerCommand('mockpulse.importOpenApi', importOpenApiFromDialog),
    vscode.commands.registerCommand('mockpulse.initRoutes', async () => {
      routesFilePath = resolveRoutesFilePath(context);
      const starter = getStarterConfig().routes;
      saveRoutesToDisk(routesFilePath, starter);
      server.setRoutes(starter);
      const doc = await vscode.workspace.openTextDocument(routesFilePath);
      await vscode.window.showTextDocument(doc);
    })
  );

  updateStatusBar();

  const autoStart = vscode.workspace.getConfiguration('mockpulse').get('autoStart', false);
  if (autoStart && fs.existsSync(routesFilePath)) {
    startMockServer();
  }

  context.subscriptions.push({
    dispose: () => {
      server.stop();
    }
  });
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
