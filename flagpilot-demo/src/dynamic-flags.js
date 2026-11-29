import flagsmith from 'flagsmith';

// Dynamic flag name — cannot be statically resolved (reported as `unknown`)
export function checkDynamicFeature(featureKey) {
  return flagsmith.hasFeature(featureKey);
}

// Dynamic JSON flag parsing — reported as `unknown` by JSON Shape Guard
export function readDynamicConfig(dynamicConfigName) {
  const cfg = JSON.parse(flagsmith.getValue(dynamicConfigName));
  return cfg.enabled;
}
