import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NotFoundComponent } from './not-found.component';
import { LoggerService } from '@services/logger.service';

describe('NotFoundComponent', () => {
  function setup() {
    TestBed.configureTestingModule({
      imports: [NotFoundComponent],
      providers: [
        provideRouter([]),
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) }
      ]
    });
    const fixture = TestBed.createComponent(NotFoundComponent);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('tells the visitor that the page was not found', () => {
    const { el } = setup();

    expect(el.querySelector('.not-found__code')!.textContent!.trim()).toBe('404');
    expect(el.querySelector('.not-found__title')!.textContent!.trim()).toBe('Page not found');
  });

  it('returns to the customer dashboard from the button', () => {
    const { el } = setup();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const button = el.querySelector<HTMLButtonElement>('.not-found__btn')!;
    expect(button.textContent!.trim()).toBe('Back to Dashboard');

    button.click();

    expect(navigate).toHaveBeenCalledOnceWith(['/customer/dashboard']);
  });
});
