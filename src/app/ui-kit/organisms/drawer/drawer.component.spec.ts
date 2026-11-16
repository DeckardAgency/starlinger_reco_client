import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DrawerComponent } from './drawer.component';
import { LoggerService } from '@services/logger.service';

@Component({
  imports: [DrawerComponent],
  template: `
    <ui-drawer
      [isOpen]="isOpen"
      [title]="title"
      [showClose]="showClose"
      [showOverlay]="showOverlay"
      [closeOnOverlayClick]="closeOnOverlayClick"
      [closeOnEscape]="closeOnEscape"
      [position]="position"
      [size]="size"
      (close)="closes = closes + 1"
    >
      <p class="body">Filters</p>
      <button drawerFooter class="apply">Apply</button>
    </ui-drawer>
  `
})
class HostComponent {
  isOpen = true;
  title = 'Filter orders';
  showClose = true;
  showOverlay = true;
  closeOnOverlayClick = true;
  closeOnEscape = true;
  position: 'left' | 'right' | 'top' | 'bottom' = 'right';
  size: 'sm' | 'md' | 'lg' | 'xl' | 'full' = 'md';
  closes = 0;
}

describe('DrawerComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;

  function setup(state: Partial<HostComponent> = {}): void {
    TestBed.configureTestingModule({
      providers: [
        provideNoopAnimations(),
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) }
      ]
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    Object.assign(host, state);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  /** Renders and lets the leave animations finish, so a closed drawer is gone. */
  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const panel = (): HTMLElement | null => el.querySelector<HTMLElement>('.ui-drawer__panel');
  const escape = (): boolean => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

  it('renders nothing while closed', () => {
    setup({ isOpen: false });

    expect(panel()).toBeNull();
    expect(el.querySelector('.ui-drawer__overlay')).toBeNull();
  });

  it('renders the dialog with title, content and footer while open', () => {
    setup();

    expect(panel()!.getAttribute('role')).toBe('dialog');
    expect(panel()!.getAttribute('aria-modal')).toBe('true');
    expect(el.querySelector('.ui-drawer__title')!.textContent).toBe('Filter orders');
    expect(el.querySelector('.ui-drawer__content .body')!.textContent).toBe('Filters');
    expect(el.querySelector('.ui-drawer__footer .apply')).not.toBeNull();
    expect(el.querySelector('.ui-drawer__overlay')).not.toBeNull();
  });

  it('appears when the host opens it and disappears when the host closes it', async () => {
    setup({ isOpen: false });

    host.isOpen = true;
    await render();
    expect(panel()).not.toBeNull();

    host.isOpen = false;
    await render();
    expect(panel()).toBeNull();
    expect(el.querySelector('.ui-drawer__overlay')).toBeNull();
  });

  it('applies position and size to the panel', () => {
    setup({ position: 'left', size: 'lg' });

    expect(panel()!.classList).toContain('ui-drawer__panel--left');
    expect(panel()!.classList).toContain('ui-drawer__panel--lg');
  });

  it('asks to close from the close button', () => {
    setup();
    const close = el.querySelector<HTMLButtonElement>('.ui-drawer__close')!;
    expect(close.getAttribute('aria-label')).toBe('Close drawer');

    close.click();

    expect(host.closes).toBe(1);
  });

  it('stays open until the host reacts to the close request', async () => {
    setup();

    el.querySelector<HTMLButtonElement>('.ui-drawer__close')!.click();
    await render();

    expect(panel()).not.toBeNull();
  });

  it('asks to close when the overlay is clicked', () => {
    setup();

    el.querySelector<HTMLElement>('.ui-drawer__overlay')!.click();

    expect(host.closes).toBe(1);
  });

  it('ignores overlay clicks when that is switched off', () => {
    setup({ closeOnOverlayClick: false });

    el.querySelector<HTMLElement>('.ui-drawer__overlay')!.click();

    expect(host.closes).toBe(0);
  });

  it('does not close on clicks inside the panel', () => {
    setup();

    el.querySelector<HTMLElement>('.body')!.click();

    expect(host.closes).toBe(0);
  });

  it('asks to close on Escape', () => {
    setup();

    escape();

    expect(host.closes).toBe(1);
  });

  it('ignores Escape when that is switched off', () => {
    setup({ closeOnEscape: false });

    escape();

    expect(host.closes).toBe(0);
  });

  it('ignores Escape while closed', () => {
    setup({ isOpen: false });

    escape();

    expect(host.closes).toBe(0);
  });

  it('renders no overlay on request', () => {
    setup({ showOverlay: false });

    expect(el.querySelector('.ui-drawer__overlay')).toBeNull();
    expect(panel()).not.toBeNull();
  });

  it('renders no header without a title and a close button', () => {
    setup({ title: '', showClose: false });

    expect(el.querySelector('.ui-drawer__header')).toBeNull();
  });

  it('keeps the close button when there is no title', () => {
    setup({ title: '' });

    expect(el.querySelector('.ui-drawer__title')).toBeNull();
    expect(el.querySelector('.ui-drawer__close')).not.toBeNull();
  });
});
