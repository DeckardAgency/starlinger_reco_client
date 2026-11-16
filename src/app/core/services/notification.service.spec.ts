import { TestBed } from '@angular/core/testing';
import { Notification, NotificationService } from './notification.service';

describe('NotificationService', () => {
  let service: NotificationService;
  let received: Notification[];

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(NotificationService);
    received = [];
    service.notifications$.subscribe(n => received.push(n));
  });

  it('emits a success notification that stays 3 seconds by default', () => {
    service.success('Saved');

    expect(received).toEqual([{ message: 'Saved', type: 'success', duration: 3000 }]);
  });

  it('emits an error notification that stays 5 seconds by default', () => {
    service.error('Failed');

    expect(received).toEqual([{ message: 'Failed', type: 'error', duration: 5000 }]);
  });

  it('emits an info notification that stays 3 seconds by default', () => {
    service.info('Heads up');

    expect(received).toEqual([{ message: 'Heads up', type: 'info', duration: 3000 }]);
  });

  it('emits a warning notification that stays 4 seconds by default', () => {
    service.warning('Careful');

    expect(received).toEqual([{ message: 'Careful', type: 'warning', duration: 4000 }]);
  });

  it('uses the duration the caller passes for every kind', () => {
    service.success('a', 100);
    service.error('b', 200);
    service.info('c', 300);
    service.warning('d', 0);

    expect(received.map(n => [n.type, n.duration])).toEqual([
      ['success', 100],
      ['error', 200],
      ['info', 300],
      ['warning', 0],
    ]);
  });

  it('delivers notifications in the order they are raised to every subscriber', () => {
    const second: Notification[] = [];
    service.notifications$.subscribe(n => second.push(n));

    service.info('first');
    service.error('second');

    expect(received.map(n => n.message)).toEqual(['first', 'second']);
    expect(second).toEqual(received);
  });

  it('does not replay earlier notifications to a late subscriber', () => {
    service.success('already shown');
    const late: Notification[] = [];

    service.notifications$.subscribe(n => late.push(n));

    expect(late).toEqual([]);
  });
});
