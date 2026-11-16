import { TestBed } from '@angular/core/testing';
import { AlertEvent, AlertService } from './alert.service';

describe('AlertService', () => {
  let service: AlertService;
  let events: (AlertEvent | null)[];

  /** The last alert that was shown. */
  function shown(): AlertEvent {
    const last = events[events.length - 1];
    if (!last) {
      throw new Error('No alert is shown');
    }
    return last;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(AlertService);
    events = [];
    service.alert$.subscribe(event => events.push(event));
  });

  describe('show', () => {
    it('shows an info alert with a close button and a single OK button by default', () => {
      void service.show({ message: 'Hello' });

      expect(shown().config).toEqual({
        message: 'Hello',
        type: 'info',
        showCloseButton: true,
        buttons: [{ text: 'OK', type: 'primary', value: true }],
      });
    });

    it('lets the caller override the defaults', () => {
      void service.show({
        title: 'Custom',
        message: 'Hello',
        type: 'warning',
        showCloseButton: false,
        buttons: [{ text: 'Got it', value: 'ack' }],
      });

      expect(shown().config).toEqual({
        title: 'Custom',
        message: 'Hello',
        type: 'warning',
        showCloseButton: false,
        buttons: [{ text: 'Got it', value: 'ack' }],
      });
    });

    it('resolves with the value the dialog reports', async () => {
      const answer = service.show({ message: 'Hello', buttons: [{ text: 'Got it', value: 'ack' }] });

      shown().resolve('ack');

      await expectAsync(answer).toBeResolvedTo('ack');
    });
  });

  describe('message alerts', () => {
    it('shows a success alert titled "Success" by default', () => {
      void service.success('Order placed');

      expect(shown().config).toEqual(jasmine.objectContaining({
        title: 'Success',
        message: 'Order placed',
        type: 'success',
        buttons: [{ text: 'OK', type: 'primary', value: true }],
      }));
    });

    it('shows an error alert titled "Error" by default', () => {
      void service.error('Could not save');

      expect(shown().config).toEqual(jasmine.objectContaining({ title: 'Error', message: 'Could not save', type: 'error' }));
    });

    it('shows a warning alert titled "Warning" by default', () => {
      void service.warning('Low stock');

      expect(shown().config).toEqual(jasmine.objectContaining({ title: 'Warning', message: 'Low stock', type: 'warning' }));
    });

    it('shows an info alert titled "Information" by default', () => {
      void service.info('Maintenance tonight');

      expect(shown().config).toEqual(jasmine.objectContaining({ title: 'Information', message: 'Maintenance tonight', type: 'info' }));
    });

    it('uses the title the caller passes', () => {
      void service.success('m', 'Saved');
      expect(shown().config.title).toBe('Saved');

      void service.error('m', 'Oops');
      expect(shown().config.title).toBe('Oops');

      void service.warning('m', 'Attention');
      expect(shown().config.title).toBe('Attention');

      void service.info('m', 'Note');
      expect(shown().config.title).toBe('Note');
    });
  });

  describe('confirm', () => {
    it('shows a confirm dialog with a Cancel button answering false and a Confirm button answering true', () => {
      void service.confirm('Delete order "A-1"?', 'Delete');

      expect(shown().config).toEqual(jasmine.objectContaining({
        title: 'Delete',
        message: 'Delete order "A-1"?',
        type: 'confirm',
        buttons: [
          { text: 'Cancel', type: 'secondary', value: false },
          { text: 'Confirm', type: 'primary', value: true },
        ],
      }));
    });

    it('is titled "Confirm" by default', () => {
      void service.confirm('Sure?');

      expect(shown().config.title).toBe('Confirm');
    });

    it('resolves true when confirmed and false when cancelled', async () => {
      const confirmed = service.confirm('Sure?');
      shown().resolve(true);
      const cancelled = service.confirm('Sure?');
      shown().resolve(false);

      await expectAsync(confirmed).toBeResolvedTo(true);
      await expectAsync(cancelled).toBeResolvedTo(false);
    });
  });

  describe('prompt', () => {
    it('shows a prompt dialog with the placeholder and a Cancel button answering null', () => {
      void service.prompt('Reason for cancellation', 'Cancel order', 'Type a reason');

      expect(shown().config).toEqual(jasmine.objectContaining({
        title: 'Cancel order',
        message: 'Reason for cancellation',
        type: 'prompt',
        inputPlaceholder: 'Type a reason',
      }));
      expect(shown().config.buttons?.map(b => b.text)).toEqual(['Cancel', 'Confirm']);
      expect(shown().config.buttons?.[0].value).toBeNull();
    });

    it('is titled "Input Required" with an empty placeholder by default', () => {
      void service.prompt('Name');

      expect(shown().config.title).toBe('Input Required');
      expect(shown().config.inputPlaceholder).toBe('');
    });

    it('resolves with the entered text, or null when cancelled', async () => {
      const entered = service.prompt('Name');
      shown().resolve('Ann');
      const cancelled = service.prompt('Name');
      shown().resolve(null);

      await expectAsync(entered).toBeResolvedTo('Ann');
      await expectAsync(cancelled).toBeResolvedTo(null);
    });
  });

  describe('close', () => {
    it('tells the dialog host to close the current alert', () => {
      void service.info('Hello');

      service.close();

      expect(events.length).toBe(2);
      expect(events[1]).toBeNull();
    });
  });
});
