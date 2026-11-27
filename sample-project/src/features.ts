// ShopX — Sample e-commerce app with feature flags for FlagPilot testing
// This file simulates a real application using Flagsmith feature flags.

import flagsmith from 'flagsmith';

// ─── Checkout Flow ───────────────────────────────────────

export function renderCheckout() {
  if (flagsmith.hasFeature("new_checkout")) {
    return renderNewCheckout();
  }
  return renderLegacyCheckout();
}

export function getShippingOptions() {
  if (flagsmith.hasFeature("express_shipping")) {
    return ['standard', 'express', 'overnight'];
  }
  return ['standard'];
}

// ─── UI Features ─────────────────────────────────────────

export function getTheme() {
  const darkMode = flagsmith.getValue("dark_mode");
  return darkMode === 'enabled' ? 'dark' : 'light';
}

export function showBanner() {
  if (flagsmith.hasFeature("holiday_banner")) {
    return '<div class="banner">Holiday Sale!</div>';
  }
  return '';
}

// ─── Payment ─────────────────────────────────────────────

export function getPaymentMethods() {
  const methods = ['credit_card', 'debit_card'];

  if (flagsmith.isFeatureEnabled("crypto_payments")) {
    methods.push('bitcoin', 'ethereum');
  }

  if (flagsmith.hasFeature("buy_now_pay_later")) {
    methods.push('klarna', 'afterpay');
  }

  return methods;
}

// ─── Recommendations ─────────────────────────────────────

export function getRecommendations(userId: string) {
  const useAI = flagsmith.getValue("ai_recommendations");
  if (useAI === 'v2') {
    return fetchAIRecommendationsV2(userId);
  }
  if (useAI === 'v1') {
    return fetchAIRecommendationsV1(userId);
  }
  return fetchBasicRecommendations(userId);
}

// ─── Search ──────────────────────────────────────────────

export function searchProducts(query: string) {
  if (flagsmith.hasFeature("semantic_search")) {
    return semanticSearch(query);
  }
  return basicSearch(query);
}

// ─── Dynamic reference — intentionally unresolvable ──────

export function checkFeatureDynamic(featureName: string) {
  return flagsmith.hasFeature(featureName);
}

// ─── Stubs to prevent TS errors ──────────────────────────

function renderNewCheckout() { return '<div>New Checkout</div>'; }
function renderLegacyCheckout() { return '<div>Legacy Checkout</div>'; }
function fetchAIRecommendationsV2(_id: string) { return []; }
function fetchAIRecommendationsV1(_id: string) { return []; }
function fetchBasicRecommendations(_id: string) { return []; }
function semanticSearch(_q: string) { return []; }
function basicSearch(_q: string) { return []; }
