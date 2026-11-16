import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActionClickEvent, TableAction, TableActionsDropdownComponent } from './table-actions-dropdown.component';
import { LoggerService } from '@services/logger.service';

@Component({
  imports: [TableActionsDropdownComponent],
  template: `
    <div class="row" (click)="rowClicks = rowClicks + 1">
      <ui-table-actions-dropdown
        [isOpen]="isOpen"
        [actions]="actions"
        [row]="row"
        (toggle)="toggles = toggles + 1"
        (close)="closes = closes + 1"
        (actionClick)="clicked.push($event)"
      ></ui-table-actions-dropdown>
    </div>
    <button class="elsewhere">Elsewhere</button>
  `
})
class HostComponent {
  isOpen = false;
  actions: TableAction[] | undefined = undefined;
  row = { id: 42, name: 'Jane Doe' };
  toggles = 0;
  closes = 0;
  rowClicks = 0;
  clicked: ActionClickEvent[] = [];
}

describe('TableActionsDropdownComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;

  function setup(state: Partial<HostComponent> = {}): void {
    TestBed.configureTestingModule({
      providers: [{ provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) }]
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    host.actions = [
      { id: 'edit', label: 'Edit', icon: 'pencil' },
      { id: 'resend', label: 'Resend invitation', disabled: true },
      { id: 'delete', label: 'Delete', icon: 'trash', variant: 'danger' }
    ];
    Object.assign(host, state);
    el = fixture.nativeElement;
    // Attached to the document so that document-level click handling sees real targets.
    document.body.appendChild(el);
    fixture.detectChanges();
  }

  afterEach(() => fixture.nativeElement.remove());

  const items = (): HTMLButtonElement[] => Array.from(el.querySelectorAll<HTMLButtonElement>('.dropdown-menu__item'));
  const item = (label: string): HTMLButtonElement => items().find(i => i.textContent!.trim() === label)!;

  it('shows only the trigger while closed', () => {
    setup();

    expect(el.querySelector('.actions-trigger')).not.toBeNull();
    expect(el.querySelector('.dropdown-menu')).toBeNull();
  });

  it('asks the host to toggle when the trigger is clicked, without clicking the row', () => {
    setup();

    el.querySelector<HTMLButtonElement>('.actions-trigger')!.click();

    expect(host.toggles).toBe(1);
    expect(host.rowClicks).toBe(0);
  });

  it('lists the actions while open, marking dangerous and disabled ones', () => {
    setup({ isOpen: true });

    expect(items().map(i => i.textContent!.trim())).toEqual(['Edit', 'Resend invitation', 'Delete']);
    expect(item('Delete').classList).toContain('dropdown-menu__item--danger');
    expect(item('Resend invitation').disabled).toBeTrue();
    expect(item('Edit').disabled).toBeFalse();
  });

  it('reports the chosen action with its row, then asks to close', () => {
    setup({ isOpen: true });

    item('Delete').click();

    expect(host.clicked.length).toBe(1);
    expect(host.clicked[0].actionId).toBe('delete');
    expect(host.clicked[0].action.label).toBe('Delete');
    expect(host.clicked[0].row).toBe(host.row);
    expect(host.closes).toBe(1);
    expect(host.rowClicks).toBe(0);
  });

  it('ignores a disabled action', () => {
    setup({ isOpen: true });

    item('Resend invitation').click();

    expect(host.clicked).toEqual([]);
    expect(host.closes).toBe(0);
  });

  it('asks to close on a click elsewhere while open', () => {
    setup({ isOpen: true });

    el.querySelector<HTMLButtonElement>('.elsewhere')!.click();

    expect(host.closes).toBe(1);
  });

  it('does not react to clicks elsewhere while closed', () => {
    setup();

    el.querySelector<HTMLButtonElement>('.elsewhere')!.click();

    expect(host.closes).toBe(0);
  });
});

describe('TableActionsDropdownComponent defaults', () => {
  it('offers Edit and Delete when no actions are given', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) }]
    });
    const fixture = TestBed.createComponent(TableActionsDropdownComponent);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();

    const labels = Array.from(fixture.nativeElement.querySelectorAll('.dropdown-menu__item'))
      .map(node => (node as HTMLElement).textContent!.trim());
    expect(labels).toEqual(['Edit', 'Delete']);
  });
});
