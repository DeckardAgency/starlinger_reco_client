import { Injectable } from '@angular/core';
import { HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import {
    Client,
    ClientDetail,
    ClientsResponse,
    UpdateClientDto
} from '@models/client.model';
import { environment } from '@env/environment';
import { BaseHttpService } from './base-http.service';

@Injectable({
    providedIn: 'root'
})
export class ClientService extends BaseHttpService {
    private clientsUrl = `${environment.apiBaseUrl}/api/v1/clients`;

    /**
     * Get a single client by ID with full details
     */
    getClient(id: string): Observable<ClientDetail> {
        return this.http.get<ClientDetail>(`${this.clientsUrl}/${id}`);
    }

    /**
     * Get client by code
     * @param code The client's unique code
     * @returns Observable with the client data or null
     */
    getClientByCode(code: string): Observable<Client | null> {
        const params = new HttpParams().set('code', code);

        return this.http.get<ClientsResponse>(this.clientsUrl, { params }).pipe(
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
        return this.patchAsMergePatch<Client>(`${this.clientsUrl}/${id}`, clientData);
    }
}
