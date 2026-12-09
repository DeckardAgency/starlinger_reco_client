import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Product, ProductsCollection } from '@core/models';
import { BaseHttpService } from './base-http.service';

@Injectable({
  providedIn: 'root'
})
export class ProductService extends BaseHttpService {

  private readonly endpoint = `${this.apiUrl}/products`;

  /**
   * Get products with pagination and optional search
   */
  getProducts(page: number = 1, itemsPerPage: number = 30, search?: string): Observable<ProductsCollection> {
    const paramObj: Record<string, any> = { page, itemsPerPage };
    if (search) {
      paramObj['search'] = search;
    }
    const params = this.buildParams(paramObj);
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
