# 🚀 FlagPilot CLI

> Analyze feature flags across your codebase and Flagsmith — find stale flags, detect drift, score risk, and plan safe cleanup.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-green.svg)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-blue.svg)](https://www.typescriptlang.org)

FlagPilot CLI connects to your self-hosted **Flagsmith** instance and scans your codebase to identify feature flag technical debt — without modifying anything in Flagsmith. It's read-only by design.

---

## ✨ Features

- **🎨 Futuristic Cyber-Terminal UI** — Custom ASCII branding, neon purple/electric blue/cyan palette, rounded box cards, step sequencers, and formatted tables.
- **🖥️ Interactive Terminal Dashboard** — Keyboard-driven menu with arrow keys and Enter.
- **🔑 Interactive Login Wizard** — `flagpilot login` with secure password masking, server selection (Cloud vs Self-Hosted), and automatic project/environment discovery.
- **🔗 Flagsmith Integration** — Connect to Flagsmith Cloud or Self-Hosted instances.
- **🔍 AST-Based Code Scanner** — Uses the TypeScript Compiler API to find feature flag references in `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs` files.
- **📊 Comparison Engine** — Cross-reference Flagsmith flags against code to find potentially unreferenced flags and missing remote flags.
- **🔀 Environment Drift Detection** — Compare two environments (e.g., development vs. production) to detect missing flags, enabled/disabled mismatches, and value differences.
- **⚠️ Risk Scoring & Technical Debt** — Explainable 0–100 risk scores with visual debt alerts and recommended actions.
- **🧹 Safe Cleanup Recommendations** — Actionable recommendations for manual review. Never auto-deletes.
- **📋 Reports** — Colored terminal reports and JSON exports. Never includes credentials.
- **🤖 CI Mode** — Non-interactive mode with configurable thresholds and meaningful exit codes.

---

## 📦 Installation

```bash
# Clone and install
git clone <your-repo-url> flagpilot-cli
cd flagpilot-cli
npm install
npm run build

# Or install globally
npm install -g flagpilot-cli

# Or use directly
npx flagpilot-cli
```

### Requirements

- Node.js ≥ 18
- A self-hosted Flagsmith instance with API access

---

## 🚀 Quick Start

### 1. Initialize

```bash
flagpilot init
```

This creates `.flagpilot/config.json` with default settings.

### 2. Configure Credentials

Set your Flagsmith API token as an environment variable (never stored on disk):

```bash
# Linux/macOS
export FLAGSMITH_API_TOKEN=your-token-here

# Windows (PowerShell)
$env:FLAGSMITH_API_TOKEN = "your-token-here"

# Windows (CMD)
set FLAGSMITH_API_TOKEN=your-token-here
```

### 3. Verify Connection

```bash
flagpilot connect
```

### 4. Scan Your Codebase

```bash
flagpilot scan
flagpilot scan --dir ./src
```

---

## 📖 Commands

### `flagpilot` / `flagpilot dashboard`

Launch the interactive keyboard-driven cyber terminal dashboard:

```bash
flagpilot
flagpilot dashboard
```

Navigate actions with **Arrow Keys** and press **Enter** to run scans, view flags, inspect technical debt, and export reports.

### `flagpilot login`

Interactive connection and authentication wizard:

```bash
flagpilot login
```

- Verifies existing authentication session.
- Select between **Flagsmith Cloud** (`api.flagsmith.com`) or **Self-Hosted** (custom URL).
- Masked secure password input for API token.
- Automatic live connection verification.
- Interactive project & environment selector.

### `flagpilot init`

Initialize FlagPilot configuration.

```bash
flagpilot init                    # Interactive setup
flagpilot init --non-interactive  # Use defaults (CI)
flagpilot init --force            # Overwrite existing config
```

### `flagpilot connect`

Verify your connection to Flagsmith.

### `flagpilot projects`

List all Flagsmith projects.

```bash
flagpilot projects
flagpilot projects --json
```

### `flagpilot environments`

List environments for a project.

```bash
flagpilot environments --project 1
flagpilot environments --project 1 --json
```

### `flagpilot flags`

List feature flags from Flagsmith.

```bash
flagpilot flags --project 1
flagpilot flags --project 1 --json
```

### `flagpilot scan`

Scan your codebase for feature flag references using AST analysis.

```bash
flagpilot scan
flagpilot scan --dir ./src
flagpilot scan --json
```

### `flagpilot drift`

Detect environment drift between two Flagsmith environments.

```bash
flagpilot drift --from development --to production --project 1
flagpilot drift --from development --to production --json
```

### `flagpilot risk`

Calculate risk scores for your feature flags.

```bash
flagpilot risk --project 1
flagpilot risk --project 1 --dir ./src --json
```

### `flagpilot clean`

Generate safe cleanup recommendations.

```bash
flagpilot clean --project 1
flagpilot clean --project 1 --dry-run
flagpilot clean --project 1 --json
```

### `flagpilot report`

Generate a comprehensive report.

```bash
flagpilot report --project 1 --format terminal
flagpilot report --project 1 --format json
flagpilot report --project 1 --format json --output my-report.json
flagpilot report --project 1 --from development --to production  # Include drift
```

### `flagpilot guard`

Validate JSON flag shapes against AST-discovered `JSON.parse(...)` usages and check client-readable values and frontend code for possible secret exposures:

```bash
flagpilot guard --env Development --project 1
flagpilot guard --env Production --project 1 --dir ./src --json
```

### `flagpilot ci`

Run in CI mode with configurable failure thresholds and optional `--guard`:

```bash
flagpilot ci --project 1
flagpilot ci --project 1 --fail-on-risk 50
flagpilot ci --project 1 --fail-on-drift --from dev --to prod
flagpilot ci --project 1 --fail-on-missing
flagpilot ci --project 1 --guard --env Production --json
flagpilot ci --project 1 --report ci-report.json
```

When `--guard --env <name>` is enabled, CI fails on missing flags, confirmed JSON shape errors, high-confidence possible secret exposures, and scan/API errors. Warnings (optional key reads, medium-confidence key names) and `unknown` results do not fail by default.

---

## ⚙️ Configuration

Configuration lives in `.flagpilot/config.json`. Created by `flagpilot init`.

```json
{
  "flagsmith": {
    "apiUrl": "https://your-flagsmith-instance.com/api/v1",
    "apiToken": "",
    "projectId": 1,
    "environmentId": 1
  },
  "scan": {
    "rootDir": ".",
    "extensions": [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"],
    "ignoreDirs": ["node_modules", ".git", "dist", "build", "coverage"],
    "ignorePatterns": []
  },
  "risk": {
    "potentiallyUnreferenced": 30,
    "environmentDrift": 25,
    "missingRemote": 35,
    "missingDescription": 10
  },
  "ci": {
    "failOnRiskScore": 70,
    "failOnDrift": false,
    "failOnMissingRemote": false
  }
}
```

> **Security:** The API token is always read from the `FLAGSMITH_API_TOKEN` environment variable. It is never persisted to the config file.

---

## 🏗️ Architecture

```
src/
├── commands/       # CLI command handlers
│   ├── init.ts     # flagpilot init
│   ├── connect.ts  # flagpilot connect
│   ├── projects.ts # flagpilot projects
│   ├── environments.ts
│   ├── flags.ts
│   ├── scan.ts
│   ├── drift.ts
│   ├── risk.ts
│   ├── clean.ts
│   ├── report.ts
│   └── ci.ts
├── services/       # Flagsmith API client
│   └── flagsmith.ts
├── scanner/        # AST-based code scanner
│   └── index.ts
├── engines/        # Analysis engines
│   ├── comparison.ts
│   ├── drift.ts
│   ├── risk.ts
│   └── cleanup.ts
├── config/         # Zod-validated configuration
│   ├── schema.ts
│   └── index.ts
├── storage/        # Local JSON persistence
│   └── index.ts
├── types/          # TypeScript type definitions
│   └── index.ts
├── utils/          # Shared utilities
│   ├── constants.ts
│   └── logger.ts
└── index.ts        # CLI entry point
```

---

## 🧪 Testing

```bash
# Run all tests
npm test

# Watch mode
npm run test:watch

# With coverage
npm run test:coverage
```

### Test Coverage

- ✅ Config loading, saving, validation, env var merging
- ✅ AST scanner — static refs, dynamic refs, line numbers, file exclusions, syntax errors
- ✅ Comparison engine — referenced, unreferenced, missing remote, dynamic
- ✅ Drift detection — missing flags, enabled mismatches, value mismatches
- ✅ Risk calculation — scoring, severity, factor accumulation, capping
- ✅ Cleanup recommendations — sorting, action types
- ✅ Storage — cache, reports

### Sample Project

The `sample-project/` directory contains a mock e-commerce app (ShopX) with 15 known feature flag references for predictable testing:

```
sample-project/src/
├── features.ts           # 10 flag references
├── admin.ts              # 4 flag references
└── components/
    └── ProductCard.jsx   # 3 flag references
```

---

## 🔐 Security

- **Credentials are never hardcoded** — API tokens come from environment variables.
- **Credentials are never persisted** — The config file never contains the token.
- **Credentials are never logged** — Tokens are masked in all output.
- **Reports are credential-free** — JSON reports never include API tokens or URLs.
- **Read-only by design** — FlagPilot never modifies, deletes, or archives flags in Flagsmith.
- **Graceful error handling** — Network errors, auth failures, rate limits, and invalid files are handled without crashing.

---

## 🤖 CI/CD Integration

### GitHub Actions Example

```yaml
- name: FlagPilot Guard & CI Gate
  env:
    FLAGSMITH_API_TOKEN: ${{ secrets.FLAGSMITH_API_TOKEN }}
  run: |
    npx flagpilot-cli ci \
      --project 1 \
      --guard \
      --env Production \
      --fail-on-risk 50 \
      --fail-on-missing \
      --json
```

### How Flagsmith Is Used

- **Read-only access:** FlagPilot never creates, edits, archives, or deletes flags in Flagsmith.
- **Organisation / Personal Token (`Authorization: Token <token>`):** Used to list projects, environments, and feature metadata.
- **Environment Client-Side Key (`X-Environment-Key`):** Used against `/flags/` to fetch the exact flag values readable by client/frontend SDKs for JSON Shape Guard and Client Exposure Guard.

### Demo App

See [`demo-guard/`](demo-guard/SEED_INSTRUCTIONS.md) for a small sample app and self-hosted Flagsmith seed instructions demonstrating a missing flag, a renamed JSON key, and a fake token.

### Exit Codes

| Code | Meaning |
|------|---------|
| 0    | Success |
| 1    | General error |
| 2    | Configuration error |
| 3    | Authentication error |
| 4    | Scan error |
| 5    | CI threshold exceeded |
| 6    | Drift detected |

---

## 📊 Risk Scoring

Risk scores are **FlagPilot heuristics**, not official Flagsmith metrics. Each flag gets a score from 0–100 based on configurable rules:

| Rule | Default Points | Description |
|------|---------------|-------------|
| Potentially unreferenced | +30 | Flag exists in Flagsmith but not found in code |
| Missing remote | +35 | Flag in code but not in Flagsmith |
| Environment drift | +25 | Flag differs between environments |
| Missing description | +10 | Flag has no description in Flagsmith |

| Severity | Score Range |
|----------|------------|
| Low | 0–19 |
| Medium | 20–59 |
| High | 60–79 |
| Critical | 80–100 |

---

## ⚠️ Limitations

- **Static analysis only** — Dynamic flag names (variables, expressions) and dynamic key lookups are reported as `unknown` rather than guessed.
- **JSON Shape Guard scope** — Checks top-level keys read via direct property access, destructuring, and same-scope variables after `JSON.parse(...)` on `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs` files.
- **Exposure heuristics** — Client Exposure Guard flags *possible exposures* based on known token formats, private key headers, sensitive key names, and hardcoded `ser.` patterns; matches are always masked and require human verification.
- **Code patterns** — Scans for known Flagsmith method patterns. Custom wrappers may need configuration.
- **Read-only** — Intentionally cannot modify Flagsmith. All cleanup actions are recommendations.

---

## 🔧 Troubleshooting

### "No FlagPilot configuration found"
Run `flagpilot init` in your project root.

### "Authentication failed"
Check your `FLAGSMITH_API_TOKEN` environment variable and ensure it has the correct permissions.

### "Connection refused"
Verify your Flagsmith instance is running and the API URL in `.flagpilot/config.json` is correct.

### "No feature flag references found"
Ensure your scan directory contains files with recognized Flagsmith method patterns (`hasFeature`, `getValue`, etc.).

---

## 📄 License

MIT
