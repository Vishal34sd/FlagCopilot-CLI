# 🛒 ShopSphere (`flagpilot-demo/`)

**ShopSphere** is a realistic e-commerce sample repository built to demonstrate and test **FlagPilot CLI** for a hackathon presentation without modifying FlagPilot's core code or exposing real secrets.

> **Important:** Local JSON files in `fixtures/` and `schemas/` are reference blueprints only. FlagPilot CLI always queries your **live** Flagsmith instance and never treats local fixtures as remote API responses.

---

## 📁 Folder Structure

```text
flagpilot-demo/
├── src/
│   ├── checkout.js         # new_checkout_flow, legacy_checkout, maintenance_mode, checkout_rules_json, missing_loyalty_rewards
│   ├── payments.js         # payment_gateway_v2, payment_config, fraud_detection_v2, missing_loyalty_rewards
│   ├── recommendations.js  # recommendation_engine
│   ├── search.js           # beta_search, rate_limit_config
│   ├── settings.js         # dark_mode, maintenance_mode, ui_settings (direct/destructure/optional), user_permissions
│   ├── webhooks.js         # webhook_integration_cfg
│   ├── security.js         # Hardcoded FAKE ser.* key + commented ser.* exclusion
│   ├── dynamic-flags.js    # Dynamic flag & dynamic JSON parse (UNKNOWN)
│   └── types.d.ts          # Ambient Flagsmith types
├── fixtures/
│   ├── development.json    # 15 Development flags (14 core + unused_promo_banner)
│   ├── production.json     # 15 Production flags (14 core + unused_promo_banner)
│   └── expected-findings.json
├── schemas/
│   ├── ui-settings.schema.json
│   └── checkout.schema.json
├── scripts/
│   └── setup-demo.js
├── .env.example
└── package.json
```

---

## 🚩 Flagsmith Seed Configuration (14 Core Flags + Stale Flag)

Create **Development** and **Production** environments in Flagsmith, then seed these flags (do **not** create `missing_loyalty_rewards`):

### Boolean Feature Flags
| Flag | Development | Production | Notes |
|---|---|---|---|
| `new_checkout_flow` | ON | OFF | Enabled drift |
| `payment_gateway_v2` | ON | OFF | Enabled drift |
| `dark_mode` | ON | ON | Synced |
| `recommendation_engine` | ON | ON | Synced |
| `maintenance_mode` | OFF | OFF | Synced |
| `legacy_checkout` | OFF | ON | Enabled drift |
| `fraud_detection_v2` | ON | OFF | Enabled drift |
| `beta_search` | ON | OFF | Enabled drift |
| `unused_promo_banner` | ON | OFF | **Stale/zombie flag** (unused in code) |

### JSON Remote Configurations
| Flag | Development Value | Production Value |
|---|---|---|
| `ui_settings` | `{"maxItems":20,"theme":"dark","apiConfig":{"timeout":5000}}` | `{"maxItems":10,"theme":"light","apiConfig":{"timeout":3000}}` |
| `checkout_rules_json` | `{invalid-json-payload` *(invalid JSON)* | `{"maxRetries":3,"currency":"INR","allowGuestCheckout":false}` |
| `webhook_integration_cfg` | `{"webhookUrl":"https://example.invalid/hook","github_token":"ghp_FAKE1234567890abcdef1234567890abcdef","signing_secret":"fake_demo_secret_value_123"}` | `{"webhookUrl":"https://example.invalid/prod-hook","github_token":"","signing_secret":""}` |
| `payment_config` | `{"provider":"stripe","currency":"INR","retryAttempts":5,"timeout":10000}` | `{"provider":"razorpay","currency":"INR","retryAttempts":2,"timeout":5000}` |
| `rate_limit_config` | `{"requestsPerMinute":1000,"burstLimit":200}` | `{"requestsPerMinute":100,"burstLimit":20}` |
| `user_permissions` | `{"allowAdminAccess":true,"allowGuestCheckout":true,"requireEmailVerification":false}` | `{"allowAdminAccess":false,"allowGuestCheckout":true,"requireEmailVerification":true}` |

---

## 🔍 Expected Findings & Live vs Local Data

| Command | Local-Only vs Live Flagsmith | Expected Findings |
|---|---|---|
| `flagpilot scan --dir ./flagpilot-demo/src` | **Works locally + enhances with live Flagsmith** | Scans all JS/TS files, finds `missing_loyalty_rewards` across `checkout.js` & `payments.js`, detects dynamic `<dynamic:featureKey>` & `<dynamic:dynamicConfigName>` |
| `flagpilot guard --env Development --project <ID> --dir ./flagpilot-demo/src` | **Requires live Flagsmith** for JSON shapes & remote tokens; **local** for `ser.*` in `security.js` | `checkout_rules_json` → `INVALID_JSON` (error); `ui_settings.layoutMode` → `MISSING_KEY` (error); `compactView` & `betaBanner` → `MISSING_KEY_OPTIONAL` (warning); `<dynamic:dynamicConfigName>` → `UNKNOWN`; `security.js` `ser.FAK…0001` → `HIGH` exposure; `webhook_integration_cfg` `ghp_…` → `HIGH` & `signing_secret` → `MEDIUM` |
| `flagpilot drift --from Development --to Production --project <ID>` | **Requires live Flagsmith** | Reports enabled mismatches on 6 boolean flags and value mismatches on all 6 JSON configs |
| `flagpilot risk --project <ID> --dir ./flagpilot-demo/src` | **Requires live Flagsmith** | Higher risk scores on payment/checkout/permissions flags (`missing_loyalty_rewards` multi-file spread, `unused_promo_banner` stale flag) |
| `flagpilot clean --project <ID> --dir ./flagpilot-demo/src` | **Requires live Flagsmith** | Read-only recommendations (`REVIEW FOR REMOVAL` on `unused_promo_banner`, `ADD TO FLAGSMITH` on `missing_loyalty_rewards`) |
| `flagpilot ci --guard --env Development --project <ID> --dir ./flagpilot-demo/src` | **Requires live Flagsmith** | Exits with code **`5`** (`CI_FAILURE`) on confirmed shape errors & high-confidence exposures; warnings & `unknown`s do not fail |

---

## ▶️ Running the Demo Commands

```bash
# Validate local fixtures & print seed checklist
node flagpilot-demo/scripts/setup-demo.js

# Run FlagPilot commands
flagpilot scan --dir ./flagpilot-demo/src
flagpilot risk --project <PROJECT_ID> --dir ./flagpilot-demo/src
flagpilot clean --project <PROJECT_ID> --dir ./flagpilot-demo/src
flagpilot report --project <PROJECT_ID> --dir ./flagpilot-demo/src --format json
flagpilot drift --from Development --to Production --project <PROJECT_ID>
flagpilot guard --env Development --project <PROJECT_ID> --dir ./flagpilot-demo/src
flagpilot ci --guard --env Development --project <PROJECT_ID> --dir ./flagpilot-demo/src
flagpilot
```
