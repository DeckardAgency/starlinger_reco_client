import { ShopProduct } from './shop-product.model';

export interface WishlistItem {
  id: number;
  productId: number;  // ID from the API, used when adding to cart/creating orders
  productCode: string;
  productName: string;
  imageUrl: string;
  price: number;
  quantity: number;
  isFavorite: boolean;
  // Ordering data of the product, kept so a move to the cart prices and limits the line correctly.
  weight?: string;
  qtyStep?: number | null;
  quoteItemLimit?: number | null;
  discountedPrice?: number;
  discountPercent?: number;
  hasDiscount?: boolean;
}

/** Wishlist entry for a product, carrying everything the cart needs later. */
export function wishlistEntryFor(product: ShopProduct): Omit<WishlistItem, 'id'> {
  return {
    productId: product.id,
    productCode: product.code,
    productName: product.name,
    imageUrl: product.image,
    price: product.price,
    quantity: 1,
    isFavorite: true,
    weight: product.weight,
    qtyStep: product.qtyStep,
    quoteItemLimit: product.quoteItemLimit,
    discountedPrice: product.discountedPrice,
    discountPercent: product.discountPercent,
    hasDiscount: product.hasDiscount
  };
}

/** The product of a wishlist entry, as the cart expects it. */
export function productOfWishlistItem(item: WishlistItem): ShopProduct {
  return {
    id: item.productId,
    code: item.productCode,
    name: item.productName,
    price: item.price,
    image: item.imageUrl,
    isFavorite: true,
    group: '',
    // Wishlist entries carry no stock info; the checkout and the API re-check it.
    inStock: true,
    weight: item.weight,
    qtyStep: item.qtyStep,
    quoteItemLimit: item.quoteItemLimit,
    discountedPrice: item.discountedPrice,
    discountPercent: item.discountPercent,
    hasDiscount: item.hasDiscount
  };
}

