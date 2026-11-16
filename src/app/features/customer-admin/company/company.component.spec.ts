import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { User } from '@core/models';
import { ClientDetail } from '@core/models/client.model';
import { NotificationService } from '@core/services/notification.service';
import { CompanyComponent } from './company.component';

const CLIENTS_URL = `${environment.apiBaseUrl}/api/v1/clients`;

function client(overrides: Partial<ClientDetail> = {}): ClientDetail {
  return {
    '@id': '/api/v1/clients/3',
    '@type': 'Client',
    id: 3,
    name: 'Acme GmbH',
    code: 'ACME',
    email: 'office@acme.example',
    phoneNumber: '+43 1 234',
    vatNumber: 'ATU12345678',
    address: 'Hauptstrasse 1, Vienna',
    description: 'Recycling plant',
    isActive: true,
    isArchived: false,
    // No UTC offset: parsed as local time, so the rendered day does not depend on the time zone
    createdAt: '2026-03-05T12:00:00',
    updatedAt: '2026-03-05T12:00:00',
    ...overrides
  };
}

function admin(code: string | null = 'ACME'): User {
  return {
    id: 5,
    email: 'jane@acme.example',
    roles: ['ROLE_CLIENT_ADMIN'],
    firstName: 'Jane',
    lastName: 'Doe',
    client: code === null ? undefined : { '@id': '/api/v1/clients/3', '@type': 'Client', id: 3, name: 'Acme GmbH', code, isActive: true, isArchived: false }
  };
}

