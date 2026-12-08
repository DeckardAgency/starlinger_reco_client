import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { AlertService } from '@core/services/alert.service';
import { NotificationService } from '@core/services/notification.service';
import { User } from '@core/models';
import { UsersComponent } from './users.component';

const USERS_URL = `${environment.apiBaseUrl}${environment.apiPath}/users`;
const INVITATIONS_URL = `${environment.apiBaseUrl}${environment.apiPath}/user_invitations`;

type ApiUser = Partial<User> & { id: number };

function apiUser(overrides: ApiUser): ApiUser {
  return {
    email: `user${overrides.id}@acme.example`,
    firstName: 'Jane',
    lastName: 'Doe',
    roles: ['ROLE_CLIENT'],
    // No UTC offset: parsed as local time, so the rendered day does not depend on the time zone
    createdAt: '2026-03-05T12:00:00',
    orders: [],
    ...overrides
  };
}

const JANE = apiUser({ id: 5, firstName: 'Jane', lastName: 'Doe', email: 'jane@acme.example', roles: ['ROLE_CLIENT_ADMIN'], orders: ['/api/v1/orders/1', '/api/v1/orders/2'] });
const JOHN = apiUser({ id: 6, firstName: 'John', lastName: 'Smith', email: 'john@acme.example' });

function admin(client: Partial<NonNullable<User['client']>> | null = {}): User {
  return {
    id: 5,
    email: 'jane@acme.example',
    roles: ['ROLE_CLIENT_ADMIN'],
    firstName: 'Jane',
    lastName: 'Doe',
    client: client === null ? undefined : {
      '@id': '/api/v1/clients/3', '@type': 'Client', id: 3, name: 'Acme GmbH', code: 'ACME', isActive: true, isArchived: false, ...client
    }
  };
}

