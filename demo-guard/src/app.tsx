// Demo app for FlagPilot Guard — showcases every finding type:
// 1. INVALID_JSON: `show_demo_button` exists in Flagsmith with non-JSON value ("control")
// 2. MISSING_FLAG: `checkout_v2_config` does not exist in Flagsmith
// 3. MISSING_KEY + MISSING_KEY_OPTIONAL: `pricing_tiers` reads `discountPercent` & optional `promoLabel`
// 4. UNKNOWN: `dynamicFlagKey` cannot be statically resolved
// 5. OK: `ui_banner` valid JSON shape when seeded
// 6. HIGH EXPOSURE (masked): hardcoded fake `ser.` key (commented `ser.` keys are ignored)

import flagsmith from 'flagsmith';

// Commented keys are ignored by the AST scanner:
// const ignored = "ser.COMMENTED_OUT_KEY_IGNORED_123456";

// FAKE token for Client Exposure Guard demonstration (not a real secret)
export const DEMO_CLIENT_INIT = {
  environmentID: 'ser.FAKE_DEMO_KEY_NOT_REAL_1234567890',
};

export function getDemoButtonLabel() {
  // Triggers INVALID_JSON against Flagsmith's default `show_demo_button` ("control")
  const btn = JSON.parse(flagsmith.getValue('show_demo_button'));
  return btn.label;
}

export function getCheckoutConfig() {
  // Triggers MISSING_FLAG
  const raw = flagsmith.getValue('checkout_v2_config');
  const config = JSON.parse(raw);
  return config.enableOneClick;
}

export function getPricingSummary() {
  // Triggers MISSING_KEY (`discountPercent`) + MISSING_KEY_OPTIONAL warning (`promoLabel`) when seeded
  const { discountPercent, promoLabel = 'Standard' } = JSON.parse(
    flagsmith.getValue('pricing_tiers')
  );
  return { discountPercent, promoLabel };
}

export function getDynamicFeatureConfig(dynamicFlagKey: string) {
  // Triggers UNKNOWN (dynamic flag name cannot be resolved statically)
  return JSON.parse(flagsmith.getValue(dynamicFlagKey)).enabled;
}

export function getBannerTitle() {
  // Triggers OK when `ui_banner` is seeded with {"title": "Welcome to Demo"}
  const banner = JSON.parse(flagsmith.getValue('ui_banner'));
  return banner.title;
}
