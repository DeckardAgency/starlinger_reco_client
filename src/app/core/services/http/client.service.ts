import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
    Client,
    ClientDetail,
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
     * Update an existing client (partial update)
     */
    updateClient(id: string, clientData: UpdateClientDto): Observable<Client> {
        return this.patchAsMergePatch<Client>(`${this.clientsUrl}/${id}`, clientData);
    }
}
