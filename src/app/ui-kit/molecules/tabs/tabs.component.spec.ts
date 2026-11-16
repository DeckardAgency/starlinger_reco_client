import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TabItem, TabsComponent } from './tabs.component';

const TABS: TabItem[] = [
  { id: 'all', label: 'All', badge: 12 },
  { id: 'open', label: 'Open', badge: 0 },
  { id: 'closed', label: 'Closed' },
  { id: 'locked', label: 'Locked', disabled: true }
];

describe('TabsComponent', () => {
  let fixture: ComponentFixture<TabsComponent>;
  let el: HTMLElement;
  let tabChange: jasmine.Spy;

  function setup(inputs: Record<string, unknown> = {}): void {
    fixture = TestBed.createComponent(TabsComponent);
    el = fixture.nativeElement;
    tabChange = jasmine.createSpy('tabChange');
    fixture.componentInstance.tabChange.subscribe(tabChange);
    fixture.componentRef.setInput('tabs', TABS);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const tabs = (): HTMLButtonElement[] => Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const tab = (id: string): HTMLButtonElement => el.querySelector<HTMLButtonElement>(`#tab-${id}`)!;
  const selected = (): string[] => tabs().filter(t => t.getAttribute('aria-selected') === 'true').map(t => t.id);

  it('renders one tab per item with its label', () => {
    setup();

    expect(tabs().map(t => t.querySelector('.ui-tabs__tab-label')!.textContent!.trim()))
      .toEqual(['All', 'Open', 'Closed', 'Locked']);
    expect(el.querySelector('[role="tablist"]')).not.toBeNull();
  });

  it('shows a badge when one is given, including zero', () => {
    setup();

    expect(tab('all').querySelector('.ui-tabs__tab-badge')!.textContent!.trim()).toBe('12');
    expect(tab('open').querySelector('.ui-tabs__tab-badge')!.textContent!.trim()).toBe('0');
    expect(tab('closed').querySelector('.ui-tabs__tab-badge')).toBeNull();
  });

  it('marks the active tab', () => {
    setup({ activeTab: 'open' });

    expect(selected()).toEqual(['tab-open']);
    expect(tab('open').classList).toContain('ui-tabs__tab--active');
  });

  it('marks no tab when no active tab is given', () => {
    setup();

    expect(selected()).toEqual([]);
  });

  it('activates the clicked tab and emits its id', () => {
    setup({ activeTab: 'all' });

    tab('closed').click();
    fixture.detectChanges();

    expect(tabChange).toHaveBeenCalledOnceWith('closed');
    expect(selected()).toEqual(['tab-closed']);
  });

  it('follows the active tab set by the host', () => {
    setup({ activeTab: 'all' });

    fixture.componentRef.setInput('activeTab', 'open');
    fixture.detectChanges();

    expect(selected()).toEqual(['tab-open']);
    expect(tabChange).not.toHaveBeenCalled();
  });

  it('does not activate a disabled tab', () => {
    setup({ activeTab: 'all' });

    tab('locked').click();
    fixture.detectChanges();

    expect(tab('locked').disabled).toBeTrue();
    expect(tabChange).not.toHaveBeenCalled();
    expect(selected()).toEqual(['tab-all']);
  });

  it('shows a check mark on the active tab in the underline variant only', () => {
    setup({ activeTab: 'all', variant: 'underline' });

    expect(tab('all').querySelector('.ui-tabs__tab-checkmark')).not.toBeNull();
    expect(tab('open').querySelector('.ui-tabs__tab-checkmark')).toBeNull();
  });

  it('shows no check mark in the default variant', () => {
    setup({ activeTab: 'all' });

    expect(el.querySelector('.ui-tabs__tab-checkmark')).toBeNull();
  });

  it('links each tab to its panel', () => {
    setup();

    expect(tab('all').getAttribute('aria-controls')).toBe('panel-all');
  });
});
