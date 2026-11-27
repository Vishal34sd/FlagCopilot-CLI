// ShopX — React component using feature flags

import React from 'react';
import flagsmith from 'flagsmith';

export function ProductCard({ product }) {
  const showReviews = flagsmith.hasFeature("product_reviews");
  const showWishlist = flagsmith.hasFeature("wishlist_button");

  return (
    <div className="product-card">
      <h3>{product.name}</h3>
      <p>{product.price}</p>

      {showReviews && (
        <div className="reviews">
          <span>★★★★☆</span>
        </div>
      )}

      {showWishlist && (
        <button>Add to Wishlist</button>
      )}
    </div>
  );
}

export function PromoBanner() {
  if (flagsmith.hasFeature("promo_banner_v2")) {
    return <div className="promo-v2">Summer Sale!</div>;
  }
  return null;
}
