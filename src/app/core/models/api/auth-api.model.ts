/**
 * API interfaces for Authentication
 */

/** Response from login endpoint */
export interface AuthResponse {
  token: string;
  refresh_token: string;
}
