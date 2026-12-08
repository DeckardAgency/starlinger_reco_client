import { Injectable } from '@angular/core';
import { HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { User, UserCollectionResponse } from '@core/models';
import { BaseHttpService } from './base-http.service';

@Injectable({
  providedIn: 'root'
})
export class UserService extends BaseHttpService {
  private usersUrl = this.buildUrl('users');

  /**
   * Get all users (for admins or filtered by client)
   * @param filters Optional filters like pagination, sorting, search
   * @returns Observable with the collection of users
   */
  getUsers(filters?: {
    page?: number;
    itemsPerPage?: number;
    search?: string;
    clientCode?: string;
  }): Observable<UserCollectionResponse> {
    let params = new HttpParams();

    if (filters?.page) {
      params = params.set('page', filters.page.toString());
    }
    if (filters?.itemsPerPage) {
      params = params.set('itemsPerPage', filters.itemsPerPage.toString());
    }
    if (filters?.search) {
      params = params.set('email', filters.search);
    }
    if (filters?.clientCode) {
      params = params.set('client.code', filters.clientCode);
    }

    return this.getWithJsonLd<UserCollectionResponse>(this.usersUrl, params);
  }

  /**
   * Create a new user
   * @param userData User data to create
   * @returns Observable with the created user
   */
  createUser(userData: Partial<User>): Observable<User> {
    return this.postWithJsonLd<User>(this.usersUrl, userData);
  }

  /**
   * Invite a colleague: the API attaches the invitation to the signed-in client admin's
   * company and mails a link with which the invitee chooses a password.
   */
  inviteUser(data: { email: string; firstName: string; lastName: string; roles: string[] }): Observable<unknown> {
    return this.postWithJsonLd<unknown>(this.buildUrl('user_invitations'), data);
  }

  /**
   * Update an existing user
   * @param id User UUID
   * @param userData Partial user data to update
   * @returns Observable with the updated user
   */
  updateUser(id: string, userData: Partial<User>): Observable<User> {
    const url = `${this.usersUrl}/${id}`;
    return this.patchAsMergePatch<User>(url, userData);
  }

  /**
   * Change the signed-in user's OWN password. The backend requires the current password
   * for a self-change and enforces the password policy (422 with a message on violation).
   * @param id The current user's ID
   * @param currentPassword The password the user is signed in with
   * @param newPassword The new password (sent as the resource's `plainPassword`)
   */
  changeOwnPassword(id: string, currentPassword: string, newPassword: string): Observable<User> {
    const url = `${this.usersUrl}/${id}`;
    return this.patchAsMergePatch<User>(url, { currentPassword, plainPassword: newPassword });
  }

  /**
   * Delete a user
   * @param id User UUID
   * @returns Observable for the delete operation
   */
  deleteUser(id: string): Observable<void> {
    const url = `${this.usersUrl}/${id}`;
    return this.deleteWithJsonLd<void>(url);
  }
}
