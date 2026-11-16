import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TableFooterComponent } from './table-footer.component';

describe('TableFooterComponent', () => {
  let fixture: ComponentFixture<TableFooterComponent>;
  let el: HTMLElement;

  function setup(inputs: Record<string, unknown>): void {
    fixture = TestBed.createComponent(TableFooterComponent);
    el = fixture.nativeElement;
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const info = (): string => el.querySelector('.table-footer__info')!.textContent!.trim();

  it('summarises the visible range and the total', () => {
    setup({ showingFrom: 11, showingTo: 20, totalItems: 57 });

    expect(info()).toBe('Showing 11 to 20 from 57 results');
  });

  it('shows no summary for an empty list', () => {
    setup({ showingFrom: 1, showingTo: 0, totalItems: 0 });

    expect(info()).toBe('');
  });

  it('shows no pagination unless it is switched on', () => {
    setup({ showingFrom: 1, showingTo: 10, totalItems: 57 });

    expect(el.querySelector('ui-pagination')).toBeNull();
  });

  it('shows no pagination when everything fits on one page', () => {
    setup({ showingFrom: 1, showingTo: 10, totalItems: 10, itemsPerPage: 10, showPagination: true });

    expect(el.querySelector('ui-pagination')).toBeNull();
  });

  it('renders the pagination for the given page and passes page changes on', () => {
    setup({ showingFrom: 11, showingTo: 20, totalItems: 57, itemsPerPage: 10, currentPage: 2, showPagination: true });
    const pageChange = jasmine.createSpy('pageChange');
    fixture.componentInstance.pageChange.subscribe(pageChange);

    const pages = Array.from(el.querySelectorAll<HTMLButtonElement>('.ui-pagination__page'));
    expect(pages.map(p => p.textContent!.trim())).toEqual(['1', '2', '3', '4', '5']);
    expect(el.querySelector('.ui-pagination__page--active')!.textContent!.trim()).toBe('2');

    pages[3].click();

    expect(pageChange).toHaveBeenCalledOnceWith(4);
  });
});
