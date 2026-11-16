import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { AlertComponent } from './alert.component';
import { AlertService } from '@services/alert.service';

describe('AlertComponent', () => {
  let fixture: ComponentFixture<AlertComponent>;
  let el: HTMLElement;
  let alerts: AlertService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AlertComponent],
      providers: [provideNoopAnimations()]
    });
    alerts = TestBed.inject(AlertService);
    fixture = TestBed.createComponent(AlertComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  /** Renders and lets the leave animations finish, so a closed dialog is gone. */
  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const dialog = (): HTMLElement | null => el.querySelector<HTMLElement>('.alert');

  function buttons(): HTMLButtonElement[] {
    return Array.from(el.querySelectorAll<HTMLButtonElement>('.alert__button'));
  }

  function button(label: string): HTMLButtonElement {
    return buttons().find(b => b.textContent!.trim() === label)!;
  }

  /** Tracks the settled value of an alert promise without awaiting it. */
  function track<T>(promise: Promise<T>): { settled: boolean; value?: T } {
    const state: { settled: boolean; value?: T } = { settled: false };
    promise.then(value => {
      state.settled = true;
      state.value = value;
    });
    return state;
  }

  it('renders no dialog until an alert is raised', () => {
    expect(dialog()).toBeNull();
  });

  const kinds: Array<['success' | 'error' | 'warning' | 'info', string]> = [
    ['success', 'Success'], ['error', 'Error'], ['warning', 'Warning'], ['info', 'Information']
  ];

  for (const [kind, defaultTitle] of kinds) {
    it(`shows a ${kind} alert with its message, default title, icon and a single OK button`, async () => {
      alerts[kind]('Something happened');
      await render();

      expect(dialog()!.getAttribute('role')).toBe('alertdialog');
      expect(el.querySelector('.alert__title')!.textContent!.trim()).toBe(defaultTitle);
      expect(el.querySelector('.alert__message')!.textContent!.trim()).toBe('Something happened');
      expect(el.querySelector('.alert__icon')!.classList).toContain(`alert__icon--${kind}`);
      expect(buttons().map(b => b.textContent!.trim())).toEqual(['OK']);
      expect(el.querySelector('.alert__input')).toBeNull();
    });
  }

  it('uses a custom title when one is given', async () => {
    alerts.warning('Your company account has been archived.', 'Account archived');
    await render();

    expect(el.querySelector('.alert__title')!.textContent!.trim()).toBe('Account archived');
  });

  it('resolves with true and closes when OK is clicked', async () => {
    const result = alerts.success('Saved');
    await render();

    button('OK').click();
    await render();

    expect(await result).toBeTrue();
    expect(dialog()).toBeNull();
  });

  describe('confirmation', () => {
    it('offers Cancel and Confirm, styled as secondary and primary', async () => {
      alerts.confirm('Delete this draft?');
      await render();

      expect(el.querySelector('.alert__title')!.textContent!.trim()).toBe('Confirm');
      expect(buttons().map(b => b.textContent!.trim())).toEqual(['Cancel', 'Confirm']);
      expect(button('Cancel').classList).toContain('alert__button--secondary');
      expect(button('Confirm').classList).toContain('alert__button--primary');
      expect(el.querySelector('.alert__icon')!.classList).toContain('alert__icon--confirm');
    });

    it('resolves with true when confirmed', async () => {
      const result = alerts.confirm('Delete this draft?');
      await render();

      button('Confirm').click();
      await render();

      expect(await result).toBeTrue();
      expect(dialog()).toBeNull();
    });

    it('resolves with false when cancelled', async () => {
      const result = alerts.confirm('Delete this draft?');
      await render();

      button('Cancel').click();
      await render();

      expect(await result).toBeFalse();
      expect(dialog()).toBeNull();
    });
  });

  describe('prompt', () => {
    it('shows a text field with the given placeholder', async () => {
      alerts.prompt('Why is the order cancelled?', 'Cancel order', 'Reason');
      await render();

      expect(el.querySelector('.alert__title')!.textContent!.trim()).toBe('Cancel order');
      expect(el.querySelector<HTMLTextAreaElement>('.alert__input')!.placeholder).toBe('Reason');
    });

    it('resolves with the typed text when confirmed', async () => {
      const result = alerts.prompt('Why is the order cancelled?');
      await render();
      const input = el.querySelector<HTMLTextAreaElement>('.alert__input')!;
      input.value = 'Ordered twice';
      input.dispatchEvent(new Event('input'));
      await render();

      button('Confirm').click();
      await render();

      expect(await result).toBe('Ordered twice');
    });

    it('resolves with null when confirmed without any text', async () => {
      const result = alerts.prompt('Why is the order cancelled?');
      await render();

      button('Confirm').click();
      await render();

      expect(await result).toBeNull();
    });

    it('resolves with null when cancelled, even with text typed', async () => {
      const result = alerts.prompt('Why is the order cancelled?');
      await render();
      const input = el.querySelector<HTMLTextAreaElement>('.alert__input')!;
      input.value = 'Ordered twice';
      input.dispatchEvent(new Event('input'));

      button('Cancel').click();
      await render();

      expect(await result).toBeNull();
    });

    it('starts each prompt with an empty field', async () => {
      alerts.prompt('First question');
      await render();
      const first = el.querySelector<HTMLTextAreaElement>('.alert__input')!;
      first.value = 'left over';
      first.dispatchEvent(new Event('input'));
      button('Cancel').click();
      await render();

      alerts.prompt('Second question');
      await render();

      expect(el.querySelector<HTMLTextAreaElement>('.alert__input')!.value).toBe('');
    });
  });

  describe('dismissal', () => {
    it('resolves with null when the close button is clicked', async () => {
      const result = alerts.confirm('Delete this draft?');
      await render();

      el.querySelector<HTMLButtonElement>('.alert__close')!.click();
      await render();

      expect(await result).toBeNull();
      expect(dialog()).toBeNull();
    });

    it('resolves with null when the backdrop is clicked', async () => {
      const result = alerts.info('Heads up');
      await render();

      el.querySelector<HTMLElement>('.alert-overlay')!.click();
      await render();

      expect(await result).toBeNull();
      expect(dialog()).toBeNull();
    });

    it('stays open when the dialog itself is clicked', async () => {
      const state = track(alerts.info('Heads up'));
      await render();

      el.querySelector<HTMLElement>('.alert__message')!.click();
      await render();

      expect(dialog()).not.toBeNull();
      expect(state.settled).toBeFalse();
    });

    it('resolves with null on Escape', async () => {
      const result = alerts.info('Heads up');
      await render();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await render();

      expect(await result).toBeNull();
      expect(dialog()).toBeNull();
    });

    it('offers no close button and ignores Escape when the alert is not closable', async () => {
      const state = track(alerts.show({ message: 'You must choose', showCloseButton: false }));
      await render();
      expect(el.querySelector('.alert__close')).toBeNull();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await render();

      expect(dialog()).not.toBeNull();
      expect(state.settled).toBeFalse();
    });

    it('is removed when AlertService.close is called', async () => {
      alerts.info('Heads up');
      await render();

      alerts.close();
      await render();

      expect(dialog()).toBeNull();
    });
  });

  it('renders custom buttons and resolves with the value of the clicked one', async () => {
    const result = alerts.show({
      message: 'Remove the item?',
      buttons: [
        { text: 'Keep', type: 'secondary', value: 'keep' },
        { text: 'Remove', type: 'danger', value: 'remove' }
      ]
    });
    await render();
    expect(button('Remove').classList).toContain('alert__button--danger');

    button('Remove').click();
    await render();

    expect(await result).toBe('remove');
  });

  it('shows the latest alert when a second one is raised', async () => {
    alerts.info('First');
    alerts.error('Second');
    await render();

    expect(el.querySelectorAll('.alert').length).toBe(1);
    expect(el.querySelector('.alert__message')!.textContent!.trim()).toBe('Second');
  });
});
