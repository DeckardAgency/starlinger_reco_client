import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IconComponent } from './icon.component';
import { ICON_REGISTRY } from './icon-registry';
import { LoggerService } from '@services/logger.service';

describe('IconComponent', () => {
  let fixture: ComponentFixture<IconComponent>;
  let el: HTMLElement;
  let logger: jasmine.SpyObj<LoggerService>;

  function setup(inputs: Record<string, unknown>): void {
    logger = jasmine.createSpyObj<LoggerService>('LoggerService', ['warn']);
    TestBed.configureTestingModule({
      providers: [{ provide: LoggerService, useValue: logger }]
    });
    fixture = TestBed.createComponent(IconComponent);
    el = fixture.nativeElement;
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const svg = (): SVGElement | null => el.querySelector('svg');

  it('renders the registered icon', () => {
    setup({ name: 'chevron-right' });

    expect(svg()).not.toBeNull();
    expect(svg()!.querySelector('path')!.getAttribute('d')).toBe('M6 12L10 8L6 4');
    expect(el.querySelector('.ui-icon')!.classList).toContain('ui-icon--chevron-right');
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('uses 20px and the current text color by default', () => {
    setup({ name: 'x' });

    expect(svg()!.style.width).toBe('20px');
    expect(svg()!.style.height).toBe('20px');
    expect(svg()!.style.color.toLowerCase()).toBe('currentcolor');
  });

  const sizes: Array<[string, string]> = [['xs', '12px'], ['sm', '16px'], ['md', '20px'], ['lg', '24px'], ['xl', '32px']];

  for (const [size, px] of sizes) {
    it(`renders size "${size}" as ${px}`, () => {
      setup({ name: 'x', size });

      expect(svg()!.style.width).toBe(px);
      expect(svg()!.style.height).toBe(px);
    });
  }

  it('accepts a custom CSS size and color', () => {
    setup({ name: 'x', size: '3rem', color: 'rgb(255, 0, 0)' });

    expect(svg()!.style.width).toBe('3rem');
    expect(svg()!.style.color).toBe('rgb(255, 0, 0)');
  });

  it('renders nothing and logs a warning for an unknown icon', () => {
    setup({ name: 'no-such-icon' });

    expect(svg()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn.calls.mostRecent().args[0]).toContain('no-such-icon');
  });

  it('swaps the drawing when the name changes', () => {
    setup({ name: 'chevron-right' });

    fixture.componentRef.setInput('name', 'chevron-left');
    fixture.detectChanges();

    expect(svg()!.querySelector('path')!.getAttribute('d')).toBe('M10 12L6 8L10 4');
  });

  it('removes the drawing when the name changes to an unknown icon', () => {
    setup({ name: 'chevron-right' });

    fixture.componentRef.setInput('name', 'no-such-icon');
    fixture.detectChanges();

    expect(svg()).toBeNull();
  });

  it('has a drawing for every icon the layout and the building blocks ask for', () => {
    const used = ['x', 'close', 'search', 'clock', 'heart', 'minus', 'plus', 'chevron-left', 'chevron-right',
      'more-vertical', 'pencil', 'trash', 'refresh', 'export'];

    const missing = used.filter(name => !ICON_REGISTRY[name]);

    expect(missing).toEqual([]);
  });
});
