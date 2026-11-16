import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { RecentSearchItem, SearchComponent, SearchSuggestion } from './search.component';
import { LoggerService } from '@services/logger.service';

const SUGGESTIONS: SearchSuggestion[] = [
  { id: '1', label: 'Power Panel T30', description: 'Spare part', type: 'Part' },
  { id: '2', label: 'Power Supply 24V', type: 'Part' },
  { id: '3', label: 'Pressure Sensor' }
];

const RECENT: RecentSearchItem[] = [
  { query: 'gearbox', timestamp: 1 },
  { query: 'heater band', timestamp: 2 }
];

describe('SearchComponent', () => {
  let fixture: ComponentFixture<SearchComponent>;
  let el: HTMLElement;
  let search: jasmine.Spy;
  let queryChange: jasmine.Spy;

  function setup(inputs: Record<string, unknown> = {}): void {
    TestBed.configureTestingModule({
      providers: [{ provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) }]
    });
    fixture = TestBed.createComponent(SearchComponent);
    el = fixture.nativeElement;
    search = jasmine.createSpy('search');
    queryChange = jasmine.createSpy('queryChange');
    fixture.componentInstance.search.subscribe(search);
    fixture.componentInstance.queryChange.subscribe(queryChange);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    document.body.appendChild(el);
    render();
  }

  afterEach(() => el.remove());

  /** Renders and lets ngModel write the query back to the field. */
  function render(): void {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  const field = (): HTMLInputElement => el.querySelector('input.ui-search__input')!;
  const items = (): HTMLElement[] => Array.from(el.querySelectorAll<HTMLElement>('.ui-search__item'));
  const labels = (): string[] => items().map(i => i.querySelector('.ui-search__item-label')!.textContent!.trim());
  const activeLabel = (): string | undefined =>
    el.querySelector('.ui-search__item--active .ui-search__item-label')?.textContent?.trim();

  function type(value: string): void {
    field().value = value;
    field().dispatchEvent(new Event('input'));
    render();
  }

  function press(key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    field().dispatchEvent(event);
    render();
    return event;
  }

  describe('query', () => {
    it('emits every keystroke as a query change', fakeAsync(() => {
      setup();

      type('p');
      type('pa');

      expect(queryChange.calls.allArgs()).toEqual([['p'], ['pa']]);
      tick(300);
    }));

    it('emits a search only after typing pauses for the debounce time', fakeAsync(() => {
      setup();

      type('pa');
      tick(200);
      type('pan');
      tick(299);
      expect(search).not.toHaveBeenCalled();

      tick(1);
      expect(search).toHaveBeenCalledOnceWith('pan');
    }));

    it('honours a custom debounce time', fakeAsync(() => {
      setup({ debounceMs: 50 });

      type('pan');
      tick(50);

      expect(search).toHaveBeenCalledOnceWith('pan');
    }));

    it('does not search for a query shorter than the minimum length', fakeAsync(() => {
      setup();

      type('p');
      tick(300);

      expect(search).not.toHaveBeenCalled();
      expect(el.querySelector('.ui-search__dropdown')).toBeNull();
    }));

    it('honours a custom minimum length', fakeAsync(() => {
      setup({ minLength: 4 });

      type('pan');
      tick(300);
      expect(search).not.toHaveBeenCalled();

      type('pane');
      tick(300);
      expect(search).toHaveBeenCalledOnceWith('pane');
    }));

    it('does not repeat the search when the same query is typed again', fakeAsync(() => {
      setup();

      type('pan');
      tick(300);
      type('pane');
      type('pan');
      tick(300);

      expect(search).toHaveBeenCalledOnceWith('pan');
    }));

    it('searches at once when Enter is pressed', fakeAsync(() => {
      setup();
      type('pan');
      tick(300);
      search.calls.reset();

      const event = press('Enter');

      expect(search).toHaveBeenCalledOnceWith('pan');
      expect(event.defaultPrevented).toBeTrue();
    }));

    it('does not search on Enter for a query shorter than the minimum length', fakeAsync(() => {
      setup();
      type('p');

      press('Enter');
      tick(300);

      expect(search).not.toHaveBeenCalled();
    }));
  });

  describe('field decorations', () => {
    it('shows the keyboard shortcut hint while the field is empty', fakeAsync(() => {
      setup({ placeholder: 'Search' });

      expect(field().placeholder).toBe('Search');
      expect(el.querySelector('.ui-search__shortcut')!.textContent).toContain('K');
      expect(el.querySelector('.ui-search__clear')).toBeNull();
    }));

    it('swaps the shortcut hint for a clear button once something is typed', fakeAsync(() => {
      setup();

      type('pan');

      expect(el.querySelector('.ui-search__shortcut')).toBeNull();
      expect(el.querySelector('.ui-search__clear')).not.toBeNull();
      tick(300);
    }));

    it('empties and focuses the field from the clear button', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });
      type('pan');
      tick(300);
      queryChange.calls.reset();

      el.querySelector<HTMLButtonElement>('.ui-search__clear')!.click();
      render();

      expect(field().value).toBe('');
      expect(queryChange).toHaveBeenCalledOnceWith('');
      expect(document.activeElement).toBe(field());
      expect(el.querySelector('.ui-search__dropdown')).toBeNull();
    }));

    it('hides the shortcut hint on request', fakeAsync(() => {
      setup({ showShortcut: false });

      expect(el.querySelector('.ui-search__shortcut')).toBeNull();
    }));

    it('shows a spinner instead of the clear button and the results while loading', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });
      type('pan');
      tick(300);

      fixture.componentRef.setInput('loading', true);
      render();

      expect(el.querySelector('ui-spinner')).not.toBeNull();
      expect(el.querySelector('.ui-search__clear')).toBeNull();
      expect(items().length).toBe(0);
    }));

    it('disables the field on request', fakeAsync(() => {
      setup({ disabled: true });

      expect(field().disabled).toBeTrue();
    }));

    it('focuses the field on Ctrl+K and on Cmd+K', fakeAsync(() => {
      setup();
      const ctrl = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });

      document.dispatchEvent(ctrl);
      expect(document.activeElement).toBe(field());
      expect(ctrl.defaultPrevented).toBeTrue();

      field().blur();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));
      expect(document.activeElement).toBe(field());
    }));

    it('ignores a plain K and other shortcuts', fakeAsync(() => {
      setup();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true }));

      expect(document.activeElement).not.toBe(field());
    }));
  });

  describe('suggestions', () => {
    it('lists the suggestions with description and type once the query is long enough', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });

      type('po');

      expect(labels()).toEqual(['Power Panel T30', 'Power Supply 24V', 'Pressure Sensor']);
      expect(items()[0].querySelector('.ui-search__item-description')!.textContent!.trim()).toBe('Spare part');
      expect(items()[0].querySelector('.ui-search__item-type')!.textContent!.trim()).toBe('Part');
      expect(items()[2].querySelector('.ui-search__item-description')).toBeNull();
      expect(items()[2].querySelector('.ui-search__item-type')).toBeNull();
      tick(300);
    }));

    it('limits the list to the maximum number of suggestions', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS, maxSuggestions: 2 });

      type('po');

      expect(labels()).toEqual(['Power Panel T30', 'Power Supply 24V']);
      tick(300);
    }));

    it('says so when nothing matches', fakeAsync(() => {
      setup({ suggestions: [], emptyMessage: 'No parts found' });

      type('zzz');

      expect(items().length).toBe(0);
      expect(el.querySelector('.ui-search__empty-text')!.textContent).toBe('No parts found');
      tick(300);
    }));

    it('picks the clicked suggestion: emits it, fills the field and closes the list', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });
      const suggestionSelect = jasmine.createSpy('suggestionSelect');
      fixture.componentInstance.suggestionSelect.subscribe(suggestionSelect);
      type('po');
      tick(300);

      items()[1].click();
      render();

      expect(suggestionSelect).toHaveBeenCalledOnceWith(SUGGESTIONS[1]);
      expect(field().value).toBe('Power Supply 24V');
      expect(el.querySelector('.ui-search__dropdown')).toBeNull();
    }));

    it('moves through the list with the arrow keys without leaving it', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });
      type('po');
      tick(300);
      expect(activeLabel()).toBeUndefined();

      press('ArrowDown');
      expect(activeLabel()).toBe('Power Panel T30');

      press('ArrowDown');
      press('ArrowDown');
      press('ArrowDown');
      expect(activeLabel()).toBe('Pressure Sensor');

      press('ArrowUp');
      expect(activeLabel()).toBe('Power Supply 24V');

      press('ArrowUp');
      press('ArrowUp');
      press('ArrowUp');
      expect(activeLabel()).toBeUndefined();
    }));

    it('picks the highlighted suggestion on Enter instead of searching', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });
      const suggestionSelect = jasmine.createSpy('suggestionSelect');
      fixture.componentInstance.suggestionSelect.subscribe(suggestionSelect);
      type('po');
      tick(300);
      search.calls.reset();

      press('ArrowDown');
      press('Enter');

      expect(suggestionSelect).toHaveBeenCalledOnceWith(SUGGESTIONS[0]);
      expect(search).not.toHaveBeenCalled();
      expect(field().value).toBe('Power Panel T30');
    }));

    it('closes the list on Escape', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });
      type('po');
      tick(300);

      press('Escape');

      expect(el.querySelector('.ui-search__dropdown')).toBeNull();
      expect(field().value).toBe('po');
    }));

    it('closes the list on a click outside, and keeps it on a click inside', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });
      type('po');
      tick(300);

      field().click();
      render();
      expect(items().length).toBe(3);

      document.body.click();
      render();
      expect(el.querySelector('.ui-search__dropdown')).toBeNull();
    }));

    it('reopens the list when the field regains focus', fakeAsync(() => {
      setup({ suggestions: SUGGESTIONS });
      type('po');
      tick(300);
      press('Escape');

      field().dispatchEvent(new FocusEvent('focus'));
      render();

      expect(items().length).toBe(3);
    }));
  });

  describe('recent searches', () => {
    it('are offered when the empty field gets focus', fakeAsync(() => {
      setup({ recentSearches: RECENT });
      expect(el.querySelector('.ui-search__dropdown')).toBeNull();

      field().dispatchEvent(new FocusEvent('focus'));
      render();

      expect(el.querySelector('.ui-search__dropdown-title')!.textContent).toBe('Recent Searches');
      expect(labels()).toEqual(['gearbox', 'heater band']);
    }));

    it('are not offered when switched off', fakeAsync(() => {
      setup({ recentSearches: RECENT, showRecentSearches: false });

      field().dispatchEvent(new FocusEvent('focus'));
      render();

      expect(el.querySelector('.ui-search__dropdown')).toBeNull();
    }));

    it('give way to the suggestions once a query is typed', fakeAsync(() => {
      setup({ recentSearches: RECENT, suggestions: SUGGESTIONS });
      field().dispatchEvent(new FocusEvent('focus'));
      render();

      type('po');

      expect(el.querySelector('.ui-search__dropdown-title')).toBeNull();
      expect(labels()).toEqual(['Power Panel T30', 'Power Supply 24V', 'Pressure Sensor']);
      tick(300);
    }));

    it('run the clicked search again: emits it, fills the field and searches', fakeAsync(() => {
      setup({ recentSearches: RECENT });
      const recentSearchSelect = jasmine.createSpy('recentSearchSelect');
      fixture.componentInstance.recentSearchSelect.subscribe(recentSearchSelect);
      field().dispatchEvent(new FocusEvent('focus'));
      render();

      items()[1].click();
      render();
      tick(300);

      expect(recentSearchSelect).toHaveBeenCalledOnceWith(RECENT[1]);
      expect(field().value).toBe('heater band');
      expect(search).toHaveBeenCalledOnceWith('heater band');
      expect(el.querySelector('.ui-search__dropdown-title')).toBeNull();
    }));

    it('can be picked with the keyboard', fakeAsync(() => {
      setup({ recentSearches: RECENT });
      const recentSearchSelect = jasmine.createSpy('recentSearchSelect');
      fixture.componentInstance.recentSearchSelect.subscribe(recentSearchSelect);
      field().dispatchEvent(new FocusEvent('focus'));
      render();

      press('ArrowDown');
      press('Enter');
      tick(300);

      expect(recentSearchSelect).toHaveBeenCalledOnceWith(RECENT[0]);
    }));

    it('ask the host to forget them from the Clear button and close the list', fakeAsync(() => {
      setup({ recentSearches: RECENT });
      const clearRecentSearches = jasmine.createSpy('clearRecentSearches');
      fixture.componentInstance.clearRecentSearches.subscribe(clearRecentSearches);
      field().dispatchEvent(new FocusEvent('focus'));
      render();

      el.querySelector<HTMLButtonElement>('.ui-search__dropdown-clear')!.click();
      render();

      expect(clearRecentSearches).toHaveBeenCalledTimes(1);
      expect(el.querySelector('.ui-search__dropdown')).toBeNull();
    }));
  });

  it('emits focus and blur of the field', fakeAsync(() => {
    setup();
    const focus = jasmine.createSpy('focus');
    const blur = jasmine.createSpy('blur');
    fixture.componentInstance.focus.subscribe(focus);
    fixture.componentInstance.blur.subscribe(blur);

    field().dispatchEvent(new FocusEvent('focus'));
    field().dispatchEvent(new FocusEvent('blur'));

    expect(focus).toHaveBeenCalledTimes(1);
    expect(blur).toHaveBeenCalledTimes(1);
  }));
});
