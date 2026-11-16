import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map, of, catchError } from 'rxjs';
import {
  Documentation,
  DocumentationsResponse
} from '@models/documentation.model';
import { environment } from "@env/environment";
import { LoggerService } from '@core/services/logger.service';

interface HydraResponse<T> {
  '@context': string;
  '@id': string;
  '@type': string;
  'totalItems': number;
  'member': T[];
  'view'?: {
    '@id': string;
    '@type': string;
    'first'?: string;
    'last'?: string;
    'next'?: string;
    'previous'?: string;
  };
}

@Injectable({
  providedIn: 'root'
})
export class DocumentationService {
  private apiUrl = `${environment.apiBaseUrl}/api/v1/documentations`;

  constructor(private http: HttpClient, private logger: LoggerService) {}

  /**
   * Get documentations with pagination, sorting and filtering
   */
  getDocumentations(
    page: number = 1,
    searchTerm?: string,
    sortField?: string,
    sortDirection?: 'asc' | 'desc',
    category?: string,
    isPublished?: boolean
  ): Observable<DocumentationsResponse> {
    let params = new HttpParams().set('page', page.toString());

    if (searchTerm) {
      params = params.set('title', searchTerm);
    }

    if (sortField && sortDirection) {
      params = params.set(`order[${sortField}]`, sortDirection);
    }

    if (category) {
      params = params.set('category', category);
    }

    if (isPublished !== undefined) {
      params = params.set('isPublished', isPublished.toString());
    }

    return this.http.get<HydraResponse<Documentation>>(this.apiUrl, { params }).pipe(
      map(response => {
        const documentationsResponse: DocumentationsResponse = {
          documentations: response.member || [],
          totalItems: response.totalItems || 0,
          pagination: {
            first: response.view?.first,
            last: response.view?.last,
            next: response.view?.next,
            previous: response.view?.previous
          },
          currentPage: page,
          totalPages: this.extractTotalPages(response)
        };
        return documentationsResponse;
      }),
      catchError(error => {
        this.logger.error('API error:', error);
        return of({
          documentations: [],
          totalItems: 0,
          pagination: {},
          currentPage: page,
          totalPages: 1
        });
      })
    );
  }

  /**
   * Extract total pages from the response
   */
  private extractTotalPages(response: HydraResponse<Documentation>): number {
    if (response.view?.last) {
      const lastPageUrl = response.view.last;
      const pageMatch = lastPageUrl.match(/[?&]page=(\d+)/);
      if (pageMatch && pageMatch[1]) {
        return parseInt(pageMatch[1], 10);
      }
    }
    if (response.totalItems) {
      const itemsPerPage = 30;
      return Math.ceil(response.totalItems / itemsPerPage);
    }
    return 1;
  }

  /**
   * Get a single documentation by ID (includes revisions)
   */
  getDocumentation(id: string): Observable<Documentation> {
    return this.http.get<Documentation>(`${this.apiUrl}/${id}`);
  }
}
