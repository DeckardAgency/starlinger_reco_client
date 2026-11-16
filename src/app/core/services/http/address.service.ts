import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, catchError } from 'rxjs';
import { ClientAddress, ClientAddressesResponse } from '@models/client.model';
import { environment } from '@env/environment';
import { LoggerService } from '@core/services/logger.service';

@Injectable({
    providedIn: 'root'
})
export class AddressService {
    constructor(private http: HttpClient, private logger: LoggerService) {}

    /**
     * Get all addresses for a specific client
     */
    getAddressesByClient(clientId: number): Observable<ClientAddress[]> {
        const url = `${environment.apiBaseUrl}/api/v1/clients/${clientId}/addresses`;
        return this.http.get<ClientAddressesResponse>(url).pipe(
            map(response => response.member || []),
            catchError(error => {
                // Rethrown: "no address on file" and "could not load" are different answers.
                this.logger.error('Error loading addresses:', error);
                throw error;
            })
        );
    }

    /**
     * Format an address into a display string
     */
    formatAddress(address: ClientAddress): string {
        const parts = [address.street, address.city];
        if (address.country?.name) {
            parts.push(address.country.name);
        }
        return parts.join(', ');
    }
}
