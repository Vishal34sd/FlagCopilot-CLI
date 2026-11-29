# Self-Hosted Flagsmith Demo Seed Instructions

This demo tests **JSON Shape Guard**, **Client Exposure Guard**, and **CI Gate** against a self-hosted Flagsmith instance.

## 1. Start Self-Hosted Flagsmith

```bash
docker run -d --name flagsmith-demo -p 8000:8000 flagsmith/flagsmith:latest
```

Open `http://localhost:8000`, create a local admin account, create a project (e.g., `GuardDemo`), and generate an Organisation/Personal API token.

Set your environment variables:

```powershell
$env:FLAGSMITH_API_URL = "http://localhost:8000/api/v1"
$env:FLAGSMITH_API_TOKEN = "<your-local-token>"
```

## 2. Seed These Flags in `Development`

Create the following flags in the `Development` environment:

1. **`pricing_tiers`** (Renamed JSON key)
   - Enabled: `true`
   - Value:
     ```json
     { "discount_rate": 15 }
     ```
   - Notice `demo-guard/src/app.tsx` reads `discountPercent` — FlagPilot Guard will report a missing key error.

2. **`ui_banner`** (Valid JSON shape)
   - Enabled: `true`
   - Value:
     ```json
     { "title": "Welcome to Demo" }
     ```

3. **`demo_webhook_cfg`** (FAKE token for Client Exposure Guard)
   - Enabled: `true`
   - Value:
     ```json
     { "webhook_token": "ghp_FAKE1234567890abcdef1234567890abcdef" }
     ```
   - This is a **FAKE** token used solely to demonstrate detection and masking.

4. Do **NOT** create `checkout_v2_config` — `demo-guard/src/app.tsx` parses it so FlagPilot Guard will report it as a missing flag.

## 3. Run FlagPilot Guard

```bash
flagpilot guard --env Development --project <id> --dir demo-guard
flagpilot ci --guard --env Development --project <id> --dir demo-guard --json
```
