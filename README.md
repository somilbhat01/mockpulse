# MockPulse

[![CI](https://github.com/somilbhat01/mockpulse/actions/workflows/ci.yml/badge.svg)](https://github.com/somilbhat01/mockpulse/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

**Your API. Your Rules. Your Testing Environment.**

MockPulse is a lightweight, zero-dependency API mocking, webhook inspection, and chaos testing toolkit built directly into **VS Code**—paired with a standalone **Go CLI** that runs the exact same route config in your terminal or CI/CD pipeline.

---

## Why MockPulse?

- **Mock APIs instantly (`127.0.0.1:4010`):** Zero external runtime dependencies, automatic CORS headers, and 1-click busy-port fallback.
- **Inspect incoming requests & webhooks live:** Real-time stream of method, path, headers, JSON payload, and latency—with search and HTTP method filters.
- **Simulate real-world API failures (Chaos Mode):** Inject artificial latency (`ms`) and probabilistic errors (`503`, `500`, `429`, `504`) globally or per route.
- **Generate mock routes from OpenAPI JSON:** Import OpenAPI 3.x / Swagger 2.0 `.json` specs in one click with `$ref` resolution and realistic sample payloads.
- **Record-to-Mock & Code Stub Export:** Turn any captured request into a mock route or export **cURL**, **Go (`net/http`)**, and **Node.js** handler stubs.
- **Run the same mocks in Go CLI:** Share `.mockpulse/routes.json` between VS Code and CI/CD using the standard-library Go CLI (`cli/main.go`).

---

## Architecture

```text
mockpulse/
├── .mockpulse/routes.json   # Shared route definitions (VS Code + Go CLI)
├── cli/
│   ├── go.mod               # Go module (stdlib only)
│   ├── main.go              # Standalone Go mock & chaos HTTP server
│   └── main_test.go         # Go unit & concurrent httptest suite
├── src/
│   ├── extension.js         # VS Code lifecycle, WebviewPanelSerializer & watcher
│   ├── mockEngine.js        # Zero-dep Node.js HTTP router, templates & chaos engine
│   ├── openapiImporter.js   # OpenAPI 3.x / Swagger 2.0 JSON parser
│   ├── webviewHtml.js       # Inspector, Route Editor & Quick Tester UI
│   └── license.js           # Lemon Squeezy Pro license verifier
├── test/
│   └── mockEngine.test.js   # Node.js unit, concurrency & Webview syntax tests
└── scripts/
    └── generateIcon.js      # Pure-Node 128x128 PNG Marketplace icon generator
```

---

## Quick Start

### 1. Run All Automated Tests (Node.js + Go)
```bash
npm run check
npm test
npm run test:go
```

### 2. Run the VS Code Extension Locally
1. Open this folder in VS Code.
2. Press **`F5`** to launch the Extension Development Host.
3. Click **`MockPulse: Stopped`** in the bottom-left status bar (or run **`MockPulse: Open Inspector Dashboard`** via `Ctrl+Shift+P`).
4. Click **Start Server** and test endpoints in **Quick Tester** or your browser at `http://127.0.0.1:4010/api/health`.

### 3. Run the Standalone Go CLI
From the project root (Go 1.20+):
```bash
npm run cli
```

With global chaos flags:
```bash
go run -C cli . -port 4010 -routes ../.mockpulse/routes.json -chaos-delay 300 -chaos-error 0.2
```

---

## Packaging (.vsix)

```bash
npm run gen-icon
npx @vscode/vsce package
```

License: [MIT](LICENSE)
