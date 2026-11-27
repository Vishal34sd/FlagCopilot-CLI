// ShopX — Admin dashboard with more feature flag references

import flagsmith from 'flagsmith';

export function renderAdminPanel() {
  const hasAnalytics = flagsmith.hasFeature("admin_analytics");
  const hasBulkEdit = flagsmith.hasFeature("bulk_product_edit");

  return {
    showAnalytics: hasAnalytics,
    showBulkEdit: hasBulkEdit,
  };
}

export function getExperimentalFeatures() {
  // This flag exists in code but NOT in Flagsmith — will be detected as "missing_remote"
  if (flagsmith.hasFeature("experimental_dashboard")) {
    return { widgets: ['revenue', 'conversion', 'funnel'] };
  }
  return { widgets: ['revenue'] };
}

export function getUserRole() {
  return flagsmith.getValue("user_role_override");
}
