import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '@env/environment';
import { normalizeHydraCollection, NormalizedCollection } from '@models/api/hydra-api.model';

/**
 * Base HTTP Service
 *
 * Provides common HTTP functionality for all API services.
 */
@Injectable()
export abstract class BaseHttpService {
  protected http = inject(HttpClient);
  protected apiUrl = `${environment.apiBaseUrl}${environment.apiPath}`;

  /**
   * Get standard JSON-LD headers for Hydra API
   */
  protected getJsonLdHeaders(): HttpHeaders {
    return new HttpHeaders()
      .set('Content-Type', 'application/ld+json')
      .set('Accept', 'application/ld+json');
  }

  /**
   * GET request with JSON-LD headers
   */
  protected getWithJsonLd<T>(url: string, params?: HttpParams): Observable<T> {
    return this.http.get<T>(url, {
      headers: this.getJsonLdHeaders(),
      params
    });
  }

  /**
   * POST request with JSON-LD headers
   */
  protected postWithJsonLd<T>(url: string, body: unknown): Observable<T> {
    return this.http.post<T>(url, body, {
      headers: this.getJsonLdHeaders()
    });
  }

  /**
   * PATCH request as a JSON merge patch: the only PATCH format the API accepts.
   */
  protected patchAsMergePatch<T>(url: string, body: unknown): Observable<T> {
    return this.http.patch<T>(url, body, {
      headers: new HttpHeaders()
        .set('Content-Type', 'application/merge-patch+json')
        .set('Accept', 'application/ld+json')
    });
  }

  /**
   * DELETE request with JSON-LD headers
   */
  protected deleteWithJsonLd<T>(url: string): Observable<T> {
    return this.http.delete<T>(url, {
      headers: this.getJsonLdHeaders()
    });
  }

  /**
   * Simple DELETE request
   */
  protected delete<T>(url: string): Observable<T> {
    return this.http.delete<T>(url);
  }

  /**
   * Build HttpParams from object, filtering out undefined/null values
   */
  protected buildParams(params: Record<string, string | number | boolean | undefined | null>): HttpParams {
    let httpParams = new HttpParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        httpParams = httpParams.set(key, value.toString());
      }
    });
    return httpParams;
  }

  /**
   * Build HttpParams supporting arrays for multiple values
   */
  protected buildArrayParams(
    params: Record<string, string | string[] | number | boolean | undefined | null>
  ): HttpParams {
    let httpParams = new HttpParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        if (Array.isArray(value)) {
          value.forEach(item => {
            httpParams = httpParams.append(`${key}[]`, item.toString());
          });
        } else {
          httpParams = httpParams.set(key, value.toString());
        }
      }
    });
    return httpParams;
  }

  /**
   * Build params for user filtering
   */
  protected buildUserFilterParams(
    email: string,
    filters?: {
      status?: string;
      isDraft?: boolean;
      [key: string]: string | boolean | undefined;
    }
  ): HttpParams {
    let params = new HttpParams().set('user.email', email);

    if (filters) {
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined) {
          params = params.set(key, value.toString());
        }
      });
    }

    return params;
  }

  /**
   * Normalize Hydra collection response
   */
  protected normalizeHydraCollection<T>(response: Record<string, unknown>): NormalizedCollection<T> {
    return normalizeHydraCollection<T>(response);
  }

  /**
   * Build IRI for a resource
   */
  protected buildIri(resource: string, id: string): string {
    return `${this.apiUrl}/${resource}/${id}`;
  }

  /**
   * Build client-specific URL
   */
  protected buildClientUrl(clientId: string, ...segments: string[]): string {
    return this.buildUrl('client', clientId, ...segments);
  }

  /**
   * Build URL with path segments
   */
  protected buildUrl(...segments: string[]): string {
    return `${this.apiUrl}/${segments.join('/')}`;
  }
}
