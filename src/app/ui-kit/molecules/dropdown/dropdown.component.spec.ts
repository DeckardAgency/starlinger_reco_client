import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DropdownComponent, DropdownItem } from './dropdown.component';

@Component({
  imports: [DropdownComponent],
  template: `
    <ui-dropdown [items]="items" [triggerLabel]="triggerLabel" (itemSelect)="selected.push($event)">
      @if (customTrigger) {
        <button dropdownTrigger class="custom-trigger">More</button>
      }
    </ui-dropdown>
    <button class="elsewhere">Elsewhere</button>
  `
})
class HostComponent {
  items: DropdownItem[] = [
    { id: 'edit', label: 'Edit' },
    { id: 'export', label: 'Export', disabled: true },
    { id: 'sep', label: '', divider: true },
    { id: 'delete', label: 'Delete', danger: true }
  ];
  triggerLabel = 'Actions';
  customTrigger = false;
  selected: DropdownItem[] = [];
}

describe('DropdownComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;

  function setup(state: Partial<HostComponent> = {}): void {
    TestBed.configureTestingModule({ providers: [provideNoopAnimations()] });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    Object.assign(host, state);
    el = fixture.nativeElement;
    document.body.appendChild(el);
    fixture.detectChanges();
  }

  afterEach(() => el.remove());

  /** Renders and lets the leave animations finish, so a closed menu is gone. */
  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const menu = (): HTMLElement | null => el.querySelector<HTMLElement>('[role="menu"]');
  const items = (): HTMLButtonElement[] => Array.from(el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
  const item = (label: string): HTMLButtonElement => items().find(i => i.textContent!.trim() === label)!;

  async function open(): Promise<void> {
    el.querySelector<HTMLElement>('.ui-dropdown__default-trigger, .custom-trigger')!.click();
    await render();
  }

  it('is closed at first and shows the trigger label', () => {
    setup();

    expect(el.querySelector('.ui-dropdown__default-trigger')!.textContent!.trim()).toBe('Actions');
    expect(menu()).toBeNull();
  });

  it('opens on a trigger click and lists the items with a divider', async () => {
    setup();

    await open();

    expect(items().map(i => i.textContent!.trim())).toEqual(['Edit', 'Export', 'Delete']);
    expect(el.querySelectorAll('.ui-dropdown__divider').length).toBe(1);
    expect(item('Export').disabled).toBeTrue();
    expect(item('Delete').classList).toContain('ui-dropdown__item--danger');
  });

  it('closes on a second trigger click', async () => {
    setup();

    await open();
    await open();

    expect(menu()).toBeNull();
  });

  it('emits the chosen item and closes', async () => {
    setup();
    await open();

    item('Delete').click();
    await render();

    expect(host.selected).toEqual([host.items[3]]);
    expect(menu()).toBeNull();
  });

  it('ignores a disabled item', async () => {
    setup();
    await open();

    item('Export').click();
    await render();

    expect(host.selected).toEqual([]);
    expect(menu()).not.toBeNull();
  });

  it('closes on a click elsewhere', async () => {
    setup();
    await open();

    el.querySelector<HTMLButtonElement>('.elsewhere')!.click();
    await render();

    expect(menu()).toBeNull();
    expect(host.selected).toEqual([]);
  });

  it('closes on Escape', async () => {
    setup();
    await open();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await render();

    expect(menu()).toBeNull();
  });

  it('opens from a projected trigger', async () => {
    setup({ triggerLabel: '', customTrigger: true });
    expect(el.querySelector('.ui-dropdown__default-trigger')).toBeNull();

    await open();

    expect(items().length).toBe(3);
  });
});
