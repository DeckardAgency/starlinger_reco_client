import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '@env/environment';
import { LoggerService } from './logger.service';

const TIMESTAMP = '\\[\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z\\]';

/** Matches "[<ISO timestamp>] [<LEVEL>] <text>" exactly. */
function line(level: string, text: string): jasmine.AsymmetricMatcher<string> {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return jasmine.stringMatching(new RegExp(`^${TIMESTAMP} \\[${level}\\] ${escaped}$`));
}

describe('LoggerService', () => {
  const env = environment as { production: boolean };
  const originalProduction = env.production;

  let logSpy: jasmine.Spy;
  let infoSpy: jasmine.Spy;
  let warnSpy: jasmine.Spy;
  let errorSpy: jasmine.Spy;

  /** Creates the service for the given build flavour; the level is fixed at construction. */
  function setup(production: boolean): LoggerService {
    env.production = production;
    TestBed.configureTestingModule({});
    return TestBed.inject(LoggerService);
  }

  beforeEach(() => {
    logSpy = spyOn(console, 'log');
    infoSpy = spyOn(console, 'info');
    warnSpy = spyOn(console, 'warn');
    errorSpy = spyOn(console, 'error');
  });

  afterEach(() => {
    env.production = originalProduction;
  });

  describe('in a development build', () => {
    it('writes debug messages to console.log with timestamp, level and arguments', () => {
      const logger = setup(false);

      logger.debug('Loaded', { id: 1 }, 'extra');

      expect(logSpy).toHaveBeenCalledOnceWith(line('DEBUG', 'Loaded'), { id: 1 }, 'extra');
    });

    it('writes info messages to console.info', () => {
      const logger = setup(false);

      logger.info('Started', 42);

      expect(infoSpy).toHaveBeenCalledOnceWith(line('INFO', 'Started'), 42);
    });

    it('writes warnings to console.warn', () => {
      const logger = setup(false);

      logger.warn('Slow response');

      expect(warnSpy).toHaveBeenCalledOnceWith(line('WARN', 'Slow response'));
    });

    it('writes errors to console.error with the error object and further arguments', () => {
      const logger = setup(false);
      const cause = new Error('boom');

      logger.error('Save failed', cause, 'order 7');

      expect(errorSpy).toHaveBeenCalledOnceWith(line('ERROR', 'Save failed'), cause, 'order 7');
    });

    it('writes an error message without an error object on its own', () => {
      const logger = setup(false);

      logger.error('Save failed');

      expect(errorSpy).toHaveBeenCalledOnceWith(line('ERROR', 'Save failed'));
    });

    it('sends each level only to its own console method', () => {
      const logger = setup(false);

      logger.warn('Only a warning');

      expect(logSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  describe('in a production build', () => {
    it('drops debug and info messages', () => {
      const logger = setup(true);

      logger.debug('Loaded', { id: 1 });
      logger.info('Started');

      expect(logSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
    });

    it('still writes warnings and errors', () => {
      const logger = setup(true);

      logger.warn('Slow response');
      logger.error('Save failed', 'cause');

      expect(warnSpy).toHaveBeenCalledOnceWith(line('WARN', 'Slow response'));
      expect(errorSpy).toHaveBeenCalledOnceWith(line('ERROR', 'Save failed'), 'cause');
    });
  });

  describe('HTTP errors', () => {
    it('reduces an HTTP error to status and path, without the response body or the query string', () => {
      const logger = setup(false);
      const httpError = new HttpErrorResponse({
        status: 422,
        statusText: 'Unprocessable Entity',
        url: 'https://shop.example/api/v1/users?email=ann%40example.com',
        error: { detail: 'email ann@example.com is already used' },
      });

      logger.error('Request failed', httpError);

      expect(errorSpy).toHaveBeenCalledOnceWith(
        line('ERROR', 'Request failed'),
        'HTTP 422 Unprocessable Entity https://shop.example/api/v1/users'
      );
    });

    it('reduces HTTP errors passed as further arguments or to other levels as well', () => {
      const logger = setup(false);
      const httpError = new HttpErrorResponse({ status: 500, statusText: 'Server Error', url: '/api/v1/orders?page=2' });

      logger.error('Request failed', 'context', httpError);
      logger.warn('Retrying', httpError);

      expect(errorSpy).toHaveBeenCalledOnceWith(line('ERROR', 'Request failed'), 'context', 'HTTP 500 Server Error /api/v1/orders');
      expect(warnSpy).toHaveBeenCalledOnceWith(line('WARN', 'Retrying'), 'HTTP 500 Server Error /api/v1/orders');
    });

    it('logs an HTTP error without a URL as status only', () => {
      const logger = setup(false);
      const httpError = new HttpErrorResponse({ status: 0, statusText: 'Unknown Error' });

      logger.error('Request failed', httpError);

      expect(errorSpy).toHaveBeenCalledOnceWith(line('ERROR', 'Request failed'), 'HTTP 0 Unknown Error');
    });
  });

  describe('scoped logger', () => {
    it('prefixes every message with the scope and keeps the level and arguments', () => {
      const scoped = setup(false).createLogger('Checkout');
      const cause = new Error('boom');

      scoped.debug('step', 1);
      scoped.info('ready');
      scoped.warn('slow', 'detail');
      scoped.error('failed', cause, 'order 7');

      expect(logSpy).toHaveBeenCalledOnceWith(line('DEBUG', '[Checkout] step'), 1);
      expect(infoSpy).toHaveBeenCalledOnceWith(line('INFO', '[Checkout] ready'));
      expect(warnSpy).toHaveBeenCalledOnceWith(line('WARN', '[Checkout] slow'), 'detail');
      expect(errorSpy).toHaveBeenCalledOnceWith(line('ERROR', '[Checkout] failed'), cause, 'order 7');
    });

    it('follows the level filter of the build', () => {
      const scoped = setup(true).createLogger('Checkout');

      scoped.debug('step');
      scoped.info('ready');
      scoped.warn('slow');

      expect(logSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledOnceWith(line('WARN', '[Checkout] slow'));
    });

    it('reduces HTTP errors like the root logger', () => {
      const scoped = setup(false).createLogger('Orders');
      const httpError = new HttpErrorResponse({ status: 404, statusText: 'Not Found', url: '/api/v1/orders/9?x=1' });

      scoped.error('Load failed', httpError);

      expect(errorSpy).toHaveBeenCalledOnceWith(line('ERROR', '[Orders] Load failed'), 'HTTP 404 Not Found /api/v1/orders/9');
    });
  });
});