describe('UsersComponent (customer admin)', () => {
  let fixture: ComponentFixture<UsersComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;
  let alerts: jasmine.SpyObj<AlertService>;
  let notifications: jasmine.SpyObj<NotificationService>;

  /** Creates the page; the list request is left open. Call inside fakeAsync. */
  function create(currentUser: User = admin()): TestRequest {
    alerts = jasmine.createSpyObj<AlertService>('AlertService', ['confirm']);
    notifications = jasmine.createSpyObj<NotificationService>('NotificationService', ['error', 'success']);
    const auth = jasmine.createSpyObj<AuthService>('AuthService', ['getCurrentUser']);
    auth.getCurrentUser.and.returnValue(currentUser);

    TestBed.configureTestingModule({
      imports: [UsersComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        { provide: AuthService, useValue: auth },
        { provide: AlertService, useValue: alerts },
        { provide: NotificationService, useValue: notifications }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(UsersComponent);
    el = fixture.nativeElement;
    render();
    return expectList();
  }

  function setup(users: ApiUser[] = [JANE, JOHN], currentUser: User = admin()): void {
    create(currentUser).flush({ member: users, totalItems: users.length });
    render();
  }

  function expectList(): TestRequest {
    return httpMock.expectOne(r => r.url === USERS_URL && r.method === 'GET');
  }

  function render(): void {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  function rows(): HTMLTableRowElement[] {
    return Array.from(el.querySelectorAll<HTMLTableRowElement>('tbody tr.data-table__row'))
      .filter(row => !row.classList.contains('data-table__row--empty'));
  }

  function rowFor(name: string): HTMLTableRowElement {
    const row = rows().find(r => r.cells[0].textContent!.includes(name));
    if (!row) {
      throw new Error(`No row for ${name}`);
    }
    return row;
  }

  function cells(name: string): string[] {
    const row = rowFor(name);
    return [
      row.querySelector('.user-cell__name')!.textContent!.trim(),
      ...Array.from(row.cells).slice(1, 6).map(c => c.textContent!.replace(/\s+/g, ' ').trim())
    ];
  }

  function openActions(name: string): HTMLButtonElement[] {
    rowFor(name).querySelector<HTMLButtonElement>('.actions-trigger')!.click();
    render();
    return Array.from(rowFor(name).querySelectorAll<HTMLButtonElement>('.dropdown-menu__item'));
  }

  function runAction(name: string, label: string): void {
    openActions(name).find(a => a.textContent!.trim() === label)!.click();
    render();
  }

  function drawerTitle(): string | null {
    return el.querySelector('.ui-drawer__title')?.textContent?.trim() ?? null;
  }

  function type(placeholder: string, value: string): void {
    const input = el.querySelector<HTMLInputElement>(`.ui-drawer__panel input[placeholder="${placeholder}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    render();
  }

  function inputValue(placeholder: string): string {
    return el.querySelector<HTMLInputElement>(`.ui-drawer__panel input[placeholder="${placeholder}"]`)!.value;
  }

  function chooseRole(role: 'standard' | 'admin'): void {
    const select = el.querySelector<HTMLSelectElement>('.ui-drawer__panel select')!;
    select.value = role;
    select.dispatchEvent(new Event('change'));
    render();
  }

  function clickInDrawer(label: string): void {
    Array.from(el.querySelectorAll<HTMLButtonElement>('.ui-drawer__panel ui-button button'))
      .find(b => b.textContent!.trim() === label)!
      .click();
    render();
  }

  function openAddDrawer(): void {
    el.querySelector<HTMLButtonElement>('ui-list-header .btn--primary')!.click();
    render();
  }

  afterEach(() => httpMock.verify());

  describe('list', () => {
    it('requests the users of the own company', fakeAsync(() => {
      const req = create(admin({ code: 'ACME' }));

      expect(req.request.params.get('page')).toBe('1');
      expect(req.request.params.get('client.code')).toBe('ACME');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      req.flush({ member: [], totalItems: 0 });
    }));

    it('sends no company filter when the signed-in user has no company', fakeAsync(() => {
      const req = create(admin(null));

      expect(req.request.params.has('client.code')).toBeFalse();
      req.flush({ member: [], totalItems: 0 });
    }));

    it('shows name, creation date, role, e-mail address, status and number of orders per user', fakeAsync(() => {
      setup();

      expect(el.querySelector('.list-header__count')!.textContent!.trim()).toBe('2');
      expect(cells('Jane Doe')).toEqual(['Jane Doe', '05-03-2026', 'Admin', 'jane@acme.example', 'Active', '2']);
      expect(cells('John Smith')).toEqual(['John Smith', '05-03-2026', 'Standard', 'john@acme.example', 'Active', '0']);
    }));

    it('shows the e-mail address as the name of a user without first and last name', fakeAsync(() => {
      setup([apiUser({ id: 9, firstName: '', lastName: '', email: 'nameless@acme.example' })]);

      expect(rows()[0].cells[0].textContent).toContain('nameless@acme.example');
    }));

    it('shows a user the API reports as inactive with the Inactive status', fakeAsync(() => {
      setup([apiUser({ id: 9, firstName: 'Ina', lastName: 'Active', isActive: false })]);

      expect(cells('Ina Active')[4]).toBe('Inactive');
    }));

    it('says that loading failed instead of showing an empty table, and loads again on Retry', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      create().flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(el.querySelector('ui-data-table')).toBeNull();
      expect(el.querySelector('ui-error-state .ui-empty-state__title')!.textContent!.trim()).toBe('Could not load the users');

      el.querySelector<HTMLButtonElement>('ui-error-state .ui-empty-state__action')!.click();
      expectList().flush({ member: [JANE, JOHN], totalItems: 2 });
      render();

      expect(el.querySelector('ui-error-state')).toBeNull();
      expect(rows().length).toBe(2);
    }));

    it('filters the list by name or e-mail address as the user types in the search field', fakeAsync(() => {
      setup();
      const input = el.querySelector<HTMLInputElement>('.search-input__field')!;

      input.value = 'john@';
      input.dispatchEvent(new Event('input'));
      render();

      expect(rows().length).toBe(1);
      expect(rows()[0].cells[0].textContent).toContain('John Smith');

      input.value = 'DOE';
      input.dispatchEvent(new Event('input'));
      render();
      expect(rows().length).toBe(1);
      expect(rows()[0].cells[0].textContent).toContain('Jane Doe');

      input.value = '';
      input.dispatchEvent(new Event('input'));
      render();
      expect(rows().length).toBe(2);
    }));

    it('offers Edit, Deactivate and Delete for a user', fakeAsync(() => {
      setup();

      expect(openActions('John Smith').map(a => a.textContent!.trim())).toEqual(['Edit', 'Deactivate', 'Delete']);
    }));
  });

  describe('adding a user', () => {
    it('opens an empty form and states the free active user slots', fakeAsync(() => {
      setup([JANE, JOHN], admin({ maxActiveUsers: 5 }));

      openAddDrawer();

      expect(drawerTitle()).toBe('Add user');
      expect(inputValue('Type full name of the user')).toBe('');
      expect(inputValue('Type users email address')).toBe('');
      expect(el.querySelector('.ui-drawer__panel .info-banner__text')!.textContent).toContain('3/5 active user slots available');
    }));

    it('derives the free slots from the active user limit of the company', fakeAsync(() => {
      setup([JANE, JOHN], admin({ maxActiveUsers: 10 }));

      openAddDrawer();

      expect(el.querySelector('.ui-drawer__panel .info-banner__text')!.textContent).toContain('8/10 active user slots available');
    }));

    it('takes the limit from the company in the user list when the profile does not carry it', fakeAsync(() => {
      const company = { ...admin().client!, maxActiveUsers: 4 };
      setup([{ ...JANE, client: company }, { ...JOHN, client: company }, apiUser({ id: 8, isActive: false, client: company })]);

      openAddDrawer();

      expect(el.querySelector('.ui-drawer__panel .info-banner__text')!.textContent).toContain('2/4 active user slots available');
    }));

    it('never shows a negative number of free slots', fakeAsync(() => {
      setup([JANE, JOHN], admin({ maxActiveUsers: 1 }));

      openAddDrawer();

      expect(el.querySelector('.ui-drawer__panel .info-banner__text')!.textContent).toContain('0/1 active user slots available');
    }));

    it('shows no slot notice when the company has no active user limit', fakeAsync(() => {
      setup();

      openAddDrawer();

      expect(el.querySelector('.ui-drawer__panel .info-banner')).toBeNull();
    }));

    it('invites the new user with split name and role; the API sets the company', fakeAsync(() => {
      setup();
      openAddDrawer();
      type('Type full name of the user', 'Mary Ann Miller');
      type('Type users email address', 'mary@acme.example');
      chooseRole('admin');

      clickInDrawer('Add user');

      const req = httpMock.expectOne(r => r.url === INVITATIONS_URL && r.method === 'POST');
      expect(req.request.body).toEqual({
        firstName: 'Mary',
        lastName: 'Ann Miller',
        email: 'mary@acme.example',
        roles: ['ROLE_CLIENT_ADMIN']
      });
      expect(req.request.headers.get('Content-Type')).toBe('application/ld+json');
      req.flush({ id: 9 });
      expect(notifications.success).toHaveBeenCalledOnceWith('Invitation sent to mary@acme.example');
      expectList().flush({ member: [JANE, JOHN], totalItems: 2 });
    }));

    it('offers only the roles that exist', fakeAsync(() => {
      setup();
      openAddDrawer();

      const options = Array.from(el.querySelectorAll<HTMLOptionElement>('.ui-drawer__panel select option')).map(o => o.value);
      expect(options).not.toContain('viewer');
    }));

    it('creates a regular user with the customer role', fakeAsync(() => {
      setup();
      openAddDrawer();
      type('Type full name of the user', 'Mary Miller');
      type('Type users email address', 'mary@acme.example');
      chooseRole('standard');

      clickInDrawer('Add user');

      const req = httpMock.expectOne(r => r.url === INVITATIONS_URL && r.method === 'POST');
      expect(req.request.body.roles).toEqual(['ROLE_CLIENT']);
      req.flush({ id: 9 });
      expectList().flush({ member: [], totalItems: 0 });
    }));

    it('reloads the list and closes the form after the user was created', fakeAsync(() => {
      setup();
      openAddDrawer();
      type('Type full name of the user', 'Mary Miller');
      type('Type users email address', 'mary@acme.example');
      clickInDrawer('Add user');

      httpMock.expectOne(r => r.url === INVITATIONS_URL && r.method === 'POST').flush({ id: 9 });
      expectList().flush({
        member: [JANE, JOHN, apiUser({ id: 7, firstName: 'Mary', lastName: 'Miller', email: 'mary@acme.example' })],
        totalItems: 3
      });
      render();

      expect(drawerTitle()).toBeNull();
      expect(rows().length).toBe(3);
      expect(cells('Mary Miller')[3]).toBe('mary@acme.example');
    }));

    it('keeps the form open with the typed values when the user cannot be created', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();
      openAddDrawer();
      type('Type full name of the user', 'Mary Miller');
      type('Type users email address', 'jane@acme.example');
      clickInDrawer('Add user');

      httpMock.expectOne(r => r.url === INVITATIONS_URL && r.method === 'POST').flush(
        { violations: [{ propertyPath: 'email', message: 'This e-mail address is already in use.' }] },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      render();

      expect(drawerTitle()).toBe('Add user');
      expect(inputValue('Type users email address')).toBe('jane@acme.example');
      expect(rows().length).toBe(2);
      expect(notifications.error).toHaveBeenCalledOnceWith('This e-mail address is already in use.');
    }));

    it('discards the form on Cancel without sending anything', fakeAsync(() => {
      setup();
      openAddDrawer();
      type('Type full name of the user', 'Mary Miller');

      clickInDrawer('Cancel');

      expect(drawerTitle()).toBeNull();
      httpMock.expectNone(r => r.method === 'POST');
      openAddDrawer();
      expect(inputValue('Type full name of the user')).toBe('');
    }));
  });

  describe('editing a user', () => {
    it('opens the form prefilled with the user', fakeAsync(() => {
      setup();

      runAction('Jane Doe', 'Edit');

      expect(drawerTitle()).toBe('Edit user');
      expect(inputValue('Type full name of the user')).toBe('Jane Doe');
      expect(inputValue('Type users email address')).toBe('jane@acme.example');
      expect(el.querySelector<HTMLSelectElement>('.ui-drawer__panel select')!.value).toBe('admin');
    }));

    it('patches the edited user and reloads the list', fakeAsync(() => {
      setup();
      runAction('John Smith', 'Edit');
      type('Type full name of the user', 'Johnny Smith');
      chooseRole('admin');

      clickInDrawer('Save changes');

      const req = httpMock.expectOne(`${USERS_URL}/6`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({
        firstName: 'Johnny',
        lastName: 'Smith',
        roles: ['ROLE_CLIENT_ADMIN']
      });
      req.flush(apiUser({ id: 6 }));
      expectList().flush({
        member: [JANE, apiUser({ ...JOHN, firstName: 'Johnny', roles: ['ROLE_CLIENT_ADMIN'] })],
        totalItems: 2
      });
      render();

      expect(drawerTitle()).toBeNull();
      expect(cells('Johnny Smith')[2]).toBe('Admin');
    }));

    it('sends only the name when only the name was corrected, so the roles are not rewritten', fakeAsync(() => {
      setup([JANE, apiUser({ id: 8, firstName: 'Fin', lastName: 'Ance', email: 'fin@acme.example', roles: ['ROLE_FINANCE'] })]);
      runAction('Fin Ance', 'Edit');
      type('Type full name of the user', 'Finn Ance');

      clickInDrawer('Save changes');

      const req = httpMock.expectOne(`${USERS_URL}/8`);
      expect(req.request.body).toEqual({ firstName: 'Finn', lastName: 'Ance' });
      req.flush(apiUser({ id: 8 }));
      expectList().flush({ member: [], totalItems: 0 });
    }));

    it('keeps the roles it does not manage when the role is changed', fakeAsync(() => {
      setup([JANE, apiUser({ id: 8, firstName: 'Ag', lastName: 'Ent', email: 'agent@acme.example', roles: ['ROLE_USER_CLIENT_AGENT', 'ROLE_CLIENT'] })]);
      runAction('Ag Ent', 'Edit');
      chooseRole('admin');

      clickInDrawer('Save changes');

      const req = httpMock.expectOne(`${USERS_URL}/8`);
      expect(req.request.body).toEqual({ roles: ['ROLE_USER_CLIENT_AGENT', 'ROLE_CLIENT_ADMIN'] });
      req.flush(apiUser({ id: 8 }));
      expectList().flush({ member: [], totalItems: 0 });
    }));

    it('sends the active switch when it was changed', fakeAsync(() => {
      setup([JANE, apiUser({ id: 8, firstName: 'Re', lastName: 'Turn', email: 'back@acme.example', isActive: false })]);
      runAction('Re Turn', 'Edit');
      fixture.componentInstance.onToggleActive(true);

      clickInDrawer('Save changes');

      const req = httpMock.expectOne(`${USERS_URL}/8`);
      expect(req.request.body).toEqual({ isActive: true });
      req.flush(apiUser({ id: 8 }));
      expectList().flush({ member: [], totalItems: 0 });
    }));

    it('sends nothing when nothing was changed', fakeAsync(() => {
      setup();
      runAction('John Smith', 'Edit');

      clickInDrawer('Save changes');

      httpMock.expectNone(`${USERS_URL}/6`);
      expect(drawerTitle()).toBeNull();
    }));

    it('keeps the form open when the update fails', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();
      runAction('John Smith', 'Edit');
      type('Type full name of the user', 'Johnny Smith');
      clickInDrawer('Save changes');

      httpMock.expectOne(`${USERS_URL}/6`).flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(drawerTitle()).toBe('Edit user');
      expect(cells('John Smith')[0]).toBe('John Smith');
      expect(notifications.error).toHaveBeenCalledOnceWith('The user could not be saved. Please try again.');
    }));
  });

  describe('deactivating a user', () => {
    it('patches isActive to false and shows the user as inactive', fakeAsync(() => {
      setup();

      runAction('John Smith', 'Deactivate');

      const req = httpMock.expectOne(`${USERS_URL}/6`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ isActive: false });
      req.flush(apiUser({ id: 6, isActive: false }));
      render();

      expect(cells('John Smith')[4]).toBe('Inactive');
      expect(cells('Jane Doe')[4]).toBe('Active');
    }));

    it('frees an active user slot', fakeAsync(() => {
      setup([JANE, JOHN], admin({ maxActiveUsers: 5 }));
      runAction('John Smith', 'Deactivate');
      httpMock.expectOne(`${USERS_URL}/6`).flush(apiUser({ id: 6, isActive: false }));
      render();

      openAddDrawer();

      expect(el.querySelector('.ui-drawer__panel .info-banner__text')!.textContent).toContain('4/5 active user slots available');
    }));

    it('keeps the user active when the API refuses', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();

      runAction('John Smith', 'Deactivate');
      httpMock.expectOne(`${USERS_URL}/6`).flush({ detail: 'Access Denied.' }, { status: 403, statusText: 'Forbidden' });
      render();

      expect(cells('John Smith')[4]).toBe('Active');
      expect(notifications.error).toHaveBeenCalledOnceWith('Access Denied.');
    }));
  });

  describe('deleting a user', () => {
    it('deletes the user after confirmation and removes the row', fakeAsync(() => {
      setup();
      alerts.confirm.and.resolveTo(true);

      runAction('John Smith', 'Delete');

      expect(alerts.confirm).toHaveBeenCalledOnceWith('Are you sure you want to delete John Smith?', 'Delete user');
      const req = httpMock.expectOne(`${USERS_URL}/6`);
      expect(req.request.method).toBe('DELETE');
      req.flush(null, { status: 204, statusText: 'No Content' });
      render();

      expect(rows().length).toBe(1);
      expect(el.querySelector('.list-header__count')!.textContent!.trim()).toBe('1');
    }));

    it('sends nothing when the confirmation is declined', fakeAsync(() => {
      setup();
      alerts.confirm.and.resolveTo(false);

      runAction('John Smith', 'Delete');

      httpMock.expectNone(`${USERS_URL}/6`);
      expect(rows().length).toBe(2);
    }));

    it('keeps the user in the list when the API refuses to delete it', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();
      alerts.confirm.and.resolveTo(true);

      runAction('John Smith', 'Delete');
      httpMock.expectOne(`${USERS_URL}/6`).flush({ detail: 'Access Denied.' }, { status: 403, statusText: 'Forbidden' });
      render();

      expect(rows().length).toBe(2);
      expect(notifications.error).toHaveBeenCalledOnceWith('Access Denied.');
    }));
  });
});
