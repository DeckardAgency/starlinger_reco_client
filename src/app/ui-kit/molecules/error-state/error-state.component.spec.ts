import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ErrorStateComponent } from './error-state.component';

describe('ErrorStateComponent', () => {
  let fixture: ComponentFixture<ErrorStateComponent>;
  let el: HTMLElement;

  function setup(inputs: Record<string, unknown> = {}): void {
    fixture = TestBed.createComponent(ErrorStateComponent);
    el = fixture.nativeElement;
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const text = (selector: string): string | undefined => el.querySelector(selector)?.textContent?.trim();

  it('announces a default message with a retry button', () => {
    setup();

    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(text('.ui-empty-state__title')).toBe('Could not load the data');
    expect(text('.ui-empty-state__description')).toBe('Please try again.');
    expect(text('.ui-empty-state__action')).toBe('Retry');
  });

  it('shows the given title, description and button label', () => {
    setup({ title: 'Could not load your orders', description: 'The server did not answer.', retryLabel: 'Try again' });

    expect(text('.ui-empty-state__title')).toBe('Could not load your orders');
    expect(text('.ui-empty-state__description')).toBe('The server did not answer.');
    expect(text('.ui-empty-state__action')).toBe('Try again');
  });

  it('emits retry when the button is clicked', () => {
    setup();
    const retry = jasmine.createSpy('retry');
    fixture.componentInstance.retry.subscribe(retry);

    el.querySelector<HTMLButtonElement>('.ui-empty-state__action')!.click();

    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('offers no retry when it is switched off', () => {
    setup({ showRetry: false });

    expect(el.querySelector('.ui-empty-state__action')).toBeNull();
  });
});
