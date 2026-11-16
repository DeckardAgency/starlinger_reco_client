import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ListHeaderComponent } from './list-header.component';
import { LoggerService } from '@services/logger.service';

describe('ListHeaderComponent', () => {
  let fixture: ComponentFixture<ListHeaderComponent>;
  let el: HTMLElement;

  function setup(inputs: Record<string, unknown> = {}): void {
    TestBed.configureTestingModule({
      providers: [{ provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) }]
    });
    fixture = TestBed.createComponent(ListHeaderComponent);
    el = fixture.nativeElement;
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  function spyOnOutput(name: 'add' | 'refresh' | 'export' | 'bulkDelete' | 'searchQueryChange'): jasmine.Spy {
    const spy = jasmine.createSpy(name);
    fixture.componentInstance[name].subscribe(spy);
    return spy;
  }

  const iconButtons = (): HTMLButtonElement[] => Array.from(el.querySelectorAll<HTMLButtonElement>('button.btn--icon'));

  it('shows the title and, when given, the count', () => {
    setup({ title: 'Users', count: 0 });

    expect(el.querySelector('.list-header__title')!.textContent).toBe('Users');
    expect(el.querySelector('.list-header__count')!.textContent).toBe('0');
  });

  it('shows no count when none is given', () => {
    setup({ title: 'Users' });

    expect(el.querySelector('.list-header__count')).toBeNull();
  });

  it('shows the search field and the add button by default, and no other action', () => {
    setup({ title: 'Users' });

    expect(el.querySelector('.search-input__field')).not.toBeNull();
    expect(el.querySelector('.btn--primary')!.textContent!.trim()).toBe('Add item');
    expect(iconButtons().length).toBe(0);
  });

  it('emits the typed search text', () => {
    setup({ title: 'Users', searchQuery: 'ja' });
    const searchQueryChange = spyOnOutput('searchQueryChange');
    const field = el.querySelector<HTMLInputElement>('.search-input__field')!;
    expect(field.value).toBe('ja');

    field.value = 'jane';
    field.dispatchEvent(new Event('input'));

    expect(searchQueryChange).toHaveBeenCalledOnceWith('jane');
  });

  it('hides the search field on request', () => {
    setup({ showSearch: false });

    expect(el.querySelector('.search-input')).toBeNull();
  });

  it('labels the add button and emits add on click', () => {
    setup({ addButtonLabel: 'Invite user' });
    const add = spyOnOutput('add');
    const button = el.querySelector<HTMLButtonElement>('.btn--primary')!;
    expect(button.textContent!.trim()).toBe('Invite user');

    button.click();

    expect(add).toHaveBeenCalledTimes(1);
  });

  it('hides the add button on request', () => {
    setup({ showAddButton: false });

    expect(el.querySelector('.btn--primary')).toBeNull();
  });

  it('emits refresh from the refresh button and shows its loading state', () => {
    setup({ showAddButton: false, showRefreshButton: true, isRefreshLoading: true });
    const refresh = spyOnOutput('refresh');
    const [button] = iconButtons();
    expect(button.classList).toContain('btn--loading');

    button.click();

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('emits export from the export button', () => {
    setup({ showAddButton: false, showExportButton: true });
    const exported = spyOnOutput('export');

    iconButtons()[0].click();

    expect(exported).toHaveBeenCalledTimes(1);
  });

  it('offers bulk delete only while rows are selected', () => {
    setup({ showAddButton: false, showBulkDeleteButton: true });
    expect(iconButtons().length).toBe(0);

    fixture.componentRef.setInput('isBulkDeleteDisabled', false);
    fixture.detectChanges();
    const bulkDelete = spyOnOutput('bulkDelete');
    iconButtons()[0].click();

    expect(bulkDelete).toHaveBeenCalledTimes(1);
  });
});
