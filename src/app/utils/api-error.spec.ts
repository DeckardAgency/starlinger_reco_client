import { HttpErrorResponse } from '@angular/common/http';
import { apiErrorMessage } from './api-error';

describe('apiErrorMessage', () => {
  it('returns the reason the API gives for a rejected request', () => {
    const error = new HttpErrorResponse({ status: 422, error: { detail: 'The active user limit is reached.' } });

    expect(apiErrorMessage(error, 'Could not save.')).toBe('The active user limit is reached.');
  });

  it('prefers the validation messages of a 422 over its detail', () => {
    const error = new HttpErrorResponse({
      status: 422,
      error: {
        detail: 'email: This e-mail address is already in use.\nfirstName: This value should not be blank.',
        violations: [
          { propertyPath: 'email', message: 'This e-mail address is already in use.' },
          { propertyPath: 'firstName', message: 'This value should not be blank.' }
        ]
      }
    });

    expect(apiErrorMessage(error, 'Could not save.'))
      .toBe('This e-mail address is already in use. This value should not be blank.');
  });

  it('returns the fallback for server errors, whatever their body says', () => {
    const error = new HttpErrorResponse({ status: 500, error: { detail: 'SQLSTATE[HY000]' } });

    expect(apiErrorMessage(error, 'Could not save.')).toBe('Could not save.');
  });

  it('returns the fallback for a network failure, a blank detail and a plain error', () => {
    expect(apiErrorMessage(new HttpErrorResponse({ status: 0 }), 'Could not save.')).toBe('Could not save.');
    expect(apiErrorMessage(new HttpErrorResponse({ status: 400, error: { detail: '  ' } }), 'Could not save.')).toBe('Could not save.');
    expect(apiErrorMessage(new Error('boom'), 'Could not save.')).toBe('Could not save.');
    expect(apiErrorMessage(null, 'Could not save.')).toBe('Could not save.');
  });
});
