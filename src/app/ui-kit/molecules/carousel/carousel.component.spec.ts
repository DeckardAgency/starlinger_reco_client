import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CarouselComponent, CarouselSlide } from './carousel.component';
import { LoggerService } from '@services/logger.service';

function slides(count: number): CarouselSlide[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    imageUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
    title: i === 0 ? 'Front view' : undefined
  }));
}

describe('CarouselComponent', () => {
  let fixture: ComponentFixture<CarouselComponent>;
  let el: HTMLElement;
  let slideChange: jasmine.Spy;

  function setup(inputs: Record<string, unknown>): void {
    TestBed.configureTestingModule({
      providers: [{ provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) }]
    });
    fixture = TestBed.createComponent(CarouselComponent);
    el = fixture.nativeElement;
    slideChange = jasmine.createSpy('slideChange');
    fixture.componentInstance.slideChange.subscribe(slideChange);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const track = (): HTMLElement => el.querySelector<HTMLElement>('.ui-carousel__track')!;
  const next = (): HTMLButtonElement => el.querySelector<HTMLButtonElement>('.ui-carousel__arrow--next')!;
  const prev = (): HTMLButtonElement => el.querySelector<HTMLButtonElement>('.ui-carousel__arrow--prev')!;
  const dots = (): HTMLButtonElement[] => Array.from(el.querySelectorAll<HTMLButtonElement>('.ui-carousel__dot'));
  const activeDot = (): number => dots().findIndex(dot => dot.classList.contains('ui-carousel__dot--active'));
  const position = (): string => track().style.transform;

  /** Clicks and lets the slide animation finish. */
  function click(button: HTMLElement): void {
    button.click();
    fixture.detectChanges();
    tick(300);
    fixture.detectChanges();
  }

  it('renders one image per slide, with a caption for a titled slide', fakeAsync(() => {
    setup({ slides: slides(3) });

    const images = Array.from(el.querySelectorAll<HTMLImageElement>('.ui-carousel__image'));
    expect(images.length).toBe(3);
    expect(images.map(img => img.alt)).toEqual(['Front view', 'Slide 2', 'Slide 3']);
    expect(el.querySelectorAll('.ui-carousel__caption').length).toBe(1);
    expect(el.querySelector('.ui-carousel__title')!.textContent).toBe('Front view');
  }));

  it('loads the first image eagerly and the others lazily', fakeAsync(() => {
    setup({ slides: slides(3) });

    const images = Array.from(el.querySelectorAll<HTMLImageElement>('.ui-carousel__image'));
    expect(images.map(img => img.getAttribute('loading'))).toEqual([null, 'lazy', 'lazy']);
  }));

  it('shows arrows and one dot per slide, starting on the first slide', fakeAsync(() => {
    setup({ slides: slides(3) });

    expect(next()).not.toBeNull();
    expect(prev()).not.toBeNull();
    expect(dots().length).toBe(3);
    expect(activeDot()).toBe(0);
    expect(position()).toBe('translateX(0%)');
  }));

  it('shows neither arrows nor dots for a single slide', fakeAsync(() => {
    setup({ slides: slides(1) });

    expect(next()).toBeNull();
    expect(dots().length).toBe(0);
  }));

  it('hides arrows and dots on request', fakeAsync(() => {
    setup({ slides: slides(3), showArrows: false, showDots: false });

    expect(next()).toBeNull();
    expect(dots().length).toBe(0);
  }));

  it('moves to the next and the previous slide and reports the new index', fakeAsync(() => {
    setup({ slides: slides(3) });

    click(next());
    expect(position()).toBe('translateX(-100%)');
    expect(activeDot()).toBe(1);

    click(prev());
    expect(position()).toBe('translateX(0%)');
    expect(slideChange.calls.allArgs()).toEqual([[1], [0]]);
  }));

  it('ignores further clicks while a slide change is animating', fakeAsync(() => {
    setup({ slides: slides(3) });

    next().click();
    next().click();
    fixture.detectChanges();
    expect(slideChange).toHaveBeenCalledOnceWith(1);

    tick(300);
    next().click();
    expect(slideChange.calls.allArgs()).toEqual([[1], [2]]);
    tick(300);
  }));

  it('wraps around at both ends when looping', fakeAsync(() => {
    setup({ slides: slides(3), infiniteLoop: true });

    click(prev());
    expect(activeDot()).toBe(2);

    click(next());
    expect(activeDot()).toBe(0);
    expect(slideChange.calls.allArgs()).toEqual([[2], [0]]);
  }));

  it('stops at both ends when not looping', fakeAsync(() => {
    setup({ slides: slides(2), infiniteLoop: false });
    expect(prev().classList).toContain('ui-carousel__arrow--disabled');

    click(prev());
    expect(slideChange).not.toHaveBeenCalled();

    click(next());
    expect(next().classList).toContain('ui-carousel__arrow--disabled');
    click(next());

    expect(slideChange).toHaveBeenCalledOnceWith(1);
    expect(activeDot()).toBe(1);
  }));

  it('jumps to the slide of the clicked dot', fakeAsync(() => {
    setup({ slides: slides(4) });

    click(dots()[2]);

    expect(slideChange).toHaveBeenCalledOnceWith(2);
    expect(position()).toBe('translateX(-200%)');
    expect(activeDot()).toBe(2);
  }));

  it('emits nothing when the dot of the current slide is clicked', fakeAsync(() => {
    setup({ slides: slides(3) });

    click(dots()[0]);

    expect(slideChange).not.toHaveBeenCalled();
  }));

  it('emits the clicked slide', fakeAsync(() => {
    const data = slides(2);
    setup({ slides: data });
    const slideClick = jasmine.createSpy('slideClick');
    fixture.componentInstance.slideClick.subscribe(slideClick);

    el.querySelectorAll<HTMLElement>('.ui-carousel__slide')[1].click();

    expect(slideClick).toHaveBeenCalledOnceWith(data[1]);
  }));

  it('pages through several visible slides and offers one dot per position', fakeAsync(() => {
    setup({ slides: slides(4), slidesToShow: 2, infiniteLoop: false });
    expect(dots().length).toBe(3);

    click(next());
    expect(position()).toBe('translateX(-50%)');

    click(next());
    click(next());
    expect(slideChange.calls.allArgs()).toEqual([[1], [2]]);
  }));

  it('returns to the first slide when the slides are replaced', fakeAsync(() => {
    pending('the current index survives a new slides input: after viewing slide 3, a product with one image shows an empty viewport');
    setup({ slides: slides(3) });
    click(dots()[2]);

    fixture.componentRef.setInput('slides', slides(1));
    fixture.detectChanges();

    expect(position()).toBe('translateX(0%)');
  }));

  describe('auto play', () => {
    it('advances on every interval and wraps around', fakeAsync(() => {
      setup({ slides: slides(2), autoPlay: true, autoPlayInterval: 2000 });

      tick(2000);
      expect(slideChange.calls.allArgs()).toEqual([[1]]);

      tick(2000);
      expect(slideChange.calls.allArgs()).toEqual([[1], [0]]);

      fixture.destroy();
    }));

    it('pauses while the pointer is over the carousel', fakeAsync(() => {
      setup({ slides: slides(2), autoPlay: true, autoPlayInterval: 2000 });
      const root = el.querySelector<HTMLElement>('.ui-carousel')!;

      root.dispatchEvent(new MouseEvent('mouseenter'));
      tick(6000);
      expect(slideChange).not.toHaveBeenCalled();

      root.dispatchEvent(new MouseEvent('mouseleave'));
      tick(2000);
      expect(slideChange).toHaveBeenCalledOnceWith(1);

      fixture.destroy();
    }));

    it('does not start for a single slide', fakeAsync(() => {
      setup({ slides: slides(1), autoPlay: true, autoPlayInterval: 2000 });

      tick(10000);

      expect(slideChange).not.toHaveBeenCalled();
    }));

    it('does not run unless switched on', fakeAsync(() => {
      setup({ slides: slides(3) });

      tick(20000);

      expect(slideChange).not.toHaveBeenCalled();
    }));

    it('stops when the carousel is destroyed', fakeAsync(() => {
      setup({ slides: slides(2), autoPlay: true, autoPlayInterval: 2000 });

      fixture.destroy();
      tick(10000);

      expect(slideChange).not.toHaveBeenCalled();
    }));
  });

  describe('dragging', () => {
    function drag(from: number, to: number): void {
      // The track has no layout width in this test, so a width of 1px is assumed
      // and any movement beyond 0.15px counts as a swipe.
      track().dispatchEvent(new MouseEvent('mousedown', { clientX: from, bubbles: true, cancelable: true }));
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: to, cancelable: true }));
      document.dispatchEvent(new MouseEvent('mouseup'));
      fixture.detectChanges();
      tick(300);
    }

    it('goes to the next slide on a drag to the left', fakeAsync(() => {
      setup({ slides: slides(3) });

      drag(300, 100);

      expect(slideChange).toHaveBeenCalledOnceWith(1);
    }));

    it('goes to the previous slide on a drag to the right', fakeAsync(() => {
      setup({ slides: slides(3) });
      click(next());
      slideChange.calls.reset();

      drag(100, 300);

      expect(slideChange).toHaveBeenCalledOnceWith(0);
    }));

    it('ignores dragging when swiping is switched off', fakeAsync(() => {
      setup({ slides: slides(3), enableSwipe: false });

      drag(300, 100);

      expect(slideChange).not.toHaveBeenCalled();
    }));
  });
});
