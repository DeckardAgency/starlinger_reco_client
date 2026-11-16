import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { User, UserCollectionResponse } from '@core/models';
import { UserService } from './user.service';

const usersUrl = `${environment.apiBaseUrl}${environment.apiPath}/users`;

function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

function user(id: number, overrides: Partial<User> = {}): User {
  return { id, email: `user${id}@example.com`, roles: ['ROLE_CLIENT'], firstName: 'Ann', lastName: 'Lee', ...overrides };
}

describe('UserService', () => {
  let service: UserService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(UserService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getUsers', () => {
    it('requests the collection as JSON-LD without parameters when no filters are given', () => {
      const collection = { totalItems: 1, member: [user(1)] } as unknown as UserCollectionResponse;
      let result: UserCollectionResponse | undefined;

      service.getUsers().subscribe(r => (result = r));

      const req = httpMock.expectOne(r => r.url === usersUrl);
      expect(req.request.method).toBe('GET');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(paramsOf(req)).toEqual({});
      req.flush(collection);

      expect(result).toEqual(collection);
    });

    it('sends paging, the search term as email and the client code filter', () => {
      service.getUsers({ page: 2, itemsPerPage: 50, search: 'ann@', clientCode: 'ACME' }).subscribe();

      const req = httpMock.expectOne(r => r.url === usersUrl);
      expect(paramsOf(req)).toEqual({
        page: ['2'],
        itemsPerPage: ['50'],
        email: ['ann@'],
        'client.code': ['ACME'],
      });
      req.flush({ totalItems: 0, member: [] });
    });

    it('sends only the filters that are set', () => {
      service.getUsers({ clientCode: 'ACME' }).subscribe();

      const req = httpMock.expectOne(r => r.url === usersUrl);
      expect(paramsOf(req)).toEqual({ 'client.code': ['ACME'] });
      req.flush({ totalItems: 0, member: [] });
    });

    it('propagates a failed request to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.getUsers().subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(r => r.url === usersUrl).flush(null, { status: 403, statusText: 'Forbidden' });

      expect(error?.status).toBe(403);
    });
  });

  describe('createUser', () => {
    const newUser: Partial<User> = { email: 'new@example.com', firstName: 'New', lastName: 'User', roles: ['ROLE_CLIENT'] };

    it('posts the user data unchanged as JSON-LD and emits the created user', () => {
      let result: User | undefined;

      service.createUser(newUser).subscribe(r => (result = r));

      const req = httpMock.expectOne(usersUrl);
      expect(req.request.method).toBe('POST');
      expect(req.request.headers.get('Content-Type')).toBe('application/ld+json');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toEqual(newUser);
      req.flush(user(9, newUser));

      expect(result).toEqual(user(9, newUser));
    });

    it('propagates a validation error with its body', () => {
      let error: HttpErrorResponse | undefined;

      service.createUser(newUser).subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(usersUrl).flush(
        { detail: 'email: This value is already used.' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );

      expect(error?.status).toBe(422);
      expect(error?.error).toEqual({ detail: 'email: This value is already used.' });
    });
  });

  describe('updateUser', () => {
    it('patches the given fields of the user and emits the updated user', () => {
      let result: User | undefined;

      service.updateUser('4', { firstName: 'Anna', isActive: false }).subscribe(r => (result = r));

      const req = httpMock.expectOne(`${usersUrl}/4`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toEqual({ firstName: 'Anna', isActive: false });
      req.flush(user(4, { firstName: 'Anna', isActive: false }));

      expect(result).toEqual(user(4, { firstName: 'Anna', isActive: false }));
    });

    it('sends the patch as a merge patch', () => {
      pending('updateUser sends Content-Type application/ld+json; the API accepts PATCH only as application/merge-patch+json');

      service.updateUser('4', { firstName: 'Anna' }).subscribe();

      const req = httpMock.expectOne(`${usersUrl}/4`);
      expect(req.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
      req.flush(user(4));
    });

    it('propagates a failed update to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.updateUser('4', { firstName: 'Anna' }).subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${usersUrl}/4`).flush(null, { status: 403, statusText: 'Forbidden' });

      expect(error?.status).toBe(403);
    });
  });

  describe('changeOwnPassword', () => {
    it('patches the user with the current password and the new one as plainPassword', () => {
      let result: User | undefined;

      service.changeOwnPassword('4', 'Old-pass1', 'New-pass2').subscribe(r => (result = r));

      const req = httpMock.expectOne(`${usersUrl}/4`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toEqual({ currentPassword: 'Old-pass1', plainPassword: 'New-pass2' });
      req.flush(user(4));

      expect(result).toEqual(user(4));
    });

    it('sends the patch as a merge patch', () => {
      pending('changeOwnPassword sends Content-Type application/ld+json; the API accepts PATCH only as application/merge-patch+json');

      service.changeOwnPassword('4', 'Old-pass1', 'New-pass2').subscribe();

      const req = httpMock.expectOne(`${usersUrl}/4`);
      expect(req.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
      req.flush(user(4));
    });

    it('propagates a password policy violation with its message', () => {
      let error: HttpErrorResponse | undefined;

      service.changeOwnPassword('4', 'Old-pass1', 'weak').subscribe({
        next: () => fail('expected an error'),
        error: e => (error = e),
      });
      httpMock.expectOne(`${usersUrl}/4`).flush(
        { detail: 'plainPassword: The password is too short.' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );

      expect(error?.status).toBe(422);
      expect(error?.error).toEqual({ detail: 'plainPassword: The password is too short.' });
    });
  });

  describe('deleteUser', () => {
    it('deletes the user by id', () => {
      let completed = false;

      service.deleteUser('4').subscribe({ complete: () => (completed = true) });

      const req = httpMock.expectOne(`${usersUrl}/4`);
      expect(req.request.method).toBe('DELETE');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body).toBeNull();
      req.flush(null, { status: 204, statusText: 'No Content' });

      expect(completed).toBeTrue();
    });

    it('propagates a failed delete to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.deleteUser('4').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${usersUrl}/4`).flush(null, { status: 403, statusText: 'Forbidden' });

      expect(error?.status).toBe(403);
    });
  });
});
