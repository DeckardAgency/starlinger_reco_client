import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable, of, catchError, tap } from 'rxjs';
import { map } from 'rxjs/operators';
import { CheckoutPayload, CheckoutResponse, Order, OrdersResponse, TransformedOrdersResponse } from '@models/order.model';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { LoggerService } from '@core/services/logger.service';

@Injectable({
    providedIn: 'root'
})
export class OrderService {
    private apiUrl = `${environment.apiBaseUrl}/api/v1/orders`;
    private httpOptions = {
        headers: new HttpHeaders({
            'Content-Type': 'application/ld+json',
            'Accept': 'application/ld+json'
        })
    };

    constructor(
        private http: HttpClient,
        private authService: AuthService,
        private logger: LoggerService
    ) {}

    /**
     * Get orders with pagination, sorting and filtering
     */
    getOrders(
        page: number = 1,
        sortField?: string,
        sortDirection?: 'asc' | 'desc',
        searchParams: Record<string, string> = {},
        filters: { status?: string[], isDraft?: boolean } = {}
    ): Observable<TransformedOrdersResponse> {
        let params = new HttpParams().set('page', page.toString());

        // Client-scoped filtering
        const clientInfo = this.authService.getClientInfo();
        if (clientInfo?.code) {
            params = params.set('user.client.code', clientInfo.code);
        }

        // Add sorting parameters
        if (sortField && sortDirection) {
            // Format as order[fieldName]=direction
            params = params.set(`order[${sortField}]`, sortDirection);
        }

        // Add search parameters
        if (searchParams['query']) {
            // If general search query is provided, search in orderNumber
            params = params.set('orderNumber', searchParams['query']);
        }

        // Add isDraft filter if provided
        if (filters.isDraft !== undefined) {
            params = params.set('isDraft', filters.isDraft.toString());
        }

        // Add status filters if provided
        if (filters.status && filters.status.length > 0) {
            filters.status.forEach(status => {
                params = params.append('status[]', status);
            });
        }

        // Add any other search parameters
        Object.keys(searchParams).forEach(key => {
            if (key !== 'query') { // Skip query as we've already handled it
                params = params.set(key, searchParams[key]);
            }
        });

        return this.http.get<OrdersResponse>(this.apiUrl, { params }).pipe(
            tap(response => this.logger.debug('Raw API response:', response)),
            map(response => {
                // Transform the API response format to match what the component expects
                const ordersResponse: TransformedOrdersResponse = {
                    orders: response.member || [],
                    totalOrders: response.totalItems || 0,
                    pagination: {
                        first: response.view?.first,
                        last: response.view?.last,
                        next: response.view?.next,
                        previous: response.view?.previous
                    },
                    currentPage: page,
                    totalPages: this.extractTotalPages(response)
                };

                this.logger.debug('Transformed orders response:', ordersResponse);
                return ordersResponse;
            }),
            catchError(error => {
                this.logger.error('API error:', error);
                // Return a valid empty response on error
                return of({
                    orders: [],
                    totalOrders: 0,
                    pagination: {},
                    currentPage: page,
                    totalPages: 1
                });
            })
        );
    }

    /**
     * Get a single order by ID
     */
    getOrder(id: string): Observable<Order> {
        return this.http.get<Order>(`${this.apiUrl}/${id}`);
    }

    /**
     * Create a new order
     */
    createOrder(orderData: Record<string, unknown>): Observable<Order> {
        return this.http.post<Order>(this.apiUrl, orderData, this.httpOptions).pipe(
            tap(response => this.logger.debug('Order created:', response)),
            catchError(error => {
                this.logger.error('Error creating order:', error);
                throw error;
            })
        );
    }

    /**
     * Agent batch checkout: creates one order per client group in a single,
     * atomic request (the whole batch is rejected if any group fails).
     */
    checkout(payload: CheckoutPayload): Observable<CheckoutResponse> {
        return this.http.post<CheckoutResponse>(`${this.apiUrl}/checkout`, payload, this.httpOptions).pipe(
            tap(response => this.logger.debug('Checkout created:', response)),
            catchError(error => {
                this.logger.error('Error during checkout:', error);
                throw error;
            })
        );
    }

