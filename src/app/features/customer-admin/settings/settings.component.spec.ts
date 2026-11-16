import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { User } from '@core/models';
import { PASSWORD_RULES_HINT } from '@utils/password-policy';
import { SettingsComponent } from './settings.component';

const USER_URL = `${environment.apiBaseUrl}${environment.apiPath}/users/7`;

function user(overrides: Partial<User> = {}): User {
  return {
    id: 7,
    email: 'jane@example.com',
    roles: ['ROLE_CLIENT_ADMIN'],
    firstName: 'Jane',
    lastName: 'Doe',
    client: { '@id': '/api/v1/clients/3', '@type': 'Client', id: 3, name: 'Acme GmbH', code: 'ACME', isActive: true, isArchived: false },
    ...overrides
  };
}

describe('SettingsComponent (customer admin)', () => {
  let fixture: ComponentFixture<SettingsComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;
  let auth: jasmine.SpyObj<AuthService>;

  /** Creates the page; call inside fakeAsync (the form controls register asynchronously). */
  function setup(currentUser: User | null = user()): void {
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['getCurrentUser', 'updateCurrentUser']);
    auth.getCurrentUser.and.returnValue(currentUser);

    TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: auth }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SettingsComponent);
    el = fixture.nativeElement;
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

  function hasButton(label: string): boolean {
    return Array.from(el.querySelectorAll('ui-button button')).some(b => b.textContent!.trim() === label);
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

  /** Error text shown under the form field with the given label, or null. */
  function fieldError(label: string): string | null {
    const field = Array.from(el.querySelectorAll('ui-form-field'))
      .find(f => f.querySelector('.ui-form-field__label')?.textContent?.trim() === label)!;
    return field.querySelector('.ui-form-field__error')?.textContent?.trim() ?? null;
  }

  function infoValues(): Record<string, string> {
    const values: Record<string, string> = {};
    el.querySelectorAll('.info-item').forEach(item => {
      values[item.querySelector('.info-label')!.textContent!.trim()] =
        item.querySelector('.info-value')!.textContent!.replace(/\s+/g, ' ').trim();
    });
    return values;
  }

  function fillPasswords(current: string, next: string, confirm = next): void {
    type('Enter current password', current);
    type('Enter new password', next);
    type('Confirm new password', confirm);
  }

  /** Opens the password form, submits valid values and returns the open request. */
  function submitPasswordChange(): TestRequest {
    click('Change Password');
    fillPasswords('OldSecret1', 'NewSecret1');
    click('Update Password');
    return httpMock.expectOne(USER_URL);
  }

  afterEach(() => httpMock.verify());

  describe('profile', () => {
    it('shows name, e-mail address, role and company of the signed-in user', fakeAsync(() => {
      setup();

      expect(infoValues()).toEqual({
        Name: 'Jane Doe',
        Email: 'jane@example.com',
        Role: 'Client Admin',
        Company: 'Acme GmbH'
      });
    }));

    for (const [roles, label] of [
      [['ROLE_ADMIN', 'ROLE_CLIENT_ADMIN'], 'Admin'],
      [['ROLE_CLIENT'], 'Client User'],
      [['ROLE_USER'], 'User'],
      [[], 'User']
    ] as Array<[string[], string]>) {
      it(`labels the roles [${roles.join(', ')}] as "${label}"`, fakeAsync(() => {
        setup(user({ roles }));

        expect(infoValues()['Role']).toBe(label);
      }));
    }

    it('omits the company for a user without one', fakeAsync(() => {
      setup(user({ client: undefined }));

      expect(Object.keys(infoValues())).toEqual(['Name', 'Email', 'Role']);
    }));

    it('shows a loading note instead of the settings when no user is known', fakeAsync(() => {
      setup(null);

      expect(el.textContent).toContain('Loading user settings...');
      expect(el.querySelector('.settings-card')).toBeNull();
    }));

    it('prefills the edit form and keeps the e-mail address read-only', fakeAsync(() => {
      setup();

      click('Edit');

      expect(inputValue('Enter first name')).toBe('Jane');
      expect(inputValue('Enter last name')).toBe('Doe');
      expect(inputValue('Enter email')).toBe('jane@example.com');
      expect(el.querySelector<HTMLInputElement>('input[placeholder="Enter email"]')!.disabled).toBeTrue();
    }));

    it('saves first and last name with a PATCH on the own user', fakeAsync(() => {
      setup();
      click('Edit');
      type('Enter first name', 'Janet');
      type('Enter last name', 'Dawson');

      click('Save Changes');

      const req = httpMock.expectOne(USER_URL);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ firstName: 'Janet', lastName: 'Dawson' });
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      req.flush({ id: 7, firstName: 'Janet', lastName: 'Dawson' });
    }));

    it('sends the profile PATCH as a merge patch, the only PATCH format the API accepts', fakeAsync(() => {
      pending('Likely defect: UserService sends PATCH with Content-Type application/ld+json (API Platform answers 415)');
      setup();
      click('Edit');

      click('Save Changes');

      const req = httpMock.expectOne(USER_URL);
      expect(req.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
      req.flush({ id: 7, firstName: 'Jane', lastName: 'Doe' });
    }));

    it('shows the saved name, leaves edit mode and updates the session user after a successful save', fakeAsync(() => {
      setup();
      click('Edit');
      type('Enter first name', 'Janet');
      click('Save Changes');

      httpMock.expectOne(USER_URL).flush({ id: 7, firstName: 'Janet', lastName: 'Doe' });
      render();

      expect(infoValues()['Name']).toBe('Janet Doe');
      expect(hasButton('Save Changes')).toBeFalse();
      expect(auth.updateCurrentUser).toHaveBeenCalledOnceWith(jasmine.objectContaining({ firstName: 'Janet' }));
    }));

    it('disables Save and Cancel while the save is in flight', fakeAsync(() => {
      setup();
      click('Edit');
      click('Save Changes');

      const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.form-actions ui-button button'));
      expect(buttons.map(b => b.textContent!.trim())).toEqual(['Cancel', 'Saving...']);
      expect(buttons.every(b => b.disabled)).toBeTrue();

      httpMock.expectOne(USER_URL).flush({ id: 7, firstName: 'Jane', lastName: 'Doe' });
    }));

    it('shows an error and stays in edit mode with the typed values when the save fails', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();
      click('Edit');
      type('Enter first name', 'Janet');
      click('Save Changes');

      httpMock.expectOne(USER_URL).flush({ detail: 'Server error' }, { status: 500, statusText: 'Server Error' });
      render();

      expect(el.querySelector('.form-error')!.textContent!.trim()).toBe('Failed to save profile. Please try again.');
      expect(inputValue('Enter first name')).toBe('Janet');
      expect(hasButton('Save Changes')).toBeTrue();
      expect(auth.updateCurrentUser).not.toHaveBeenCalled();
    }));

    it('discards the edits and the error on Cancel', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();
      click('Edit');
      type('Enter first name', 'Janet');
      click('Save Changes');
      httpMock.expectOne(USER_URL).flush(null, { status: 500, statusText: 'Server Error' });
      render();

      click('Cancel');

      expect(infoValues()['Name']).toBe('Jane Doe');
      click('Edit');
      expect(inputValue('Enter first name')).toBe('Jane');
      expect(el.querySelector('.form-error')).toBeNull();
    }));
  });

  describe('password change', () => {
    it('is collapsed until the user asks to change the password', fakeAsync(() => {
      setup();

      expect(el.querySelector('input[type="password"]')).toBeNull();

      click('Change Password');

      expect(el.querySelectorAll('input[type="password"]').length).toBe(3);
      expect(el.textContent).toContain(PASSWORD_RULES_HINT);
    }));

    it('asks for the current password before anything is sent', fakeAsync(() => {
      setup();
      click('Change Password');
      fillPasswords('', 'NewSecret1');

      click('Update Password');

      expect(fieldError('Current Password')).toBe('Please enter your current password.');
      httpMock.expectNone(USER_URL);
    }));

    it('explains a new password that is too short before anything is sent', fakeAsync(() => {
      setup();
      click('Change Password');
      fillPasswords('OldSecret1', 'Ab1');

      click('Update Password');

      expect(fieldError('New Password')).toBe('The password must be at least 8 characters long.');
      httpMock.expectNone(USER_URL);
    }));

    it('explains a new password without the required character classes before anything is sent', fakeAsync(() => {
      setup();
      click('Change Password');
      fillPasswords('OldSecret1', 'recouser123!');

      click('Update Password');

      expect(fieldError('New Password')).toBe('The password must contain an uppercase letter, a lowercase letter and a number.');
      httpMock.expectNone(USER_URL);
    }));

    it('rejects a confirmation that differs from the new password', fakeAsync(() => {
      setup();
      click('Change Password');
      fillPasswords('OldSecret1', 'NewSecret1', 'NewSecret2');

      click('Update Password');

      expect(fieldError('Confirm Password')).toBe('The passwords do not match.');
      httpMock.expectNone(USER_URL);
    }));

    it('clears the field errors when the user types again', fakeAsync(() => {
      setup();
      click('Change Password');
      click('Update Password');
      expect(fieldError('Current Password')).not.toBeNull();

      type('Enter current password', 'OldSecret1');

      expect(fieldError('Current Password')).toBeNull();
    }));

    it('sends the current password and the new one as plainPassword in a PATCH on the own user', fakeAsync(() => {
      setup();

      const req = submitPasswordChange();

      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ currentPassword: 'OldSecret1', plainPassword: 'NewSecret1' });
      req.flush({ id: 7 });
    }));

    it('disables the button while the change is in flight', fakeAsync(() => {
      setup();

      const req = submitPasswordChange();

      const button = el.querySelector<HTMLButtonElement>('.form-actions ui-button button')!;
      expect(button.textContent!.trim()).toBe('Updating...');
      expect(button.disabled).toBeTrue();
      req.flush({ id: 7 });
    }));

    it('closes and empties the form after a successful change', fakeAsync(() => {
      setup();

      submitPasswordChange().flush({ id: 7 });
      render();

      expect(el.querySelector('input[type="password"]')).toBeNull();
      click('Change Password');
      expect(inputValue('Enter current password')).toBe('');
      expect(inputValue('Enter new password')).toBe('');
      expect(inputValue('Confirm new password')).toBe('');
    }));

    it('shows a 422 violation of the new password next to the new password field', fakeAsync(() => {
      setup();

      submitPasswordChange().flush(
        {
          detail: 'plainPassword: The password must contain an uppercase letter, a lowercase letter and a number.',
          violations: [{ propertyPath: 'plainPassword', message: 'The password must contain an uppercase letter, a lowercase letter and a number.' }]
        },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      render();

      expect(fieldError('New Password')).toBe('The password must contain an uppercase letter, a lowercase letter and a number.');
      expect(fieldError('Current Password')).toBeNull();
      expect(inputValue('Enter new password')).toBe('NewSecret1');
    }));

    it('shows a 422 violation of the current password next to the current password field', fakeAsync(() => {
      setup();

      submitPasswordChange().flush(
        { violations: [{ propertyPath: 'currentPassword', message: 'The current password is incorrect.' }] },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      render();

      expect(fieldError('Current Password')).toBe('The current password is incorrect.');
      expect(fieldError('New Password')).toBeNull();
    }));

    it('attributes a 422 that only mentions the current password in its detail to that field', fakeAsync(() => {
      setup();

      submitPasswordChange().flush(
        { detail: 'The current password is required to set a new one.' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      render();

      expect(fieldError('Current Password')).toBe('The current password is required to set a new one.');
    }));

    it('reports a wrong current password on a 403', fakeAsync(() => {
      setup();

      submitPasswordChange().flush({ detail: 'Access Denied.' }, { status: 403, statusText: 'Forbidden' });
      render();

      expect(fieldError('Current Password')).toBe('The current password is incorrect.');
    }));

    it('shows a generic error and re-enables the button when the server fails', fakeAsync(() => {
      setup();

      submitPasswordChange().flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(fieldError('New Password')).toBe('Could not change the password. Please try again.');
      expect(el.querySelector<HTMLButtonElement>('.form-actions ui-button button')!.disabled).toBeFalse();
    }));

    it('empties the form when the user cancels the change', fakeAsync(() => {
      setup();
      click('Change Password');
      fillPasswords('OldSecret1', 'short');
      click('Update Password');

      click('Cancel');
      click('Change Password');

      expect(inputValue('Enter current password')).toBe('');
      expect(fieldError('New Password')).toBeNull();
    }));
  });
});
