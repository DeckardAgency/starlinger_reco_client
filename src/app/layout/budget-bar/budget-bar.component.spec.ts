import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BudgetBarComponent } from './budget-bar.component';
import { Budget, BudgetService } from '@core/services/budget.service';

describe('BudgetBarComponent', () => {
  let fixture: ComponentFixture<BudgetBarComponent>;
  const budget = signal<Budget | null>(null);

  function render(value: Budget | null): HTMLElement {
    budget.set(value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  /** Label and value of every figure, with plain spaces. */
  function stats(host: HTMLElement): Record<string, string> {
    const result: Record<string, string> = {};
    host.querySelectorAll('.budget-bar__stat').forEach(stat => {
      const label = stat.querySelector('.budget-bar__label')!.textContent!.trim();
      result[label] = stat.querySelector('.budget-bar__value')!.textContent!.trim().replace(/[  ]/g, ' ');
    });
    return result;
  }

  beforeEach(() => {
    budget.set(null);
    TestBed.configureTestingModule({
      imports: [BudgetBarComponent],
      providers: [{ provide: BudgetService, useValue: { budget } }]
    });
    fixture = TestBed.createComponent(BudgetBarComponent);
  });

  it('renders nothing without a purchase limit', () => {
    const host = render(null);
    expect(host.querySelector('.budget-bar')).toBeNull();
    expect(host.textContent!.trim()).toBe('');
  });

  it('shows limit, open payments and the remaining amount', () => {
    const host = render({ limit: 1000, open: 250.5, remaining: 749.5 });

    expect(stats(host)).toEqual({
      'Your purchase limit': '1.000,00 €',
      'Open payments': '250,50 €',
      'Remaining purchase limit': '749,50 €'
    });
    expect(host.querySelector('.budget-bar--exceeded')).toBeNull();
    expect(host.querySelector('.budget-bar__customer')).toBeNull();
  });

  it('exposes the used share as a progress bar', () => {
    const host = render({ limit: 1000, open: 250.5, remaining: 749.5 });
    const progress = host.querySelector('[role="progressbar"]')!;

    expect(progress.getAttribute('aria-valuenow')).toBe('25');
    expect((host.querySelector('.budget-bar__fill') as HTMLElement).style.width).toBe('25%');
  });

  it('shows by how much the limit is exceeded and caps the bar at 100%', () => {
    const host = render({ limit: 1000, open: 1300, remaining: 0 });

    expect(stats(host)['Exceeded by']).toBe('300,00 €');
    expect(stats(host)['Remaining purchase limit']).toBeUndefined();
    expect(host.querySelector('.budget-bar--exceeded')).not.toBeNull();
    expect(host.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('100');
  });

  it('marks a fully used limit as exceeded while showing zero remaining', () => {
    const host = render({ limit: 1000, open: 1000, remaining: 0 });

    expect(stats(host)['Remaining purchase limit']).toBe('0,00 €');
    expect(host.querySelector('.budget-bar--exceeded')).not.toBeNull();
  });

  it('names the customer an agent is ordering for', () => {
    const host = render({ limit: 500, open: 0, remaining: 500, customerName: 'Customer 21' });
    expect(host.querySelector('.budget-bar__customer')!.textContent).toContain('Budget of Customer 21');
  });

  it('appears and disappears with the budget', () => {
    expect(render({ limit: 500, open: 0, remaining: 500 }).querySelector('.budget-bar')).not.toBeNull();
    expect(render(null).querySelector('.budget-bar')).toBeNull();
  });
});
