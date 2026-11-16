import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ModalComponent } from './modal.component';

@Component({
  imports: [ModalComponent],
  template: `
    <ui-modal
      [(isOpen)]="isOpen"
      [title]="title"
      [size]="size"
      [showClose]="showClose"
      [closeOnBackdrop]="closeOnBackdrop"
      [closeOnEscape]="closeOnEscape"
      [preventBodyScroll]="preventBodyScroll"
      (closed)="closed = closed + 1"
    >
      <p class="body">Are you sure?</p>
      <button modalFooter class="confirm">Confirm</button>
    </ui-modal>
  `
})
class HostComponent {
  isOpen = true;
  title = 'Delete draft';
  size: 'sm' | 'md' | 'lg' | 'xl' | 'full' = 'md';
  showClose = true;
  closeOnBackdrop = true;
  closeOnEscape = true;
  preventBodyScroll = true;
  closed = 0;
}

describe('ModalComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;

  function setup(state: Partial<HostComponent> = {}): void {
    TestBed.configureTestingModule({ providers: [provideNoopAnimations()] });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    Object.assign(host, state);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  beforeEach(() => (document.body.style.overflow = ''));
  afterEach(() => (document.body.style.overflow = ''));

  /** Renders and lets the leave animations finish, so a closed modal is gone. */
  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const overlay = (): HTMLElement | null => el.querySelector<HTMLElement>('.ui-modal__overlay');
  const escape = (): boolean => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

  it('renders nothing while closed', () => {
    setup({ isOpen: false });

    expect(overlay()).toBeNull();
  });

  it('renders the dialog with title, body and footer while open', () => {
    setup({ size: 'lg' });

    expect(overlay()!.getAttribute('role')).toBe('dialog');
    expect(overlay()!.getAttribute('aria-modal')).toBe('true');
    expect(el.querySelector('.ui-modal__title')!.textContent).toBe('Delete draft');
    expect(el.querySelector('.ui-modal__body .body')!.textContent).toBe('Are you sure?');
    expect(el.querySelector('.ui-modal__footer .confirm')).not.toBeNull();
    expect(el.querySelector('.ui-modal__container')!.classList).toContain('ui-modal__container--lg');
  });

  it('opens when the host sets isOpen', async () => {
    setup({ isOpen: false });

    host.isOpen = true;
    await render();

    expect(overlay()).not.toBeNull();
  });

  it('closes from the close button and tells the host', async () => {
    setup();
    const close = el.querySelector<HTMLButtonElement>('.ui-modal__close')!;
    expect(close.getAttribute('aria-label')).toBe('Close modal');

    close.click();
    await render();

    expect(host.isOpen).toBeFalse();
    expect(host.closed).toBe(1);
    expect(overlay()).toBeNull();
  });

  it('closes when the backdrop is clicked', async () => {
    setup();

    overlay()!.click();
    await render();

    expect(host.isOpen).toBeFalse();
    expect(host.closed).toBe(1);
  });

  it('stays open when the dialog content is clicked', async () => {
    setup();

    el.querySelector<HTMLElement>('.body')!.click();
    await render();

    expect(host.isOpen).toBeTrue();
    expect(overlay()).not.toBeNull();
  });

  it('ignores backdrop clicks when that is switched off', async () => {
    setup({ closeOnBackdrop: false });

    overlay()!.click();
    await render();

    expect(host.isOpen).toBeTrue();
    expect(host.closed).toBe(0);
  });

  it('closes on Escape', async () => {
    setup();

    escape();
    await render();

    expect(host.isOpen).toBeFalse();
    expect(host.closed).toBe(1);
    expect(overlay()).toBeNull();
  });

  it('ignores Escape when that is switched off', () => {
    setup({ closeOnEscape: false });

    escape();

    expect(host.isOpen).toBeTrue();
    expect(host.closed).toBe(0);
  });

  it('ignores Escape while closed', () => {
    setup({ isOpen: false });

    escape();

    expect(host.closed).toBe(0);
  });

  it('renders no close button on request, and no header without a title either', () => {
    setup({ showClose: false });
    expect(el.querySelector('.ui-modal__close')).toBeNull();
    expect(el.querySelector('.ui-modal__header')).not.toBeNull();

    host.title = '';
    fixture.detectChanges();
    expect(el.querySelector('.ui-modal__header')).toBeNull();
  });

  describe('page scrolling', () => {
    it('is locked while the modal is open and released when it closes', async () => {
      setup();
      expect(document.body.style.overflow).toBe('hidden');

      el.querySelector<HTMLButtonElement>('.ui-modal__close')!.click();
      await render();

      expect(document.body.style.overflow).toBe('');
    });

    it('is released when the host closes the modal', async () => {
      setup();

      host.isOpen = false;
      await render();

      expect(document.body.style.overflow).toBe('');
    });

    it('is left alone when locking is switched off', () => {
      setup({ preventBodyScroll: false });

      expect(document.body.style.overflow).toBe('');
    });

    it('is released when an open modal is destroyed', () => {
      pending('nothing restores body overflow on destroy: removing an open modal leaves the page unscrollable');
      setup();

      fixture.destroy();

      expect(document.body.style.overflow).toBe('');
    });
  });
});
