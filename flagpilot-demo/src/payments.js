import flagsmith from 'flagsmith';

export function isPaymentV2Enabled() {
  return flagsmith.hasFeature('payment_gateway_v2');
}

export function isFraudDetectionEnabled() {
  return flagsmith.hasFeature('fraud_detection_v2');
}

// Second file reference to missing remote flag `missing_loyalty_rewards`
export function applyLoyaltyPoints() {
  return flagsmith.isFeatureEnabled('missing_loyalty_rewards');
}

// JSON config differs between Development (stripe, 5 retries) and Production (razorpay, 2 retries)
export function getPaymentConfig() {
  const cfg = JSON.parse(flagsmith.getValue('payment_config'));
  return {
    provider: cfg.provider,
    currency: cfg.currency,
    retryAttempts: cfg.retryAttempts,
    timeout: cfg.timeout,
  };
}
