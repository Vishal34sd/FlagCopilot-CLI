# 🚩 FlagPilot CLI

> **Your Intelligent Feature Flag Maintenance Assistant.**  
> Audit feature flags across your codebase and Flagsmith — catch stale flags, broken JSON flag shapes, environment drift, and client-side secret exposures before they hit production.

[![npm version](https://img.shields.io/npm/v/flagpilot-cli?color=00d8ff)](https://www.npmjs.com/package/flagpilot-cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-blue.svg)](https://nodejs.org)

## 📸 Screenshots

![FlagPilot CLI Screenshot 1](screenshots/Screenshot%202026-11-29%20192107.png)
![FlagPilot CLI Screenshot 2](screenshots/Screenshot%202026-11-29%20192243.png)
![FlagPilot CLI Screenshot 3](screenshots/Screenshot%202026-11-29%20192312.png)

---

## 🎯 The Problem It Solves

Feature flags make shipping safer, but over time they create hidden **technical debt and production risks**:

1. **Stale "Zombie" Flags:** Old flags stay in Flagsmith and your codebase long after rollout.
2. **Missing Remote Flags:** Code checks a flag that was deleted or never created in Flagsmith.
3. **Broken JSON Configs:** A JSON flag value is edited or renamed in Flagsmith, crashing `JSON.parse(flagsmith.getValue(...))` at runtime.
4. **Client-Side Secret Leaks:** Server tokens (`ser.*`) or sensitive credentials accidentally end up in frontend code or client-readable flag payloads.
5. **Environment Drift:** `Development` and `Production` silently fall out of sync.

**FlagPilot CLI** solves all five from your terminal — **100% read-only** against Flagsmith.

---

## ✨ Core Features

- **🔍 AST Code Scanner (`flagpilot scan`)**  
  Uses the **TypeScript Compiler API** to scan `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, and `.cjs` files. Extracts static and dynamic Flagsmith calls (`hasFeature`, `getValue`, `isFeatureEnabled`, `getFeatureValue`) with exact file paths and line numbers — ignoring comments with zero AI guesswork.
- **🛡️ JSON Shape Guard (`flagpilot guard --env <name>`)**  
  Finds top-level keys read after `JSON.parse(...)` on Flagsmith flag values (direct property access, destructuring, and same-scope variables) and validates them against the target environment's live JSON. Optional chaining (`?.`) and destructuring defaults are flagged as warnings; missing required keys or invalid JSON are flagged as errors.
- **🔐 Client Exposure Guard (included in `flagpilot guard`)**  
  Inspects flag values readable with the environment's **client-side key** (`X-Environment-Key`) and scans frontend source code for hardcoded `ser.*` keys, known token formats, private keys, and sensitive key names. Every match is **masked** and reported as a *possible exposure*.
- **🔀 Environment Drift Detection (`flagpilot drift`)**  
  Compares two Flagsmith environments (e.g. `Development` vs `Production`) to spot missing flags, enabled/disabled mismatches, and value differences.
- **⚠️ Risk Scoring & Safe Cleanup (`flagpilot risk`, `flagpilot clean`)**  
  Computes explainable **0–100** technical debt scores and generates manual cleanup recommendations without ever deleting or modifying flags.
- **🚦 CI/CD Gate (`flagpilot ci --guard --env <name>`)**  
  Non-interactive pipeline check that fails on missing flags, confirmed JSON shape errors, high-confidence exposures, or scan/API failures, with sanitized JSON output.
- **🖥️ Interactive Dashboard & GitHub Auth (`flagpilot`, `flagpilot login`)**  
  Run `flagpilot` with no arguments for an arrow-key interactive terminal dashboard, or `flagpilot login` for GitHub OAuth device-flow authentication.

---

## 🚀 Step-by-Step Setup Guide

### Step 1: Install FlagPilot CLI

```bash
npm install -g flagpilot-cli
```

*(Requires **Node.js ≥ 18**.)*

Verify installation:

```bash
flagpilot --version
```

*(You can use either `flagpilot` or `flagship` as the command.)*

---

### Step 2: Initialize Configuration

Go to your project folder and run:

```bash
flagpilot init
```

This creates `.flagpilot/config.json` with your Flagsmith API URL and scan settings.

---

### Step 3: Set Your Flagsmith Credentials

Set your Flagsmith API token as an environment variable (tokens are never saved to `.flagpilot/config.json`):

```powershell
# Windows (PowerShell)
$env:FLAGSMITH_API_URL = "https://api.flagsmith.com/api/v1"
$env:FLAGSMITH_API_TOKEN = "your-flagsmith-api-token"
```

```bash
# macOS / Linux
export FLAGSMITH_API_URL="https://api.flagsmith.com/api/v1"
export FLAGSMITH_API_TOKEN="your-flagsmith-api-token"
```

*(For self-hosted Flagsmith, replace the URL with `http://localhost:8000/api/v1` or your server's `/api/v1` URL.)*

---

### Step 4: Verify Your Connection

```bash
flagpilot connect
flagpilot projects
```

Note your **Project ID** (you can add `"projectId": <id>` to `.flagpilot/config.json` or pass `--project <id>`).

---

### Step 5: Optional — Sign In with GitHub

```bash
flagpilot login
flagpilot whoami
```

---

### Step 6: Run Your First Scan & Guard Check

```bash
# 1. Scan your codebase
flagpilot scan --dir ./src

# 2. Validate JSON shapes & check client-side secret exposures
flagpilot guard --env Development

# 3. Check technical debt & cleanup plan
flagpilot risk --project <id>
flagpilot clean --project <id>

# 4. Or launch the interactive dashboard
flagpilot
```

---

## 📖 Command Reference

| Command | Description |
|---|---|
| `flagpilot` | Open the interactive keyboard-driven terminal dashboard |
| `flagpilot login` | Authenticate with GitHub via OAuth device flow |
| `flagpilot logout` | Sign out and clear local GitHub credentials |
| `flagpilot whoami` | Show the currently signed-in GitHub user |
| `flagpilot init` | Create `.flagpilot/config.json` in the current project |
| `flagpilot connect` | Verify connection and token with Flagsmith |
| `flagpilot projects` | List accessible Flagsmith projects |
| `flagpilot environments --project <id>` | List environments for a project |
| `flagpilot flags --project <id>` | List feature flags from Flagsmith |
| `flagpilot scan [--dir <path>]` | AST scan of JS/TS/JSX/TSX files for flag references |
| `flagpilot guard --env <name>` | Run JSON Shape Guard & Client Exposure Guard |
| `flagpilot drift --from <env1> --to <env2>` | Compare flag states and values between environments |
| `flagpilot risk [--project <id>]` | Calculate 0–100 technical debt risk scores |
| `flagpilot clean [--project <id>]` | Generate safe, read-only cleanup recommendations |
| `flagpilot report --format json` | Export a sanitized audit report |
| `flagpilot ci --guard --env <name>` | Run CI gate with pass/fail exit codes |

---

## 🤖 CI/CD Integration (GitHub Actions)

```yaml
name: FlagPilot Guard

on: [push, pull_request]

jobs:
  flag-guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20

      - name: Run FlagPilot CI Gate
        env:
          FLAGSMITH_API_URL: ${{ secrets.FLAGSMITH_API_URL }}
          FLAGSMITH_API_TOKEN: ${{ secrets.FLAGSMITH_API_TOKEN }}
        run: |
          npx flagpilot-cli ci \
            --project 1 \
            --guard \
            --env Production \
            --fail-on-missing \
            --json
```

### CI Gate Behavior & Exit Codes
- **Fails (Exit Code `5`)** on: missing remote flags (when `--fail-on-missing` or `--guard`), confirmed JSON shape errors, high-confidence possible secret exposures, or risk score above threshold.
- **Does not fail by default** on: optional-access warnings (`?.` / destructuring defaults), medium-confidence key-name warnings, or `unknown` dynamic references.
- **API or scan failures** never count as a pass.

| Code | Meaning |
|---|---|
| `0` | Success |
| `1` | General / API error |
| `2` | Configuration error |
| `3` | Authentication error |
| `4` | Scan error |
| `5` | CI threshold / Guard failure |

---

## 🔗 How Flagsmith Is Used & Security

- **100% Read-Only:** FlagPilot never creates, edits, archives, or deletes flags in Flagsmith.
- **Organisation / Personal Token (`Authorization: Token <token>`):** Lists projects, environments, and feature metadata.
- **Environment Client-Side Key (`X-Environment-Key`):** Reads `/flags/` to verify exact values exposed to frontend/client SDKs.
- **No Credential Leaks:** Tokens are never saved in `.flagpilot/config.json` or JSON reports, and detected secrets are always masked (`ser.FAK…7890`).

---

## ⚠️ Limitations

- **Static analysis only:** Dynamic flag names (variables/expressions) and dynamic key lookups are reported as `unknown` rather than guessed.
- **JSON Shape Guard scope:** Checks top-level keys read via direct property access, destructuring, and same-scope variables after `JSON.parse(...)` in `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, and `.cjs` files.
- **Exposure heuristics:** Pattern-based checks identify *possible exposures* for human review, not guaranteed vulnerabilities.

---

## 📄 License

MIT
