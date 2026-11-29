import flagsmith from 'flagsmith';

export function isDarkModeEnabled() {
  return flagsmith.hasFeature('dark_mode');
}

export function isStoreInMaintenance() {
  return flagsmith.hasFeature('maintenance_mode');
}

// Direct property access: `maxItems` exists, `layoutMode` is a missing required key
export function getUiLayout() {
  const maxItems = JSON.parse(flagsmith.getValue('ui_settings')).maxItems;
  const layoutMode = JSON.parse(flagsmith.getValue('ui_settings')).layoutMode;
  return { maxItems, layoutMode };
}

// Destructuring: `theme` exists, `compactView` has a default (optional warning)
export function getThemeSettings() {
  const { theme, compactView = false } = JSON.parse(
    flagsmith.getValue('ui_settings')
  );
  return { theme, compactView };
}

// Same-scope variable + optional chaining
export function getApiSettings() {
  const raw = flagsmith.getValue('ui_settings');
  const parsed = JSON.parse(raw);
  const apiConfig = parsed.apiConfig;
  const betaBanner = parsed?.betaBanner;
  return { apiConfig, betaBanner };
}

export function getUserPermissions() {
  const perms = JSON.parse(flagsmith.getValue('user_permissions'));
  return {
    allowAdminAccess: perms.allowAdminAccess,
    allowGuestCheckout: perms.allowGuestCheckout,
    requireEmailVerification: perms.requireEmailVerification,
  };
}
