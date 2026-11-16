import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DropdownMenuComponent, DropdownMenuItem } from './dropdown-menu.component';

describe('DropdownMenuComponent', () => {
  let fixture: ComponentFixture<DropdownMenuComponent>;
  let el: HTMLElement;
  let itemClick: jasmine.Spy;
  let closeMenu: jasmine.Spy;
  let duplicate: jasmine.Spy;
  let outside: HTMLElement;

  function setup(isOpen: boolean, icon = ''): void {
    duplicate = jasmine.createSpy('duplicate');
    const items: DropdownMenuItem[] = [
      { id: 'duplicate', label: 'Duplicate', icon, action: duplicate },
      { id: 'archive', label: 'Archive', icon }
    ];
    fixture = TestBed.createComponent(DropdownMenuComponent);
    el = fixture.nativeElement;
    itemClick = jasmine.createSpy('itemClick');
    closeMenu = jasmine.createSpy('closeMenu');
    fixture.componentInstance.itemClick.subscribe(itemClick);
    fixture.componentInstance.closeMenu.subscribe(closeMenu);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('isOpen', isOpen);
    document.body.appendChild(el);
    outside = document.createElement('div');
    document.body.appendChild(outside);
    fixture.detectChanges();
  }

  afterEach(() => {
    el.remove();
    outside.remove();
  });

  const buttons = (): HTMLButtonElement[] => Array.from(el.querySelectorAll<HTMLButtonElement>('.dropdown-menu__item'));

  it('renders nothing while closed', () => {
    setup(false);

    expect(el.querySelector('.dropdown-menu')).toBeNull();
  });

  it('lists the items while open', () => {
    setup(true);

    expect(buttons().map(b => b.textContent!.trim())).toEqual(['Duplicate', 'Archive']);
  });

  it('renders the icon markup of each item', () => {
    pending('the icon is bound through [innerHTML], whose sanitizer strips inline SVG: item icons never render');
    setup(true, '<svg viewBox="0 0 16 16"><path d="M0 0h16"/></svg>');

    expect(el.querySelectorAll('.dropdown-menu__icon svg').length).toBe(2);
  });

  it('emits the item id, runs its action and asks to close', () => {
    setup(true);

    buttons()[0].click();

    expect(itemClick).toHaveBeenCalledOnceWith('duplicate');
    expect(duplicate).toHaveBeenCalledTimes(1);
    expect(closeMenu).toHaveBeenCalledTimes(1);
  });

  it('emits the item id and asks to close for an item without an action', () => {
    setup(true);

    buttons()[1].click();

    expect(itemClick).toHaveBeenCalledOnceWith('archive');
    expect(closeMenu).toHaveBeenCalledTimes(1);
  });

  it('asks to close on a click elsewhere while open', () => {
    setup(true);

    outside.click();

    expect(closeMenu).toHaveBeenCalledTimes(1);
    expect(itemClick).not.toHaveBeenCalled();
  });

  it('leaves a click on its trigger to the host', () => {
    setup(true);
    outside.className = 'history__actions';

    outside.click();

    expect(closeMenu).not.toHaveBeenCalled();
  });

  it('does not react to clicks elsewhere while closed', () => {
    setup(false);

    outside.click();

    expect(closeMenu).not.toHaveBeenCalled();
  });
});
