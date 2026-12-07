import { Injectable } from '@angular/core';
import { HttpHeaders, HttpParams } from '@angular/common/http';
import { EMPTY, Observable, catchError } from 'rxjs';
import { expand, map, reduce } from 'rxjs/operators';
import { CheckoutPayload, CheckoutResponse, Order, OrdersResponse, TransformedOrdersResponse } from '@models/order.model';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { LoggerService } from '@core/services/logger.service';
import { BaseHttpService } from './base-http.service';

@Injectable({
    providedIn: 'root'
})
export class OrderService extends BaseHttpService {
    private ordersUrl = `${environment.apiBaseUrl}/api/v1/orders`;
    /** Largest page size the API allows. */
    private static readonly MAX_ITEMS_PER_PAGE = 100;
    private httpOptions = {
        headers: new HttpHeaders({
            'Content-Type': 'application/ld+json',
            'Accept': 'application/ld+json'
        })
    };

    constructor(
        private authService: AuthService,
        private logger: LoggerService
    ) {
        super();
    }

    /**
     * Get orders with pagination, sorting and filtering
     */
    getOrders(
        page: number = 1,
        sortField?: string,
        sortDirection?: 'asc' | 'desc',
        searchParams: Record<string, string> = {},
        filters: { status?: string[], isDraft?: boolean, itemsPerPage?: number } = {}
    ): Observable<TransformedOrdersResponse> {
        let params = new HttpParams().set('page', page.toString());

        if (filters.itemsPerPage) {
            params = params.set('itemsPerPage', filters.itemsPerPage.toString());
        }

        // Client-scoped filtering
        const clientInfo = this.authService.getClientInfo();
        if (clientInfo?.code) {
            params = params.set('user.client.code', clientInfo.code);
        }

        if (sortField && sortDirection) {
            // Format as order[fieldName]=direction
            params = params.set(`order[${sortField}]`, sortDirection);
        }

        if (searchParams['query']) {
            // If general search query is provided, search in orderNumber
            params = params.set('orderNumber', searchParams['query']);
        }

        if (filters.isDraft !== undefined) {
            params = params.set('isDraft', filters.isDraft.toString());
        }

        if (filters.status && filters.status.length > 0) {
            filters.status.forEach(status => {
                params = params.append('status[]', status);
            });
        }

        Object.keys(searchParams).forEach(key => {
            if (key !== 'query') { // Skip query as we've already handled it
                params = params.set(key, searchParams[key]);
            }
        });

        return this.http.get<OrdersResponse>(this.ordersUrl, { params }).pipe(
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
                return ordersResponse;
            }),
            catchError(error => {
                this.logger.error('Error loading orders:', error);
                throw error;
            })
        );
    }

    /**
     * Load every page of the order collection. The API cannot filter by the
     * archive flag, so the list pages need the complete set to split active
     * and archived orders in the browser.
     */
    getAllOrders(filters: { isDraft?: boolean } = {}): Observable<Order[]> {
        const fetchPage = (page: number) => this.getOrders(
            page, undefined, undefined, {}, { ...filters, itemsPerPage: OrderService.MAX_ITEMS_PER_PAGE }
        );

        return fetchPage(1).pipe(
            expand(response => response.pagination.next && response.orders.length > 0
                ? fetchPage(response.currentPage + 1)
                : EMPTY),
            reduce((all, response) => all.concat(response.orders), [] as Order[])
        );
    }

    /**
     * Get a single order by ID
     */
    getOrder(id: string): Observable<Order> {
        return this.http.get<Order>(`${this.ordersUrl}/${id}`);
    }

    /**
     * Create a new order
     */
    createOrder(orderData: Record<string, unknown>): Observable<Order> {
        return this.http.post<Order>(this.ordersUrl, orderData, this.httpOptions).pipe(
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
        return this.http.post<CheckoutResponse>(`${this.ordersUrl}/checkout`, payload, this.httpOptions).pipe(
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
        return this.patchAsMergePatch<Order>(`${this.ordersUrl}/${id}`, updateData).pipe(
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
        filters: { status?: string[], isDraft?: boolean, isArchived?: boolean } = {}
    ): Observable<Blob> {
        let params = new HttpParams();

        // Client-scoped filtering: only export this user's client orders
        const clientInfo = this.authService.getClientInfo();
        if (clientInfo?.code) {
            params = params.set('user.client.code', clientInfo.code);
        }

        if (sortField && sortDirection) {
            // Format as order[fieldName]=direction
            params = params.set(`order[${sortField}]`, sortDirection);
        }

        if (searchParams['query']) {
            // If general search query is provided, search in orderNumber
            params = params.set('orderNumber', searchParams['query']);
        }

        if (filters.isDraft !== undefined) {
            params = params.set('isDraft', filters.isDraft.toString());
        }

        if (filters.isArchived !== undefined) {
            params = params.set('isArchived', filters.isArchived.toString());
        }

        if (filters.status && filters.status.length > 0) {
            filters.status.forEach(status => {
                params = params.append('status[]', status);
            });
        }

        Object.keys(searchParams).forEach(key => {
            if (key !== 'query') { // Skip query as we've already handled it
                params = params.set(key, searchParams[key]);
            }
        });

        return this.http.get(
            `${this.ordersUrl}/export/excel`,
            {
                headers: new HttpHeaders({
                    'Accept': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                }),
                params: params,
                responseType: 'blob'
            }
        ).pipe(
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
     * Delete an order
     */
    deleteOrder(id: string): Observable<void> {
        return this.http.delete<void>(`${this.ordersUrl}/${id}`);
    }

    /**
     * Export order to PDF
     */
    exportOrderPdf(orderId: string): Observable<Blob> {
        return this.http.get(
            `${this.ordersUrl}/${orderId}/export/pdf`,
            {
                headers: new HttpHeaders({
                    'Accept': 'application/pdf'
                }),
                responseType: 'blob'
            }
        );
    }

    /**
     * Download a document of an order (order confirmation from the ERP), as
     * listed in the order's `documents`
     */
    getOrderDocument(orderId: string, documentId: number): Observable<Blob> {
        return this.http.get(
            `${this.ordersUrl}/${orderId}/documents/${documentId}`,
            {
                headers: new HttpHeaders({
                    'Accept': 'application/pdf'
                }),
                responseType: 'blob'
            }
        );
    }
}
