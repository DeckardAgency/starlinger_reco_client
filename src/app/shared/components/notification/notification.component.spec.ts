import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { NotificationComponent } from './notification.component';
import { NotificationService } from '@services/notification.service';

describe('NotificationComponent', () => {
  let fixture: ComponentFixture<NotificationComponent>;
  let el: HTMLElement;
  let notifications: NotificationService;

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [NotificationComponent],
      providers: [provideNoopAnimations()]
    });
    notifications = TestBed.inject(NotificationService);
    fixture = TestBed.createComponent(NotificationComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  /** Renders and completes pending leave animations. */
  function render(): void {
    fixture.detectChanges();
    tick();
  }

  function toasts(): HTMLElement[] {
    return Array.from(el.querySelectorAll<HTMLElement>('.notification'));
  }

  function messages(): string[] {
    return toasts().map(toast => toast.querySelector('.notification__message')!.textContent!.trim());
  }

  it('renders nothing while there are no notifications', fakeAsync(() => {
    setup();

    expect(toasts().length).toBe(0);
  }));

  it('renders one toast per notification, in the order raised, with its message', fakeAsync(() => {
    setup();

    notifications.success('Order placed');
    notifications.error('Payment failed');
    render();

    expect(messages()).toEqual(['Order placed', 'Payment failed']);
    flush();
  }));

  for (const kind of ['success', 'error', 'info', 'warning'] as const) {
    it(`marks a ${kind} notification with its kind and icon`, fakeAsync(() => {
      setup();

      notifications[kind](`A ${kind} message`);
      render();

      const [toast] = toasts();
      expect(toast.classList).toContain(`notification--${kind}`);
      expect(toast.querySelector('.notification__icon')!.classList).toContain(`notification__icon--${kind}`);
      expect(toast.querySelectorAll('.notification__icon svg').length).toBe(1);
      flush();
    }));
  }

  it('removes a toast when its close button is clicked and keeps the others', fakeAsync(() => {
    setup();
    notifications.info('First');
    notifications.info('Second');
    render();

    toasts()[0].querySelector<HTMLButtonElement>('.notification__close')!.click();
    render();

    expect(messages()).toEqual(['Second']);
    flush();
  }));

  it('removes a toast automatically after its own duration', fakeAsync(() => {
    setup();
    notifications.success('Short', 1000);
    notifications.success('Long', 2500);
    render();

    tick(999);
    render();
    expect(messages()).toEqual(['Short', 'Long']);

    tick(1);
    render();
    expect(messages()).toEqual(['Long']);

    tick(1500);
    render();
    expect(messages()).toEqual([]);
  }));

  it('applies the default durations: 3 s for success and info, 4 s for warnings, 5 s for errors', fakeAsync(() => {
    setup();
    notifications.success('success');
    notifications.info('info');
    notifications.warning('warning');
    notifications.error('error');
    render();

    tick(2999);
    render();
    expect(messages()).toEqual(['success', 'info', 'warning', 'error']);

    tick(1);
    render();
    expect(messages()).toEqual(['warning', 'error']);

    tick(1000);
    render();
    expect(messages()).toEqual(['error']);

    tick(1000);
    render();
    expect(messages()).toEqual([]);
  }));

  it('does not fail when the timer of a manually dismissed toast fires later', fakeAsync(() => {
    setup();
    notifications.success('Dismissed early', 1000);
    notifications.success('Still here', 5000);
    render();

    toasts()[0].querySelector<HTMLButtonElement>('.notification__close')!.click();
    render();
    tick(1000);
    render();

    expect(messages()).toEqual(['Still here']);
    flush();
  }));

  it('stops listening once it is destroyed', fakeAsync(() => {
    setup();
    fixture.destroy();

    notifications.success('Late');
    flush();

    expect(toasts().length).toBe(0);
  }));
});