describe('CompanyComponent (customer admin)', () => {
  let fixture: ComponentFixture<CompanyComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;

  /** Creates the page; call inside fakeAsync (the form controls register asynchronously). */
  function create(currentUser: User = admin()): void {
    const auth = jasmine.createSpyObj<AuthService>('AuthService', ['getCurrentUser']);
    auth.getCurrentUser.and.returnValue(currentUser);

    TestBed.configureTestingModule({
      imports: [CompanyComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: auth }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CompanyComponent);
    el = fixture.nativeElement;
    render();
  }

  function expectLookup(): TestRequest {
    return httpMock.expectOne(r => r.url === CLIENTS_URL && r.method === 'GET');
  }

  /** Creates the page and answers the lookup by code and the detail request. */
  function setup(detail: ClientDetail = client()): void {
    create();
    expectLookup().flush({ member: [detail], totalItems: 1 });
    httpMock.expectOne(`${CLIENTS_URL}/${detail.id}`).flush(detail);
    render();
  }

  function render(): void {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  function click(label: string): void {
    const button = Array.from(el.querySelectorAll<HTMLButtonElement>('ui-button button'))
      .find(b => b.textContent!.trim() === label);
    if (!button) {
      throw new Error(`No "${label}" button`);
    }
    button.click();
    render();
  }

  function type(placeholder: string, value: string): void {
    const input = el.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    render();
  }

  function inputValue(placeholder: string): string {
    return el.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!.value;
  }

  function infoValues(): Record<string, string> {
    const values: Record<string, string> = {};
    el.querySelectorAll('.info-item').forEach(item => {
      values[item.querySelector('.info-label')!.textContent!.trim()] = item.querySelector('.info-value')!.textContent!.trim();
    });
    return values;
  }

  afterEach(() => httpMock.verify());

  describe('loading', () => {
    it('looks the company up by the code of the signed-in user, then loads its details', fakeAsync(() => {
      create(admin('ACME'));

      const lookup = expectLookup();
      expect(lookup.request.params.get('code')).toBe('ACME');
      expect(el.textContent).toContain('Loading company information...');
      lookup.flush({ member: [client()], totalItems: 1 });

      const detail = httpMock.expectOne(`${CLIENTS_URL}/3`);
      expect(detail.request.method).toBe('GET');
      detail.flush(client());
    }));

    it('says that no company is linked, without any request, for a user without a company', fakeAsync(() => {
      spyOn(console, 'warn'); // the missing company is logged
      create(admin(null));

      httpMock.expectNone(() => true);
      expect(el.textContent).toContain('No Company Found');
      expect(el.textContent).toContain('Your account is not associated with a company.');
    }));

    it('says that no company was found when the lookup returns nothing', fakeAsync(() => {
      create();

      expectLookup().flush({ member: [], totalItems: 0 });
      render();

      expect(el.textContent).toContain('No Company Found');
    }));

    it('stops loading when the lookup fails', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      create();

      expectLookup().flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(el.textContent).not.toContain('Loading company information...');
      expect(el.querySelector('.company-card')).toBeNull();
    }));

    it('stops loading when the details cannot be loaded', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      create();
      expectLookup().flush({ member: [client()], totalItems: 1 });

      httpMock.expectOne(`${CLIENTS_URL}/3`).flush(null, { status: 403, statusText: 'Forbidden' });
      render();

      expect(el.textContent).not.toContain('Loading company information...');
      expect(el.querySelector('.company-card')).toBeNull();
    }));
  });

  describe('company card', () => {
    it('shows name, code and the company data', fakeAsync(() => {
      setup();

      expect(el.querySelector('.company-card__title h2')!.textContent!.trim()).toBe('Acme GmbH');
      expect(el.querySelector('.company-code')!.textContent!.trim()).toBe('ACME');
      expect(infoValues()).toEqual({
        Email: 'office@acme.example',
        Phone: '+43 1 234',
        'VAT Number': 'ATU12345678',
        Created: '05/03/2026',
        Address: 'Hauptstrasse 1, Vienna',
        Description: 'Recycling plant'
      });
    }));

    it('shows a dash for data the company does not have', fakeAsync(() => {
      setup(client({ email: undefined, phoneNumber: undefined, vatNumber: undefined, address: undefined, description: undefined }));

      const values = infoValues();
      expect([values['Email'], values['Phone'], values['VAT Number'], values['Address'], values['Description']])
        .toEqual(['-', '-', '-', '-', '-']);
    }));

    it('lists the team members with name and e-mail address', fakeAsync(() => {
      setup(client({
        users: [
          { '@id': '/api/v1/users/5', '@type': 'User', id: 5, email: 'jane@acme.example', firstName: 'Jane', lastName: 'Doe' },
          { '@id': '/api/v1/users/6', '@type': 'User', id: 6, email: 'john@acme.example', firstName: 'John', lastName: 'Smith' }
        ]
      }));

      expect(el.querySelector('.section-title')!.textContent).toContain('Team Members (2)');
      expect(Array.from(el.querySelectorAll('.user-item')).map(u => [
        u.querySelector('.user-avatar')!.textContent!.trim(),
        u.querySelector('.user-name')!.textContent!.trim(),
        u.querySelector('.user-email')!.textContent!.trim()
      ])).toEqual([['JD', 'Jane Doe', 'jane@acme.example'], ['JS', 'John Smith', 'john@acme.example']]);
    }));

    it('omits the team section when the company has no users', fakeAsync(() => {
      setup(client({ users: [] }));

      expect(el.querySelector('.users-section')).toBeNull();
    }));
  });

  describe('editing', () => {
    it('prefills the form with the company data', fakeAsync(() => {
      setup();

      click('Edit');

      expect(inputValue('Enter company name')).toBe('Acme GmbH');
      expect(inputValue('Enter email address')).toBe('office@acme.example');
      expect(inputValue('Enter phone number')).toBe('+43 1 234');
      expect(inputValue('Enter VAT number')).toBe('ATU12345678');
      expect(inputValue('Enter address')).toBe('Hauptstrasse 1, Vienna');
      expect(inputValue('Enter description')).toBe('Recycling plant');
    }));

    it('saves the edited data with a merge patch on the company', fakeAsync(() => {
      setup();
      click('Edit');
      type('Enter phone number', '+43 1 999');
      type('Enter address', 'Neue Gasse 2, Linz');

      click('Save Changes');

      const req = httpMock.expectOne(`${CLIENTS_URL}/3`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
      expect(req.request.body).toEqual({
        name: 'Acme GmbH',
        email: 'office@acme.example',
        phoneNumber: '+43 1 999',
        address: 'Neue Gasse 2, Linz',
        vatNumber: 'ATU12345678',
        description: 'Recycling plant'
      });
      req.flush(client({ phoneNumber: '+43 1 999', address: 'Neue Gasse 2, Linz' }));
    }));

    it('shows the saved data and leaves edit mode after a successful save', fakeAsync(() => {
      setup();
      click('Edit');
      type('Enter phone number', '+43 1 999');
      click('Save Changes');

      httpMock.expectOne(`${CLIENTS_URL}/3`).flush(client({ phoneNumber: '+43 1 999' }));
      render();

      expect(infoValues()['Phone']).toBe('+43 1 999');
      expect(el.querySelector('input')).toBeNull();
    }));

    it('disables Save and Cancel while the save is in flight', fakeAsync(() => {
      setup();
      click('Edit');
      click('Save Changes');

      const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.form-actions ui-button button'));
      expect(buttons.map(b => b.textContent!.trim())).toEqual(['Cancel', 'Saving...']);
      expect(buttons.every(b => b.disabled)).toBeTrue();

      httpMock.expectOne(`${CLIENTS_URL}/3`).flush(client());
    }));

    it('stays in edit mode with the typed values when the save fails', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();
      const notifyError = spyOn(TestBed.inject(NotificationService), 'error');
      click('Edit');
      type('Enter phone number', '+43 1 999');
      click('Save Changes');

      httpMock.expectOne(`${CLIENTS_URL}/3`).flush({ detail: 'Access Denied.' }, { status: 403, statusText: 'Forbidden' });
      render();

      expect(inputValue('Enter phone number')).toBe('+43 1 999');
      expect(el.querySelector<HTMLButtonElement>('.form-actions ui-button:last-child button')!.disabled).toBeFalse();
      expect(notifyError).toHaveBeenCalledOnceWith('Access Denied.');
    }));

    it('discards the edits on Cancel without sending anything', fakeAsync(() => {
      setup();
      click('Edit');
      type('Enter phone number', '+43 1 999');

      click('Cancel');

      expect(infoValues()['Phone']).toBe('+43 1 234');
      click('Edit');
      expect(inputValue('Enter phone number')).toBe('+43 1 234');
    }));
  });
});
