import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ToastComponent } from './toast.component';

describe('ToastComponent', () => {
  let fixture: ComponentFixture<ToastComponent>;
  let el: HTMLElement;
  let closed: jasmine.Spy;
  let actionClick: jasmine.Spy;

  function setup(inputs: Record<string, unknown> = {}): void {
    TestBed.configureTestingModule({
      imports: [ToastComponent],
      providers: [provideNoopAnimations()]
    });
    fixture = TestBed.createComponent(ToastComponent);
    el = fixture.nativeElement;
    closed = jasmine.createSpy('closed');
    actionClick = jasmine.createSpy('actionClick');
    fixture.componentInstance.closed.subscribe(closed);
    fixture.componentInstance.actionClick.subscribe(actionClick);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  it('renders the title and the message as an alert', fakeAsync(() => {
    setup({ title: 'Order placed', message: 'We sent you a confirmation.', duration: 0 });

    const toast = el.querySelector('.ui-toast')!;
    expect(toast.getAttribute('role')).toBe('alert');
    expect(toast.querySelector('.ui-toast__title')!.textContent!.trim()).toBe('Order placed');
    expect(toast.querySelector('.ui-toast__message')!.textContent!.trim()).toBe('We sent you a confirmation.');
  }));

  for (const type of ['success', 'error', 'warning', 'info']) {
    it(`marks a ${type} toast with its kind and shows one icon`, fakeAsync(() => {
      setup({ type, message: 'Message', duration: 0 });

      expect(el.querySelector('.ui-toast')!.classList).toContain(`ui-toast--${type}`);
      expect(el.querySelectorAll('.ui-toast__icon svg').length).toBe(1);
    }));
  }

  it('hides the icon, the close button and empty texts when asked to', fakeAsync(() => {
    setup({ message: 'Message', showIcon: false, showClose: false, duration: 0 });

    expect(el.querySelector('.ui-toast__icon')).toBeNull();
    expect(el.querySelector('.ui-toast__close')).toBeNull();
    expect(el.querySelector('.ui-toast__title')).toBeNull();
    expect(el.querySelector('.ui-toast__action-btn')).toBeNull();
  }));

  it('renders nothing while it is not visible', fakeAsync(() => {
    setup({ message: 'Message', visible: false, duration: 0 });

    expect(el.querySelector('.ui-toast')).toBeNull();
  }));

  it('emits closed when the close button is clicked', fakeAsync(() => {
    setup({ message: 'Message', duration: 0 });

    el.querySelector<HTMLButtonElement>('.ui-toast__close')!.click();

    expect(closed).toHaveBeenCalledTimes(1);
  }));

  it('emits closed by itself after the default five seconds', fakeAsync(() => {
    setup({ message: 'Message' });

    tick(4999);
    expect(closed).not.toHaveBeenCalled();

    tick(1);
    expect(closed).toHaveBeenCalledTimes(1);
  }));

  it('emits closed after a custom duration', fakeAsync(() => {
    setup({ message: 'Message', duration: 1200 });

    tick(1199);
    expect(closed).not.toHaveBeenCalled();

    tick(1);
    expect(closed).toHaveBeenCalledTimes(1);
  }));

  it('never closes by itself with a duration of 0', fakeAsync(() => {
    setup({ message: 'Message', duration: 0 });

    tick(60000);

    expect(closed).not.toHaveBeenCalled();
  }));

  it('does not emit closed a second time when the timer would have fired after a manual close', fakeAsync(() => {
    setup({ message: 'Message', duration: 1000 });

    el.querySelector<HTMLButtonElement>('.ui-toast__close')!.click();
    tick(5000);

    expect(closed).toHaveBeenCalledTimes(1);
  }));

  it('emits the action and then closes when the action button is clicked', fakeAsync(() => {
    setup({ message: 'Item removed', actionLabel: 'Undo', duration: 0 });
    const action = el.querySelector<HTMLButtonElement>('.ui-toast__action-btn')!;
    expect(action.textContent!.trim()).toBe('Undo');

    action.click();

    expect(actionClick).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);
  }));

  it('cancels its timer when it is destroyed', fakeAsync(() => {
    setup({ message: 'Message', duration: 1000 });

    fixture.destroy();
    tick(1000);

    expect(closed).not.toHaveBeenCalled();
  }));
});
