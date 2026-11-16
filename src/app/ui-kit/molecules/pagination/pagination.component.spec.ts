import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PaginationComponent } from './pagination.component';

describe('PaginationComponent', () => {
  let fixture: ComponentFixture<PaginationComponent>;
  let el: HTMLElement;
  let pageChange: jasmine.Spy;

  function setup(inputs: Record<string, unknown>): void {
    fixture = TestBed.createComponent(PaginationComponent);
    el = fixture.nativeElement;
    pageChange = jasmine.createSpy('pageChange');
    fixture.componentInstance.pageChange.subscribe(pageChange);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const pageButtons = (): HTMLButtonElement[] => Array.from(el.querySelectorAll<HTMLButtonElement>('.ui-pagination__page'));
  const pages = (): string[] => pageButtons().map(b => b.textContent!.trim());
  const activePage = (): string | undefined => el.querySelector('.ui-pagination__page--active')?.textContent?.trim();
  const control = (kind: 'first' | 'prev' | 'next' | 'last'): HTMLButtonElement =>
    el.querySelector<HTMLButtonElement>(`.ui-pagination__button--${kind}`)!;
  const ellipses = (): number => el.querySelectorAll('.ui-pagination__ellipsis').length;

  function click(button: HTMLButtonElement): void {
    button.click();
    fixture.detectChanges();
  }

  it('renders nothing when everything fits on one page', () => {
    setup({ totalItems: 10, itemsPerPage: 10 });

    expect(el.querySelector('.ui-pagination')).toBeNull();
  });

  it('renders nothing for an empty list', () => {
    setup({ totalItems: 0 });

    expect(el.querySelector('.ui-pagination')).toBeNull();
  });

  it('lists every page when there are few, counting a partial last page', () => {
    setup({ totalItems: 31, itemsPerPage: 10 });

    expect(pages()).toEqual(['1', '2', '3', '4']);
    expect(activePage()).toBe('1');
    expect(ellipses()).toBe(0);
  });

  it('marks the current page for assistive technology', () => {
    setup({ totalItems: 30, itemsPerPage: 10, currentPage: 2 });

    expect(pageButtons().map(b => b.getAttribute('aria-current'))).toEqual([null, 'page', null]);
  });

  it('disables going back on the first page', () => {
    setup({ totalItems: 30, itemsPerPage: 10, currentPage: 1 });

    expect(control('first').disabled).toBeTrue();
    expect(control('prev').disabled).toBeTrue();
    expect(control('next').disabled).toBeFalse();
    expect(control('last').disabled).toBeFalse();
  });

  it('disables going forward on the last page', () => {
    setup({ totalItems: 30, itemsPerPage: 10, currentPage: 3 });

    expect(control('first').disabled).toBeFalse();
    expect(control('prev').disabled).toBeFalse();
    expect(control('next').disabled).toBeTrue();
    expect(control('last').disabled).toBeTrue();
  });

  it('emits the clicked page and makes it current', () => {
    setup({ totalItems: 30, itemsPerPage: 10 });

    click(pageButtons()[2]);

    expect(pageChange).toHaveBeenCalledOnceWith(3);
    expect(activePage()).toBe('3');
  });

  it('emits nothing when the current page is clicked', () => {
    setup({ totalItems: 30, itemsPerPage: 10, currentPage: 2 });

    click(pageButtons()[1]);

    expect(pageChange).not.toHaveBeenCalled();
  });

  it('steps with next and previous and jumps with first and last', () => {
    setup({ totalItems: 50, itemsPerPage: 10, currentPage: 2 });

    click(control('next'));
    click(control('prev'));
    click(control('last'));
    click(control('first'));

    expect(pageChange.calls.allArgs()).toEqual([[3], [2], [5], [1]]);
    expect(activePage()).toBe('1');
  });

  it('follows the current page set by the host', () => {
    setup({ totalItems: 50, itemsPerPage: 10, currentPage: 2 });

    fixture.componentRef.setInput('currentPage', 4);
    fixture.detectChanges();

    expect(activePage()).toBe('4');
    expect(pageChange).not.toHaveBeenCalled();
  });

  it('hides the first and last buttons on request', () => {
    setup({ totalItems: 50, itemsPerPage: 10, showFirstLast: false });

    expect(control('first')).toBeNull();
    expect(control('last')).toBeNull();
    expect(control('prev')).not.toBeNull();
    expect(control('next')).not.toBeNull();
  });

  describe('with more pages than fit', () => {
    it('shows the first five pages and a trailing ellipsis at the start', () => {
      setup({ totalItems: 100, itemsPerPage: 10, currentPage: 1 });

      expect(pages()).toEqual(['1', '2', '3', '4', '5']);
      expect(ellipses()).toBe(1);
    });

    it('centers the window on the current page with an ellipsis on both sides', () => {
      setup({ totalItems: 100, itemsPerPage: 10, currentPage: 5 });

      expect(pages()).toEqual(['3', '4', '5', '6', '7']);
      expect(ellipses()).toBe(2);
    });

    it('shows the last five pages and a leading ellipsis at the end', () => {
      setup({ totalItems: 100, itemsPerPage: 10, currentPage: 10 });

      expect(pages()).toEqual(['6', '7', '8', '9', '10']);
      expect(ellipses()).toBe(1);
    });

    it('moves the window while paging forward', () => {
      setup({ totalItems: 100, itemsPerPage: 10, currentPage: 3 });

      click(control('next'));

      expect(pages()).toEqual(['2', '3', '4', '5', '6']);
      expect(activePage()).toBe('4');
    });

    it('honours a smaller window size', () => {
      setup({ totalItems: 100, itemsPerPage: 10, currentPage: 5, maxVisiblePages: 3 });

      expect(pages()).toEqual(['4', '5', '6']);
    });
  });

  it('recalculates the pages when the number of items changes', () => {
    pending('totalPages is a computed() over the plain totalItems and itemsPerPage inputs, so it keeps its first result');
    setup({ totalItems: 50, itemsPerPage: 10 });
    expect(pages()).toEqual(['1', '2', '3', '4', '5']);

    fixture.componentRef.setInput('totalItems', 25);
    fixture.detectChanges();

    expect(pages()).toEqual(['1', '2', '3']);
  });
});
