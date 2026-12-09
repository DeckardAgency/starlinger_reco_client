import { environment } from '@env/environment';
import { Product } from './product.model';
import { ShopProduct } from './shop-product.model';

/**
 * A product from the API as the shop and the cart keep it, priced for the client the
 * request was made for (`forClient`). Same mapping as the product list.
 */
export function toShopProduct(product: Product, isFavorite = false): ShopProduct {
  return {
    id: product.id,
    code: product.partNo,
    name: product.name,
    price: product.price,
    image: product.featuredImage?.filePath
      ? `${environment.apiBaseUrl}${product.featuredImage.filePath}`
      : '/images/product-placeholder.svg',
    isFavorite,
    group: String(product.productGroupId || ''),
    technicalDescription: product.technicalDescription,
    shortDescription: product.shortDescription,
    weight: product.weight || undefined,
    qtyStep: product.qtyStep ?? null,
    quoteItemLimit: product.quoteItemLimit ?? null,
    inStock: product.inStock ?? true,
    hasDiscount: product.hasDiscount ?? false,
    discountPercent: product.campaignDiscountPercent ?? 0,
    discountedPrice: product.discountedPrice ?? product.price,
    customerPrice: product.discountSource === 'customer_price',
    imageGallery: (product.imageGallery || []).map(img => ({
      id: img.id,
      filePath: img.filePath,
      filename: img.filename,
      mimeType: img.mimeType
    })),
    documents: ((product.documents ?? []) as unknown as { id: number; filePath: string; filename: string; mimeType: string }[])
      .map(doc => ({ id: doc.id, filePath: doc.filePath, filename: doc.filename, mimeType: doc.mimeType }))
  };
}

/**
 * The unit price a cart line is charged: the client's price (discountedPrice), else the
 * list price less the line's discount percentage (carts stored before the API sent a
 * discounted price).
 */
export function unitPriceOf(product: ShopProduct, lineDiscountPercent = 0): number {
  const discount = product.discountPercent || lineDiscountPercent || 0;
  return product.discountedPrice ?? product.price * (1 - discount / 100);
}
