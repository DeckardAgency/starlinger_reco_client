import { Injectable } from '@angular/core';
import { HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Product, ProductsCollection } from '@core/models';
import { BaseHttpService } from './base-http.service';

/** The shop's sort options, as the old shop offered them. */
export type ProductSort = 'latest' | 'oldest' | 'price-asc' | 'price-desc';

/**
 * `order[...]` per sort, ending on the id so pages never overlap. "Latest first" is the
 * API's default order (parts in stock first, then newest), which also keeps a search's
 * best matches on top. Prices sort by the catalogue price, not a customer's own price.
 */
const SORT_ORDER: Record<ProductSort, [string, 'asc' | 'desc'][]> = {
  latest: [],
  oldest: [['inStock', 'desc'], ['createdAt', 'asc'], ['id', 'asc']],
  'price-asc': [['price', 'asc'], ['id', 'asc']],
  'price-desc': [['price', 'desc'], ['id', 'desc']]
};

export interface ProductListOptions {
  sort?: ProductSort;
  /** Only parts of these product groups (any of them). */
  productGroupIds?: (number | string)[];
}

@Injectable({
  providedIn: 'root'
})
export class ProductService extends BaseHttpService {

  private readonly endpoint = `${this.apiUrl}/products`;

  /**
   * Get products with pagination, optional search, sort and product-group filter
   */
  getProducts(page: number = 1, itemsPerPage: number = 30, search?: string, options: ProductListOptions = {}): Observable<ProductsCollection> {
    let params = new HttpParams().set('page', page).set('itemsPerPage', itemsPerPage);
    if (search) {
      params = params.set('search', search);
    }
    for (const [field, direction] of SORT_ORDER[options.sort ?? 'latest']) {
      params = params.set(`order[${field}]`, direction);
    }
    for (const groupId of options.productGroupIds ?? []) {
      params = params.append('productGroupId[]', String(groupId));
    }
    return this.getWithJsonLd<ProductsCollection>(this.endpoint, params);
  }

  /**
   * Get a single product by ID
   */
  getProductById(id: string): Observable<Product> {
    return this.getWithJsonLd<Product>(`${this.endpoint}/${id}`);
  }

  /**
   * Batch-fetch products by exact id (`id[]=1&id[]=2`). One page: 100 is the API maximum.
   * `forClient` prices them for that managed client (client agents); without it the
   * ForClientInterceptor uses the customer selected in the shop.
   */
  getProductsByIds(ids: number[], forClient?: number): Observable<ProductsCollection> {
    const params = this.buildArrayParams({ id: ids.map(String), itemsPerPage: 100, forClient });
    return this.getWithJsonLd<ProductsCollection>(this.endpoint, params);
  }
}
