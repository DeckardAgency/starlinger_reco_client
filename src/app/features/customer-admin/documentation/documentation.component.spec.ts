import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { Documentation } from '@core/models/documentation.model';
import { DocumentationComponent } from './documentation.component';
import { NotificationService } from '@core/services/notification.service';

const DOCS_URL = `${environment.apiBaseUrl}/api/v1/documentations`;

function doc(overrides: Partial<Documentation> & { id: number }): Documentation {
  return {
    title: `Article ${overrides.id}`,
    slug: `article-${overrides.id}`,
    excerpt: 'How to replace the filter disc.',
    category: 'Maintenance',
    sortOrder: 0,
    isPublished: true,
    // No UTC offset: parsed as local time, so the rendered day does not depend on the time zone
    createdAt: '2026-03-05T12:00:00',
    updatedAt: '2026-03-07T12:00:00',
    ...overrides
  };
}

describe('DocumentationComponent (customer admin)', () => {
  let fixture: ComponentFixture<DocumentationComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;
  let notifications: jasmine.SpyObj<NotificationService>;

  /** Creates the page; the list request is left open. Call inside fakeAsync. */
  function create(): TestRequest {
    notifications = jasmine.createSpyObj<NotificationService>('NotificationService', ['error']);
    TestBed.configureTestingModule({
      imports: [DocumentationComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: NotificationService, useValue: notifications }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DocumentationComponent);
    el = fixture.nativeElement;
    render();
    return expectList();
  }

  function setup(docs: Documentation[] = [doc({ id: 1 }), doc({ id: 2 })]): void {
    create().flush({ member: docs, totalItems: docs.length });
    render();
  }

  function expectList(): TestRequest {
    return httpMock.expectOne(r => r.url === DOCS_URL && r.method === 'GET');
  }

  function render(): void {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  function cards(): HTMLElement[] {
    return Array.from(el.querySelectorAll<HTMLElement>('.doc-card'));
  }

  function typeSearch(text: string): void {
    const input = el.querySelector<HTMLInputElement>('.search-box input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    render();
  }

  /** Clicks the article card; the content request is left open. */
  function openDoc(id: number): TestRequest {
    cards().find(c => c.querySelector('.doc-title')!.textContent!.trim() === `Article ${id}`)!.click();
    render();
    return httpMock.expectOne(`${DOCS_URL}/${id}`);
  }

  afterEach(() => httpMock.verify());

  describe('article list', () => {
    it('requests the first page of the published articles and shows a loading note meanwhile', fakeAsync(() => {
      const req = create();

      expect(req.request.params.get('page')).toBe('1');
      expect(req.request.params.get('isPublished')).toBe('true');
      expect(req.request.params.has('title')).toBeFalse();
      expect(el.textContent).toContain('Loading documentation...');
      req.flush({ member: [], totalItems: 0 });
    }));

    it('shows title, category, excerpt and last update of each article', fakeAsync(() => {
      setup([doc({ id: 1 }), doc({ id: 2, category: null, excerpt: undefined })]);

      expect(cards().length).toBe(2);
      const first = cards()[0];
      expect(first.querySelector('.doc-title')!.textContent!.trim()).toBe('Article 1');
      expect(first.querySelector('ui-badge')!.textContent!.trim()).toBe('Maintenance');
      expect(first.querySelector('.doc-excerpt')!.textContent!.trim()).toBe('How to replace the filter disc.');
      expect(first.querySelector('.doc-date')!.textContent!.trim()).toBe('Updated: 07/03/2026');
      expect(cards()[1].querySelector('ui-badge')).toBeNull();
      expect(cards()[1].querySelector('.doc-excerpt')).toBeNull();
    }));

    it('derives a plain-text excerpt from the content when the API sends none', fakeAsync(() => {
      setup([doc({ id: 1, excerpt: undefined, content: `<p>Stop the <strong>extruder</strong> first.</p>${'x'.repeat(200)}` })]);

      const excerpt = cards()[0].querySelector('.doc-excerpt')!.textContent!.trim();
      expect(excerpt.startsWith('Stop the extruder first.')).toBeTrue();
      expect(excerpt.endsWith('...')).toBeTrue();
      expect(excerpt.length).toBe(123);
    }));

    it('says so when there are no articles', fakeAsync(() => {
      setup([]);

      expect(el.textContent).toContain('No Documentation Found');
      expect(cards().length).toBe(0);
    }));

    it('says that loading failed, not that there is no documentation, and loads again on Retry', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      create().flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(el.textContent).not.toContain('Loading documentation...');
      expect(el.textContent).not.toContain('No Documentation Found');
      expect(el.querySelector('ui-error-state .ui-empty-state__title')!.textContent!.trim()).toBe('Could not load the documentation');
      expect(cards().length).toBe(0);

      el.querySelector<HTMLButtonElement>('ui-error-state .ui-empty-state__action')!.click();
      expectList().flush({ member: [doc({ id: 1 })], totalItems: 1 });
      render();

      expect(el.querySelector('ui-error-state')).toBeNull();
      expect(cards().length).toBe(1);
    }));
  });

  describe('search', () => {
    it('searches the published articles by title when the search button is clicked', fakeAsync(() => {
      setup();
      typeSearch('filter');

      el.querySelector<HTMLButtonElement>('.search-box ui-button button')!.click();
      render();

      const req = expectList();
      expect(req.request.params.get('title')).toBe('filter');
      expect(req.request.params.get('isPublished')).toBe('true');
      expect(req.request.params.get('page')).toBe('1');
      req.flush({ member: [doc({ id: 2 })], totalItems: 1 });
      render();

      expect(cards().map(c => c.querySelector('.doc-title')!.textContent!.trim())).toEqual(['Article 2']);
    }));

    it('searches when Enter is pressed in the search field', fakeAsync(() => {
      setup();
      typeSearch('filter');

      el.querySelector('.search-box ui-input')!.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
      render();

      const req = expectList();
      expect(req.request.params.get('title')).toBe('filter');
      req.flush({ member: [], totalItems: 0 });
    }));

    it('loads the full list again when the search text is cleared', fakeAsync(() => {
      setup();
      typeSearch('');

      el.querySelector<HTMLButtonElement>('.search-box ui-button button')!.click();
      render();

      const req = expectList();
      expect(req.request.params.has('title')).toBeFalse();
      req.flush({ member: [], totalItems: 0 });
    }));
  });

  describe('article view', () => {
    it('opens the article right away and loads its content', fakeAsync(() => {
      setup();

      const req = openDoc(1);

      expect(req.request.method).toBe('GET');
      expect(el.querySelector('.doc-detail__header h2')!.textContent!.trim()).toBe('Article 1');
      expect(el.querySelector('.doc-detail')!.textContent).toContain('Loading content...');
      req.flush(doc({ id: 1, content: 'Stop the extruder first.' }));
      render();

      expect(el.querySelector('.doc-content')!.textContent!.trim()).toBe('Stop the extruder first.');
      expect(el.querySelector('.doc-detail__footer')!.textContent).toContain('Last updated: 07/03/2026');
    }));

    it('says that there is no content when the article is empty', fakeAsync(() => {
      setup();

      openDoc(1).flush(doc({ id: 1, content: '' }));
      render();

      expect(el.querySelector('.doc-detail')!.textContent).toContain('No content available for this document.');
    }));

    it('stops loading and keeps the article open when the content cannot be loaded', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();

      openDoc(1).flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(el.querySelector('.doc-detail__header h2')!.textContent!.trim()).toBe('Article 1');
      expect(el.querySelector('.doc-detail')!.textContent).not.toContain('Loading content...');
      expect(notifications.error).toHaveBeenCalledOnceWith('The article could not be loaded. Please try again.');
    }));

    it('ignores the content of an article the user has already left for another one', fakeAsync(() => {
      setup();
      const first = openDoc(1);
      el.querySelector<HTMLElement>('.doc-detail-overlay')!.click();
      render();
      const second = openDoc(2);

      first.flush(doc({ id: 1, content: 'Content of article 1' }));
      render();

      expect(el.querySelector('.doc-detail__header h2')!.textContent!.trim()).toBe('Article 2');
      expect(el.querySelector('.doc-detail')!.textContent).not.toContain('Content of article 1');
      second.flush(doc({ id: 2, content: 'Content of article 2' }));
      render();
      expect(el.querySelector('.doc-content')!.textContent!.trim()).toBe('Content of article 2');
    }));

    it('closes on a click outside the article', fakeAsync(() => {
      setup();
      openDoc(1).flush(doc({ id: 1, content: 'Text' }));
      render();

      el.querySelector<HTMLElement>('.doc-detail-overlay')!.click();
      render();

      expect(el.querySelector('.doc-detail')).toBeNull();
    }));

    it('stays open on a click inside the article', fakeAsync(() => {
      setup();
      openDoc(1).flush(doc({ id: 1, content: 'Text' }));
      render();

      el.querySelector<HTMLElement>('.doc-detail')!.click();
      render();

      expect(el.querySelector('.doc-detail')).not.toBeNull();
    }));
  });
});
