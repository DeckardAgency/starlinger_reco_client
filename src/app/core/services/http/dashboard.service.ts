import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, map } from 'rxjs';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { LoggerService } from '@core/services/logger.service';

export interface DashboardOrder {
    id: string;
    orderNumber: string;
    status: string;
    createdAt: string;
    totalAmount: number;
    /** Line-item count, provided by list responses (items themselves are not). */
    itemsCount?: number;
    /** Sum of item quantities, provided by list responses. */
    totalQuantity?: number;
    user?: {
        id: string;
        firstName: string;
        lastName: string;
        email: string;
        client?: {
            companyName: string;
        };
    };
}

@Injectable({
    providedIn: 'root'
})
export class DashboardService {
    private apiUrl = environment.apiBaseUrl;

    constructor(
        private http: HttpClient,
        private authService: AuthService,
        private logger: LoggerService
    ) {}

    /**
     * Get recent orders for dashboard
     */
    getRecentOrders(limit: number = 5): Observable<DashboardOrder[]> {
        let params = new HttpParams()
            .set('itemsPerPage', limit.toString())
            .set('order[createdAt]', 'desc')
            .set('isDraft', 'false');

        const clientInfo = this.authService.getClientInfo();
        if (clientInfo?.code) {
            params = params.set('user.client.code', clientInfo.code);
        }

        return this.http.get<any>(`${this.apiUrl}/api/v1/orders`, { params }).pipe(
            map(response => response.member || []),
            catchError(error => {
                // Rethrown: the dashboard tells a failed load from "no orders".
                this.logger.error('Error fetching recent orders:', error);
                throw error;
            })
        );
    }

    /**
     * Get status label for display
     */
    getStatusLabel(status: string): string {
        const statusLabels: Record<string, string> = {
            'draft': 'Draft',
            'submitted': 'Submitted',
            'in_review': 'In Review',
            'more_info': 'More Info',
            'information_provided': 'Information Provided',
            'in_progress': 'In Progress',
            'completed': 'Completed',
            'canceled': 'Canceled',
            'confirmed': 'Confirmed',
            'dispatched': 'Dispatched'
        };
        return statusLabels[status] || status;
    }
}
