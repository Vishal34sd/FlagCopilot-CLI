import flagsmith from 'flagsmith';

export function getProductRecommendations() {
  if (flagsmith.hasFeature('recommendation_engine')) {
    return ['recommended-item-1', 'recommended-item-2'];
  }
  return [];
}
