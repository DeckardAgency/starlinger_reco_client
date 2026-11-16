import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { environment } from '@env/environment';
import { SupportTicket } from '@core/models/support-ticket.model';
import { SupportComponent } from './support.component';

const TICKETS_URL = `${environment.apiBaseUrl}/api/v1/support_tickets`;

function ticket(overrides: Partial<SupportTicket> & { id: number }): SupportTicket {
  return {
    '@id': `/api/v1/support_tickets/${overrides.id}`,
    '@type': 'SupportTicket',
    subject: `Ticket ${overrides.id}`,
    message: 'The extruder reports error E42.',
    urgency: 'medium',
    status: 'open',
    // No UTC offset: parsed as local time, so the rendered day does not depend on the time zone
    createdAt: '2026-03-05T12:00:00',
    updatedAt: '2026-03-05T12:00:00',
    ...overrides
  };
}

describe('SupportComponent (customer)', () => {
  let fixture: ComponentFixture<SupportComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;

  /** Creates the page; the list request is left open. Call inside fakeAsync. */
  function create(): TestRequest {
    TestBed.configureTestingModule({
      imports: [SupportComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations()]
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SupportComponent);
    el = fixture.nativeElement;
    render();
    return httpMock.expectOne(r => r.url === TICKETS_URL && r.method === 'GET');
  }

  function setup(tickets: SupportTicket[] = []): void {
    create().flush({ member: tickets, totalItems: tickets.length });
    render();
  }

  function render(): void {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  function click(label: string): void {
    const button = Array.from(el.querySelectorAll<HTMLButtonElement>('ui-button button'))
      .find(b => b.textContent!.trim() === label);
    if (!button) {
      throw new Error(`No "${label}" button`);
    }
    button.click();
    render();
  }

  function cards(): HTMLElement[] {
    return Array.from(el.querySelectorAll<HTMLElement>('.ticket-card'));
  }

  function cardBadges(card: HTMLElement): string[] {
    return Array.from(card.querySelectorAll('ui-badge')).map(b => b.textContent!.trim());
  }

  function drawerOpen(): boolean {
    return el.querySelector('.ui-drawer__panel') !== null;
  }

  function subjectInput(): HTMLInputElement {
    return el.querySelector<HTMLInputElement>('input[placeholder="Brief description of your issue"]')!;
  }

  function messageInput(): HTMLTextAreaElement {
    return el.querySelector<HTMLTextAreaElement>('textarea.message-textarea')!;
  }

  function fillForm(subject: string, message: string, urgency?: 'low' | 'medium' | 'high'): void {
    subjectInput().value = subject;
    subjectInput().dispatchEvent(new Event('input'));
    messageInput().value = message;
    messageInput().dispatchEvent(new Event('input'));
    if (urgency) {
      const select = el.querySelector<HTMLSelectElement>('.drawer-form select')!;
      select.value = urgency;
      select.dispatchEvent(new Event('change'));
    }
    render();
  }

  /** Opens the form, fills it in, submits and returns the open create request. */
  function submitTicket(subject = 'Screw worn out', message = 'Please advise on a replacement.', urgency?: 'low' | 'medium' | 'high'): TestRequest {
    click('New Ticket');
    fillForm(subject, message, urgency);
    click('Submit Ticket');
    return httpMock.expectOne(r => r.url === TICKETS_URL && r.method === 'POST');
  }

  function fieldErrors(): string[] {
    return Array.from(el.querySelectorAll('.drawer-form .ui-form-field__error')).map(e => e.textContent!.trim());
  }

  function detailRows(): Record<string, string> {
    const rows: Record<string, string> = {};
    el.querySelectorAll('.ticket-detail .detail-row').forEach(row => {
      const label = row.querySelector('.detail-label')!.textContent!.trim();
      rows[label] = row.textContent!.replace(label, '').replace(/\s+/g, ' ').trim();
    });
    return rows;
  }

  afterEach(() => httpMock.verify());

  describe('ticket list', () => {
    it('requests the first page of the tickets and shows a loading note meanwhile', fakeAsync(() => {
      const req = create();

      expect(req.request.params.get('page')).toBe('1');
      expect(el.textContent).toContain('Loading support tickets...');
      req.flush({ member: [], totalItems: 0 });
    }));

    it('shows number, subject, message, urgency, status and creation date of each ticket', fakeAsync(() => {
      setup([
        ticket({ id: 5, subject: 'Extruder stops', urgency: 'high', status: 'in_progress' }),
        ticket({ id: 4, subject: 'Invoice question', urgency: 'low', status: 'resolved' })
      ]);

      expect(el.textContent).not.toContain('Loading support tickets...');
      expect(cards().length).toBe(2);
      const first = cards()[0];
      expect(first.querySelector('.ticket-id')!.textContent!.trim()).toBe('#5');
      expect(first.querySelector('.ticket-subject')!.textContent!.trim()).toBe('Extruder stops');
      expect(first.querySelector('.ticket-message')!.textContent!.trim()).toBe('The extruder reports error E42.');
      expect(cardBadges(first)).toEqual(['High', 'In Progress']);
      expect(first.querySelector('.ticket-date')!.textContent!.trim()).toBe('05/03/2026');
      expect(cardBadges(cards()[1])).toEqual(['Low', 'Resolved']);
    }));

    it('labels open and closed tickets', fakeAsync(() => {
      setup([ticket({ id: 1, status: 'open' }), ticket({ id: 2, status: 'closed' })]);

      expect(cardBadges(cards()[0])).toEqual(['Medium', 'Open']);
      expect(cardBadges(cards()[1])).toEqual(['Medium', 'Closed']);
    }));

    it('invites the user to create the first ticket when there are none', fakeAsync(() => {
      setup([]);

      expect(el.textContent).toContain("You haven't created any support tickets yet.");

      click('Create Your First Ticket');

      expect(drawerOpen()).toBeTrue();
    }));

    it('says that loading failed, not that there are no tickets, and loads again on Retry', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      create().flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(el.textContent).not.toContain('Loading support tickets...');
      expect(el.textContent).not.toContain('No Support Tickets');
      expect(el.querySelector('ui-error-state .ui-empty-state__title')!.textContent!.trim()).toBe('Could not load your support tickets');
      expect(cards().length).toBe(0);

      el.querySelector<HTMLButtonElement>('ui-error-state .ui-empty-state__action')!.click();
      httpMock.expectOne(r => r.url === TICKETS_URL && r.method === 'GET').flush({ member: [ticket({ id: 5 })], totalItems: 1 });
      render();

      expect(el.querySelector('ui-error-state')).toBeNull();
      expect(cards().length).toBe(1);
    }));

    it('loads the list again when the browser tab regains focus', fakeAsync(() => {
      setup([ticket({ id: 5, status: 'open' })]);

      window.dispatchEvent(new Event('focus'));
      httpMock.expectOne(r => r.url === TICKETS_URL && r.method === 'GET')
        .flush({ member: [ticket({ id: 5, status: 'resolved' })], totalItems: 1 });
      render();

      expect(cardBadges(cards()[0])).toEqual(['Medium', 'Resolved']);
    }));
  });

  describe('ticket details', () => {
    /** Clicks the ticket card; the refresh request is left open. */
    function clickCard(id: number): TestRequest {
      cards().find(c => c.querySelector('.ticket-id')!.textContent!.trim() === `#${id}`)!.click();
      render();
      return httpMock.expectOne(`${TICKETS_URL}/${id}`);
    }

    function openDetail(id: number): void {
      clickCard(id).flush(ticket({ id }));
      render();
    }

    it('shows subject, status, urgency, date and message of the clicked ticket right away', fakeAsync(() => {
      setup([ticket({ id: 5, subject: 'Extruder stops', urgency: 'high', status: 'in_progress' })]);

      const refresh = clickCard(5);

      expect(el.querySelector('.ticket-detail__header h2')!.textContent!.trim()).toBe('Ticket #5');
      expect(detailRows()).toEqual({
        Subject: 'Extruder stops',
        Status: 'In Progress',
        Urgency: 'High',
        Created: '05/03/2026',
        Message: 'The extruder reports error E42.'
      });
      expect(refresh.request.method).toBe('GET');
      refresh.flush(ticket({ id: 5, subject: 'Extruder stops', urgency: 'high', status: 'in_progress' }));
    }));

    it('refreshes the opened ticket from the server, in the details and in the list', fakeAsync(() => {
      setup([ticket({ id: 5, status: 'open' })]);

      clickCard(5).flush(ticket({ id: 5, status: 'resolved' }));
      render();

      expect(detailRows()['Status']).toBe('Resolved');
      expect(cardBadges(cards()[0])).toEqual(['Medium', 'Resolved']);
    }));

    it('keeps showing the list version when the refresh fails', fakeAsync(() => {
      setup([ticket({ id: 5, status: 'open' })]);

      clickCard(5).flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(detailRows()['Status']).toBe('Open');
    }));

    it('closes the details on a click outside the dialog', fakeAsync(() => {
      setup([ticket({ id: 5 })]);
      openDetail(5);

      el.querySelector<HTMLElement>('.ticket-detail-overlay')!.click();
      render();

      expect(el.querySelector('.ticket-detail')).toBeNull();
    }));

    it('keeps the details open on a click inside the dialog', fakeAsync(() => {
      setup([ticket({ id: 5 })]);
      openDetail(5);

      el.querySelector<HTMLElement>('.ticket-detail')!.click();
      render();

      expect(el.querySelector('.ticket-detail')).not.toBeNull();
    }));
  });

  describe('new ticket', () => {
    it('opens an empty form with medium urgency', fakeAsync(() => {
      setup();

      click('New Ticket');

      expect(drawerOpen()).toBeTrue();
      expect(el.querySelector('.ui-drawer__title')!.textContent!.trim()).toBe('Create Support Ticket');
      expect(subjectInput().value).toBe('');
      expect(messageInput().value).toBe('');
      expect(el.querySelector<HTMLSelectElement>('.drawer-form select')!.value).toBe('medium');
    }));

    it('posts subject, message and urgency as multipart form data', fakeAsync(() => {
      setup();

      const req = submitTicket('Screw worn out', 'Please advise on a replacement.', 'high');

      const body = req.request.body as FormData;
      expect(body instanceof FormData).toBeTrue();
      expect(body.get('subject')).toBe('Screw worn out');
      expect(body.get('message')).toBe('Please advise on a replacement.');
      expect(body.get('urgency')).toBe('high');
      expect(body.has('attachment')).toBeFalse();
      // The browser has to set the multipart boundary itself
      expect(req.request.headers.has('Content-Type')).toBeFalse();
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      req.flush(ticket({ id: 9, subject: 'Screw worn out', urgency: 'high' }));
    }));

    it('sends medium urgency when the user does not change it', fakeAsync(() => {
      setup();

      const req = submitTicket();

      expect((req.request.body as FormData).get('urgency')).toBe('medium');
      req.flush(ticket({ id: 9 }));
    }));

    it('puts the created ticket on top of the list and closes the form', fakeAsync(() => {
      setup([ticket({ id: 5, subject: 'Older ticket' })]);

      submitTicket('Screw worn out').flush(ticket({ id: 9, subject: 'Screw worn out', urgency: 'medium', status: 'open' }));
      render();

      expect(drawerOpen()).toBeFalse();
      expect(cards().map(c => c.querySelector('.ticket-subject')!.textContent!.trim())).toEqual(['Screw worn out', 'Older ticket']);
      expect(cardBadges(cards()[0])).toEqual(['Medium', 'Open']);
    }));

    it('starts with an empty form again after a ticket was created', fakeAsync(() => {
      setup();
      submitTicket('Screw worn out').flush(ticket({ id: 9 }));
      render();

      click('New Ticket');

      expect(subjectInput().value).toBe('');
      expect(messageInput().value).toBe('');
    }));

    it('keeps the form open with the typed text when the ticket cannot be created', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();

      submitTicket('Screw worn out', 'Please advise.').flush({ detail: 'Server error' }, { status: 500, statusText: 'Server Error' });
      render();

      expect(drawerOpen()).toBeTrue();
      expect(subjectInput().value).toBe('Screw worn out');
      expect(messageInput().value).toBe('Please advise.');
      expect(cards().length).toBe(0);
    }));

    it('sends nothing while the required subject and message are empty', fakeAsync(() => {
      setup();
      click('New Ticket');

      click('Submit Ticket');

      httpMock.expectNone(r => r.method === 'POST');
      expect(drawerOpen()).toBeTrue();
      expect(fieldErrors()).toEqual(['Subject is required', 'Message is required']);
    }));

    it('names a subject or message that is too short and sends nothing', fakeAsync(() => {
      setup();
      click('New Ticket');
      fillForm('Hi', 'Too short');

      click('Submit Ticket');

      httpMock.expectNone(r => r.method === 'POST');
      expect(fieldErrors()).toEqual([
        'Subject must be between 3 and 255 characters long',
        'Message must be at least 10 characters long'
      ]);
    }));

    it('removes the message of a field once it is edited', fakeAsync(() => {
      setup();
      click('New Ticket');
      click('Submit Ticket');

      subjectInput().value = 'Screw worn out';
      subjectInput().dispatchEvent(new Event('input'));
      render();

      expect(fieldErrors()).toEqual(['Message is required']);
    }));

    it('shows the messages of a 422 answer next to their fields and keeps the form open', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();

      submitTicket().flush({
        detail: 'subject: Subject is too generic\nmachine: Unknown machine',
        violations: [
          { propertyPath: 'subject', message: 'Subject is too generic' },
          { propertyPath: 'machine', message: 'Unknown machine' }
        ]
      }, { status: 422, statusText: 'Unprocessable Content' });
      render();

      expect(drawerOpen()).toBeTrue();
      expect(fieldErrors()).toEqual(['Subject is too generic']);
      expect(el.querySelector('.form-error')!.textContent!.trim()).toBe('Unknown machine');
    }));

    it('tells the user when the ticket cannot be created for another reason', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup();

      submitTicket().flush({ detail: 'Server error' }, { status: 500, statusText: 'Server Error' });
      render();

      expect(el.querySelector('.form-error')!.textContent!.trim()).toBe('The ticket could not be created. Please try again.');
    }));

    it('sends the ticket once while the request is in flight', fakeAsync(() => {
      setup();
      const req = submitTicket();

      click('Submit Ticket');

      expect(httpMock.match(r => r.method === 'POST').length).toBe(0);
      req.flush(ticket({ id: 9 }));
    }));

    it('discards the form on Cancel without sending anything', fakeAsync(() => {
      setup();
      click('New Ticket');
      fillForm('Screw worn out', 'Please advise.');

      click('Cancel');

      expect(drawerOpen()).toBeFalse();
      httpMock.expectNone(r => r.method === 'POST');
      click('New Ticket');
      expect(subjectInput().value).toBe('');
    }));
  });
});
