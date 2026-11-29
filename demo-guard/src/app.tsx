// Demo app for FlagPilot Guard:
// 1. Missing flag: "checkout_v2_config"
// 2. Renamed JSON key: "pricing_tiers" reads `discountPercent` (Flagsmith has `discount_rate`)
// 3. Optional key warning: `promoLabel` has a destructuring default
// 4. FAKE hardcoded server key: `ser.FAKE_DEMO_KEY_NOT_REAL_1234567890`

import flagsmith from 'flagsmith';

// FAKE token for Client Exposure Guard demonstration (not a real secret)
export const DEMO_CLIENT_INIT = {
  environmentID: 'ser.FAKE_DEMO_KEY_NOT_REAL_1234567890',
};

export function getCheckoutConfig() {
  // Missing flag in Flagsmith
  const raw = flagsmith.getValue('checkout_v2_config');
  const config = JSON.parse(raw);
  return config.enableOneClick;
}

export function getPricingSummary() {
  // Renamed JSON key: code expects `discountPercent`, seed uses `discount_rate`
  const { discountPercent, promoLabel = 'Standard' } = JSON.parse(
    flagsmith.getValue('pricing_tiers')
  );
  return { discountPercent, promoLabel };
}

export function getBannerTitle() {
  // Valid JSON shape
  const banner = JSON.parse(flagsmith.getValue('ui_banner'));
  return banner.title;
}
