import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AvatarComponent } from './avatar.component';

describe('AvatarComponent', () => {
  let fixture: ComponentFixture<AvatarComponent>;
  let el: HTMLElement;

  function setup(inputs: Record<string, unknown> = {}): void {
    fixture = TestBed.createComponent(AvatarComponent);
    el = fixture.nativeElement;
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const initials = (): string | undefined => el.querySelector('.ui-avatar__initials')?.textContent?.trim();

  const cases: Array<[string, string]> = [
    ['Jane Doe', 'JD'],
    ['jane doe', 'JD'],
    ['Jane', 'J'],
    ['Jane Maria van Doe', 'JD'],
    ['  Jane   Doe  ', 'JD'],
    ['', '?']
  ];

  for (const [name, expected] of cases) {
    it(`shows "${expected}" for the name "${name}"`, () => {
      setup({ name });

      expect(initials()).toBe(expected);
      expect(el.querySelector('img')).toBeNull();
    });
  }

  it('shows the image instead of the initials when a source is given', () => {
    setup({ name: 'Jane Doe', src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', alt: 'Jane Doe' });

    const img = el.querySelector('img')!;
    expect(img.getAttribute('alt')).toBe('Jane Doe');
    expect(initials()).toBeUndefined();
  });

  it('falls back to the initials when the image fails to load', () => {
    setup({ name: 'Jane Doe', src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' });

    el.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(el.querySelector('img')).toBeNull();
    expect(initials()).toBe('JD');
  });

  it('shows the status indicator only when a status is given', () => {
    setup({ name: 'Jane Doe' });
    expect(el.querySelector('.ui-avatar__status')).toBeNull();

    fixture.componentRef.setInput('status', 'online');
    fixture.detectChanges();

    expect(el.querySelector('.ui-avatar__status')!.classList).toContain('ui-avatar__status--online');
  });

  it('sizes the avatar from the size input', () => {
    setup({ name: 'Jane Doe', size: 'xl' });

    const avatar = el.querySelector<HTMLElement>('.ui-avatar')!;
    expect(avatar.style.width).toBe('64px');
    expect(avatar.style.height).toBe('64px');
  });
});
