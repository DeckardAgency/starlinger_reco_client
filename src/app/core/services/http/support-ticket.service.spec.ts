import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { SupportTicket, TransformedSupportTicketsResponse } from '@models/support-ticket.model';
import { SupportTicketService } from './support-ticket.service';

const ticketsUrl = `${environment.apiBaseUrl}${environment.apiPath}/support_tickets`;

function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

function ticket(id: number, overrides: Partial<SupportTicket> = {}): SupportTicket {
  return { id, subject: `Ticket ${id}`, message: 'Help', urgency: 'low', status: 'open', ...overrides } as SupportTicket;
}

/** FormData entries as a plain object. */
function fieldsOf(body: FormData): Record<string, FormDataEntryValue> {
  const fields: Record<string, FormDataEntryValue> = {};
  body.forEach((value, key) => (fields[key] = value));
  return fields;
}

describe('SupportTicketService', () => {
  let service: SupportTicketService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SupportTicketService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getSupportTickets', () => {
    it('requests the first page without filters when called without arguments', () => {
      service.getSupportTickets().subscribe();

      const req = httpMock.expectOne(r => r.url === ticketsUrl);
      expect(req.request.method).toBe('GET');
      expect(paramsOf(req)).toEqual({ page: ['1'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends ordering, the search query as subject, other search parameters and the status and urgency filters', () => {
      service.getSupportTickets(
        2,
        'createdAt',
        'desc',
        { query: 'invoice', orderId: '12' },
        { status: ['open', 'in_progress'], urgency: ['high'] }
      ).subscribe();

      const req = httpMock.expectOne(r => r.url === ticketsUrl);
      expect(paramsOf(req)).toEqual({
        page: ['2'],
        'order[createdAt]': ['desc'],
        subject: ['invoice'],
        'status[]': ['open', 'in_progress'],
        'urgency[]': ['high'],
        orderId: ['12'],
      });
      req.flush({ member: [], totalItems: 0 });
    });

    it('sends no ordering without a direction and no filters for empty lists', () => {
      service.getSupportTickets(1, 'createdAt', undefined, {}, { status: [], urgency: [] }).subscribe();

      const req = httpMock.expectOne(r => r.url === ticketsUrl);
      expect(paramsOf(req)).toEqual({ page: ['1'] });
      req.flush({ member: [], totalItems: 0 });
    });

    it('maps member, totalItems and the pagination view of the response', () => {
      let result: TransformedSupportTicketsResponse | undefined;

      service.getSupportTickets(2).subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === ticketsUrl).flush({
        member: [ticket(1), ticket(2)],
        totalItems: 95,
        view: {
          '@id': '/api/v1/support_tickets?page=2',
          '@type': 'PartialCollectionView',
          first: '/api/v1/support_tickets?page=1',
          last: '/api/v1/support_tickets?page=4',
          next: '/api/v1/support_tickets?page=3',
          previous: '/api/v1/support_tickets?page=1',
        },
      });

      expect(result).toEqual({
        tickets: [ticket(1), ticket(2)],
        totalTickets: 95,
        pagination: {
          first: '/api/v1/support_tickets?page=1',
          last: '/api/v1/support_tickets?page=4',
          next: '/api/v1/support_tickets?page=3',
          previous: '/api/v1/support_tickets?page=1',
        },
        currentPage: 2,
        totalPages: 4,
      });
    });

    it('reports a single empty page when the response has neither members nor a view', () => {
      let result: TransformedSupportTicketsResponse | undefined;

      service.getSupportTickets().subscribe(r => (result = r));
      httpMock.expectOne(r => r.url === ticketsUrl).flush({});

      expect(result).toEqual({
        tickets: [],
        totalTickets: 0,
        pagination: { first: undefined, last: undefined, next: undefined, previous: undefined },
        currentPage: 1,
        totalPages: 1,
      });
    });

    it('propagates a failed request to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.getSupportTickets().subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(r => r.url === ticketsUrl).flush(null, { status: 500, statusText: 'Server Error' });

      expect(error?.status).toBe(500);
    });
  });

  describe('getSupportTicketById', () => {
    it('fetches a single ticket as JSON-LD', () => {
      let result: SupportTicket | undefined;

      service.getSupportTicketById('6').subscribe(r => (result = r));

      const req = httpMock.expectOne(`${ticketsUrl}/6`);
      expect(req.request.method).toBe('GET');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      req.flush(ticket(6));

      expect(result).toEqual(ticket(6));
    });

    it('propagates a failed request to the caller', () => {
      let error: HttpErrorResponse | undefined;

      service.getSupportTicketById('6').subscribe({ next: () => fail('expected an error'), error: e => (error = e) });
      httpMock.expectOne(`${ticketsUrl}/6`).flush(null, { status: 404, statusText: 'Not Found' });

      expect(error?.status).toBe(404);
    });
  });

  describe('createSupportTicket', () => {
    it('posts the ticket fields as multipart form data and emits the created ticket', () => {
      let result: SupportTicket | undefined;

      service.createSupportTicket({ subject: 'Broken part', message: 'It broke', urgency: 'high', orderId: 12 })
        .subscribe(r => (result = r));

      const req = httpMock.expectOne(ticketsUrl);
      expect(req.request.method).toBe('POST');
      expect(req.request.headers.get('Accept')).toBe('application/ld+json');
      expect(req.request.body instanceof FormData).toBeTrue();
      expect(fieldsOf(req.request.body)).toEqual({
        subject: 'Broken part',
        message: 'It broke',
        urgency: 'high',
        orderId: '12',
      });
      req.flush(ticket(30, { subject: 'Broken part' }));

      expect(result).toEqual(ticket(30, { subject: 'Broken part' }));
    });

    it('leaves the Content-Type to the browser so the multipart boundary is set', () => {
      service.createSupportTicket({ subject: 'S', message: 'M', urgency: 'low' }).subscribe();

      const req = httpMock.expectOne(ticketsUrl);
      expect(req.request.headers.has('Content-Type')).toBeFalse();
      expect(req.request.detectContentTypeHeader()).toBeNull();
      req.flush(ticket(31));
    });

    it('attaches the uploaded file under the attachment field', () => {
      const file = new File(['%PDF'], 'photo.pdf', { type: 'application/pdf' });

      service.createSupportTicket({ subject: 'S', message: 'M', urgency: 'medium' }, file).subscribe();

      const req = httpMock.expectOne(ticketsUrl);
      const attachment = (req.request.body as FormData).get('attachment') as File;
      expect(attachment.name).toBe('photo.pdf');
      expect(attachment.type).toBe('application/pdf');
      expect(attachment.size).toBe(file.size);
      req.flush(ticket(32));
    });

    it('sends neither an attachment nor an order reference when none is given', () => {
      service.createSupportTicket({ subject: 'S', message: 'M', urgency: 'low', orderId: undefined }, null).subscribe();

      const req = httpMock.expectOne(ticketsUrl);
      expect(fieldsOf(req.request.body)).toEqual({ subject: 'S', message: 'M', urgency: 'low' });
      req.flush(ticket(33));
    });

    it('sends the machine reference when the ticket has one', () => {
      const data = { subject: 'S', message: 'M', urgency: 'low', machine: 'recoSTAR 165' } as Partial<SupportTicket>;

      service.createSupportTicket(data).subscribe();

      const req = httpMock.expectOne(ticketsUrl);
      expect((req.request.body as FormData).get('machine')).toBe('recoSTAR 165');
      req.flush(ticket(34));
    });

    it('propagates a validation error with its body', () => {
      let error: HttpErrorResponse | undefined;

      service.createSupportTicket({ subject: '', message: 'M', urgency: 'low' }).subscribe({
        next: () => fail('expected an error'),
        error: e => (error = e),
      });
      httpMock.expectOne(ticketsUrl).flush(
        { detail: 'subject: This value should not be blank.' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );

      expect(error?.status).toBe(422);
      expect(error?.error).toEqual({ detail: 'subject: This value should not be blank.' });
    });
  });
});