    /**
     * Update an order
     */
    updateOrder(id: string, updateData: Partial<Order>): Observable<Order> {

        const options = {
            headers: new HttpHeaders({
                'Content-Type': 'application/merge-patch+json',
                'Accept': 'application/ld+json'
            })
        };

        return this.http.patch<Order>(
            `${this.apiUrl}/${id}`,
            updateData,
            options
        ).pipe(
            tap(response => this.logger.debug('Order updated:', response)),
            catchError(error => {
                this.logger.error('Error updating order:', error);
                throw error;
            })
        );
    }

    /**
     * Export orders to Excel with current filters and sorting
     */
    exportOrdersToExcel(
        sortField?: string,
        sortDirection?: 'asc' | 'desc',
        searchParams: Record<string, string> = {},
        filters: { status?: string[], isDraft?: boolean } = {}
    ): Observable<Blob> {
        let params = new HttpParams();

        // Client-scoped filtering — only export this user's client orders
        const clientInfo = this.authService.getClientInfo();
        if (clientInfo?.code) {
            params = params.set('user.client.code', clientInfo.code);
        }

        // Add sorting parameters
        if (sortField && sortDirection) {
            // Format as order[fieldName]=direction
            params = params.set(`order[${sortField}]`, sortDirection);
        }

        // Add search parameters
        if (searchParams['query']) {
            // If general search query is provided, search in orderNumber
            params = params.set('orderNumber', searchParams['query']);
        }

        // Add isDraft filter if provided
        if (filters.isDraft !== undefined) {
            params = params.set('isDraft', filters.isDraft.toString());
        }

        // Add status filters if provided
        if (filters.status && filters.status.length > 0) {
            filters.status.forEach(status => {
                params = params.append('status[]', status);
            });
        }

        // Add any other search parameters
        Object.keys(searchParams).forEach(key => {
            if (key !== 'query') { // Skip query as we've already handled it
                params = params.set(key, searchParams[key]);
            }
        });

        return this.http.get(
            `${this.apiUrl}/export/excel`,
            {
                headers: new HttpHeaders({
                    'Accept': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                }),
                params: params,
                responseType: 'blob'
            }
        ).pipe(
            tap(() => this.logger.debug('Excel export requested')),
            catchError(error => {
                this.logger.error('Error exporting to Excel:', error);
                throw error;
            })
        );
    }

    /**
     * Extract total pages from the response
     */
    private extractTotalPages(response: OrdersResponse): number {
        // If view.last contains pagination info, try to extract page number
        if (response.view?.last) {
            const lastPageUrl = response.view.last;
            const pageMatch = lastPageUrl.match(/[?&]page=(\d+)/);
            if (pageMatch && pageMatch[1]) {
                return parseInt(pageMatch[1], 10);
            }
        }
        // Fallback: If we have totalItems and can estimate pages (assuming default page size)
        if (response.totalItems) {
            // Assuming 30 items per page as default
            const itemsPerPage = 30;
            return Math.ceil(response.totalItems / itemsPerPage);
        }
        // Default to 1 if we can't determine
        return 1;
    }

    /**
     * Submit a draft order (moves it to active/submitted status)
     */
    submitOrder(id: string): Observable<Order> {
        return this.http.post<Order>(
            `${this.apiUrl}/${id}/submit`,
            {},
            this.httpOptions
        );
    }

    /**
     * Delete an order
     */
    deleteOrder(id: string): Observable<void> {
        return this.http.delete<void>(`${this.apiUrl}/${id}`);
    }

    /**
     * Export order to PDF
     */
    exportOrderPdf(orderId: string): Observable<Blob> {
        return this.http.get(
            `${this.apiUrl}/${orderId}/export/pdf`,
            {
                headers: new HttpHeaders({
                    'Accept': 'application/pdf'
                }),
                responseType: 'blob'
            }
        );
    }

    /**
     * Download a document of an order (abas order confirmation), as listed in
     * the order's `documents`
     */
    getOrderDocument(orderId: string, documentId: number): Observable<Blob> {
        return this.http.get(
            `${this.apiUrl}/${orderId}/documents/${documentId}`,
            {
                headers: new HttpHeaders({
                    'Accept': 'application/pdf'
                }),
                responseType: 'blob'
            }
        );
    }
}
