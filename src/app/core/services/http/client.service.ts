import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import {
    Client,
    ClientDetail,
    ClientsResponse,
    UpdateClientDto
} from '@models/client.model';
import { environment } from '@env/environment';

@Injectable({
    providedIn: 'root'
})
export class ClientService {
    private apiUrl = `${environment.apiBaseUrl}/api/v1/clients`;

    constructor(private http: HttpClient) {}

    /**
     * Get a single client by ID with full details
     */
    getClient(id: string): Observable<ClientDetail> {
        return this.http.get<ClientDetail>(`${this.apiUrl}/${id}`);
    }

    /**
     * Get client by code
     * @param code The client's unique code
     * @returns Observable with the client data or null
     */
    getClientByCode(code: string): Observable<Client | null> {
        const params = new HttpParams().set('code', code);

        return this.http.get<ClientsResponse>(this.apiUrl, { params }).pipe(
            map(response => {
                if (response.member && response.member.length > 0) {
                    return response.member[0];
                }
                return null;
            })
        );
    }

    /**
     * Update an existing client (partial update)
     */
    updateClient(id: string, clientData: UpdateClientDto): Observable<Client> {
        return this.http.patch<Client>(`${this.apiUrl}/${id}`, clientData, {
            headers: new HttpHeaders({
                'Content-Type': 'application/merge-patch+json',
                'Accept': 'application/ld+json'
            })
        });
    }
}
