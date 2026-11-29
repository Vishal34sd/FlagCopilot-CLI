import flagsmith from 'flagsmith';

export function searchCatalog(query) {
  const useBeta = flagsmith.hasFeature('beta_search');
  const rateLimit = JSON.parse(flagsmith.getValue('rate_limit_config'));
  return {
    query,
    engine: useBeta ? 'beta-semantic-search' : 'standard-search',
    requestsPerMinute: rateLimit.requestsPerMinute,
    burstLimit: rateLimit.burstLimit,
  };
}
