import { Component, TemplateRef, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DataTableComponent, SortEvent, TableColumn } from './data-table.component';

interface Row {
  id: number;
  name: string;
  total: number;
}

@Component({
  imports: [DataTableComponent],
  template: `
    <ui-data-table
      [columns]="columns"
      [data]="rows"
      [sortColumn]="sortColumn"
      [sortDirection]="sortDirection"
      [showHeaders]="showHeaders"
      [emptyMessage]="emptyMessage"
      (sort)="sorts.push($event)"
    ></ui-data-table>

    <ng-template #totalCell let-row><strong class="total">{{ row.total }} EUR</strong></ng-template>
    <ng-template #selectHeader><input type="checkbox" class="select-all" /></ng-template>
  `
})
class HostComponent {
  @ViewChild('totalCell', { static: true }) totalCell!: TemplateRef<unknown>;
  @ViewChild('selectHeader', { static: true }) selectHeader!: TemplateRef<unknown>;

  columns: TableColumn[] = [
    { key: 'id', label: 'Order', sortable: true, width: '120px' },
    { key: 'name', label: 'Customer' },
    { key: 'total', label: 'Total', sortable: true, align: 'right' }
  ];
  rows: Row[] = [
    { id: 1, name: 'Acme', total: 120 },
    { id: 2, name: 'Borealis', total: 80 }
  ];
  sortColumn: string | null = null;
  sortDirection: 'asc' | 'desc' | null = null;
  showHeaders = true;
  emptyMessage = 'No results';
  sorts: SortEvent[] = [];
}

describe('DataTableComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
  });

  const headers = (): HTMLElement[] => Array.from(el.querySelectorAll<HTMLElement>('th'));
  const header = (label: string): HTMLElement => headers().find(th => th.textContent!.trim() === label)!;
  const bodyRows = (): string[][] =>
    Array.from(el.querySelectorAll('tbody tr')).map(tr =>
      Array.from(tr.querySelectorAll('td')).map(td => td.textContent!.trim()));

  function sortBy(label: string): void {
    header(label).click();
    fixture.detectChanges();
  }

  describe('content', () => {
    it('renders a header per column and a row per record', () => {
      fixture.detectChanges();

      expect(headers().map(th => th.textContent!.trim())).toEqual(['Order', 'Customer', 'Total']);
      expect(bodyRows()).toEqual([['1', 'Acme', '120'], ['2', 'Borealis', '80']]);
    });

    it('applies column width and alignment to header and cells', () => {
      fixture.detectChanges();

      expect(header('Order').style.width).toBe('120px');
      expect(header('Total').style.textAlign).toBe('right');
      expect(header('Total').classList).toContain('data-table__header-cell--right');
      const totalCell = el.querySelector<HTMLElement>('tbody tr td:last-child')!;
      expect(totalCell.style.textAlign).toBe('right');
    });

    it('shows the empty message across all columns when there are no rows', () => {
      host.rows = [];
      host.emptyMessage = 'No orders yet';
      fixture.detectChanges();

      const cells = el.querySelectorAll('tbody td');
      expect(cells.length).toBe(1);
      expect(cells[0].textContent!.trim()).toBe('No orders yet');
      expect(cells[0].getAttribute('colspan')).toBe('3');
    });

    it('shows no empty message once rows arrive', () => {
      host.rows = [];
      fixture.detectChanges();

      host.rows = [{ id: 3, name: 'Cetus', total: 5 }];
      fixture.detectChanges();

      expect(el.querySelector('.data-table__row--empty')).toBeNull();
      expect(bodyRows()).toEqual([['3', 'Cetus', '5']]);
    });

    it('hides the header row on request', () => {
      host.showHeaders = false;
      fixture.detectChanges();

      expect(el.querySelector('thead')).toBeNull();
      expect(bodyRows().length).toBe(2);
    });

    it('renders a cell through the column template, with the row as context', () => {
      host.columns = [
        { key: 'name', label: 'Customer' },
        { key: 'total', label: 'Total', template: host.totalCell }
      ];
      fixture.detectChanges();

      const totals = Array.from(el.querySelectorAll('.total')).map(node => node.textContent);
      expect(totals).toEqual(['120 EUR', '80 EUR']);
    });
  });

  describe('sorting', () => {
    it('marks sortable columns only', () => {
      fixture.detectChanges();

      expect(header('Order').classList).toContain('data-table__header-cell--sortable');
      expect(header('Order').querySelector('svg')).not.toBeNull();
      expect(header('Customer').classList).not.toContain('data-table__header-cell--sortable');
      expect(header('Customer').querySelector('svg')).toBeNull();
    });

    it('asks for ascending order on the first click of an unsorted column', () => {
      fixture.detectChanges();

      sortBy('Order');

      expect(host.sorts).toEqual([{ column: 'id', direction: 'asc' }]);
    });

    it('cycles a column from ascending to descending to unsorted', () => {
      host.sortColumn = 'id';
      host.sortDirection = 'asc';
      fixture.detectChanges();
      sortBy('Order');

      host.sortDirection = 'desc';
      fixture.detectChanges();
      sortBy('Order');

      host.sortDirection = null;
      fixture.detectChanges();
      sortBy('Order');

      expect(host.sorts).toEqual([
        { column: 'id', direction: 'desc' },
        { column: 'id', direction: null },
        { column: 'id', direction: 'asc' }
      ]);
    });

    it('starts ascending again when another column is clicked', () => {
      host.sortColumn = 'id';
      host.sortDirection = 'desc';
      fixture.detectChanges();

      sortBy('Total');

      expect(host.sorts).toEqual([{ column: 'total', direction: 'asc' }]);
    });

    it('ignores clicks on a column that is not sortable', () => {
      fixture.detectChanges();

      sortBy('Customer');

      expect(host.sorts).toEqual([]);
    });

    it('does not reorder the rows itself', () => {
      fixture.detectChanges();

      sortBy('Total');

      expect(bodyRows().map(row => row[0])).toEqual(['1', '2']);
    });

    it('shows the direction on the sorted column only', () => {
      host.sortColumn = 'total';
      host.sortDirection = 'desc';
      fixture.detectChanges();

      expect(header('Total').querySelector('svg')!.classList).toContain('data-table__sort-icon--desc');
      expect(header('Order').querySelector('svg')!.classList).not.toContain('data-table__sort-icon--desc');

      host.sortDirection = 'asc';
      fixture.detectChanges();
      expect(header('Total').querySelector('svg')!.classList).toContain('data-table__sort-icon--asc');
    });

    it('renders a header template instead of the label and leaves its clicks alone', () => {
      host.columns = [
        { key: 'select', label: 'Select', sortable: true, headerTemplate: host.selectHeader },
        { key: 'name', label: 'Customer' }
      ];
      fixture.detectChanges();

      const selectAll = el.querySelector<HTMLInputElement>('th .select-all')!;
      selectAll.click();

      expect(headers()[0].textContent!.trim()).toBe('');
      expect(host.sorts).toEqual([]);
    });
  });
});
