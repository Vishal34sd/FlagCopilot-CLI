import flagsmith from 'flagsmith';

export function isMaintenanceActive() {
  return flagsmith.hasFeature('maintenance_mode');
}

export function getCheckoutFlow() {
  if (flagsmith.hasFeature('new_checkout_flow')) {
    return 'new-checkout-v2';
  }
  if (flagsmith.hasFeature('legacy_checkout')) {
    return 'legacy-checkout';
  }
  return 'standard-checkout';
}

// Missing remote flag (referenced in checkout.js and payments.js)
export function hasLoyaltyRewards() {
  return flagsmith.hasFeature('missing_loyalty_rewards');
}

// Invalid JSON in Development (`{invalid-json-payload`), valid JSON object in Production
export function getCheckoutRules() {
  const rules = JSON.parse(flagsmith.getValue('checkout_rules_json'));
  return {
    maxRetries: rules.maxRetries,
    currency: rules.currency,
    allowGuestCheckout: rules.allowGuestCheckout,
  };
}
