import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { CustomerDashboardComponent } from './customer-dashboard.component';

const ORDERS_URL = `${environment.apiBaseUrl}/api/v1/orders`;
const TICKETS_URL = `${environment.apiBaseUrl}/api/v1/support_tickets`;

interface ApiOrder {
  id: number;
  orderNumber: string;
  status: string;
  createdAt: string;
  totalAmount: number;
  totalQuantity: number;
}

function order(id: number, status: string, overrides: Partial<ApiOrder> = {}): ApiOrder {
  return {
    id,
    orderNumber: `ORD-${id}`,
    status,
    // No UTC offset: parsed as local time, so the rendered day does not depend on the time zone
    createdAt: '2026-03-05T12:00:00',
    totalAmount: 100,
    totalQuantity: 4,
    ...overrides
  };
}

const ORDERS: ApiOrder[] = [
  order(9, 'new'),
  order(8, 'in_process', { totalQuantity: 7 }),
  order(7, 'delivered'),
  order(6, 'shipped'),
  order(5, 'waiting_for_payment'),
  order(4, 'canceled'),
  order(3, 'reversal')
];

describe('CustomerDashboardComponent', () => {
  let fixture: ComponentFixture<CustomerDashboardComponent>;
  let el: HTMLElement;
  let httpMock: HttpTestingController;
  let router: Router;
  let notifications: jasmine.SpyObj<NotificationService>;

  /** Creates the dashboard; the orders request is left open. Call inside fakeAsync. */
  function create(clientInfo: { name: string; code: string } | null = { name: 'Acme', code: 'ACME' }): TestRequest {
    notifications = jasmine.createSpyObj<NotificationService>('NotificationService', ['success', 'warning', 'error']);
    const auth = jasmine.createSpyObj<AuthService>('AuthService', ['getClientInfo']);
    auth.getClientInfo.and.returnValue(clientInfo);

    TestBed.configureTestingModule({
      imports: [CustomerDashboardComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: NotificationService, useValue: notifications }
      ]
    });
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(CustomerDashboardComponent);
    el = fixture.nativeElement;
    render();
    return httpMock.expectOne(r => r.url === ORDERS_URL && r.method === 'GET');
  }

  function setup(orders: ApiOrder[] = ORDERS): void {
    create().flush({ member: orders, totalItems: orders.length });
    render();
  }

  function render(): void {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  function orderCards(): string[] {
    return Array.from(el.querySelectorAll('ui-order-card')).map(c => c.querySelector('.order-card__text')!.textContent!.trim());
  }

  function historyRows(): HTMLTableRowElement[] {
    return Array.from(el.querySelectorAll<HTMLTableRowElement>('.history tbody tr.data-table__row'))
      .filter(row => !row.classList.contains('data-table__row--empty'));
  }

  function historyIds(): string[] {
    return historyRows().map(row => row.cells[0].textContent!.trim());
  }

  function clickTab(label: string): void {
    Array.from(el.querySelectorAll<HTMLButtonElement>('.ui-tabs__tab')).find(t => t.textContent!.includes(label))!.click();
    render();
  }

  function openContactForm(): void {
    Array.from(el.querySelectorAll<HTMLButtonElement>('ui-quick-action-card ui-button button'))
      .find(b => b.textContent!.trim() === 'Contact')!
      .click();
    render();
  }

  function setValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string, event = 'input'): void {
    element.value = value;
    element.dispatchEvent(new Event(event));
  }

  /** Text inputs of the contact form in template order: subject, order id, product. */
  function textInputs(): HTMLInputElement[] {
    return Array.from(el.querySelectorAll<HTMLInputElement>('.modal-sheet input.form-field__input'));
  }

  function fillContact(subject: string, message: string): void {
    setValue(textInputs()[0], subject);
    setValue(el.querySelector<HTMLTextAreaElement>('.modal-sheet textarea')!, message);
    render();
  }

  function send(): void {
    el.querySelector<HTMLButtonElement>('.modal-sheet__footer button')!.click();
    render();
  }

  afterEach(() => httpMock.verify());

  describe('orders', () => {
    it('requests the ten latest submitted orders of the company', fakeAsync(() => {
      const req = create({ name: 'Acme', code: 'ACME' });

      expect(req.request.params.get('itemsPerPage')).toBe('10');
      expect(req.request.params.get('order[createdAt]')).toBe('desc');
      expect(req.request.params.get('isDraft')).toBe('false');
      expect(req.request.params.get('user.client.code')).toBe('ACME');
      expect(el.textContent).toContain('Loading orders...');
      req.flush({ member: [], totalItems: 0 });
    }));

    it('sends no company filter when the user has no company', fakeAsync(() => {
      const req = create(null);

      expect(req.request.params.has('user.client.code')).toBeFalse();
      req.flush({ member: [], totalItems: 0 });
    }));

    it('shows the three latest orders that are still in progress as cards', fakeAsync(() => {
      setup();

      expect(orderCards()).toEqual(['Order ORD-9', 'Order ORD-8', 'Order ORD-6']);
      const second = el.querySelectorAll('ui-order-card')[1].textContent!;
      expect(second).toContain('05-03-2026');
      expect(second).toContain('7');
    }));

    it('says so when no order is in progress', fakeAsync(() => {
      setup([order(7, 'delivered'), order(4, 'canceled')]);

      expect(el.querySelector('.active-orders')!.textContent).toContain('No active orders');
      expect(orderCards()).toEqual([]);
    }));

    it('lists every loaded order in the history with reference, quantity, amount and status', fakeAsync(() => {
      setup();

      expect(historyIds()).toEqual(['ORD-9', 'ORD-8', 'ORD-7', 'ORD-6', 'ORD-5', 'ORD-4', 'ORD-3']);
      const cells = Array.from(historyRows()[1].cells).map(c => c.textContent!.replace(/\s+/g, ' ').trim());
      expect(cells.slice(0, 4)).toEqual(['ORD-8', '05-03-2026', 'ORD-8', '7']);
      expect(cells[4]).toContain('100,00');
      expect(cells[5]).toBe('In Process');
    }));

    it('shows only delivered orders on the Completed tab', fakeAsync(() => {
      setup();

      clickTab('Completed');

      expect(historyIds()).toEqual(['ORD-7']);
    }));

    it('shows cancelled and reversed orders on the Cancelled tab', fakeAsync(() => {
      setup();

      clickTab('Cancelled');

      expect(historyIds()).toEqual(['ORD-4', 'ORD-3']);
    }));

    it('opens the order from the row menu', fakeAsync(() => {
      setup();
      const row = historyRows()[0];

      row.querySelector<HTMLButtonElement>('.history__actions ui-button button')!.click();
      render();
      Array.from(row.querySelectorAll<HTMLButtonElement>('.dropdown-menu__item'))
        .find(i => i.textContent!.trim() === 'View')!
        .click();
      render();

      expect(router.navigate).toHaveBeenCalledOnceWith(['/customer/orders', 9]);
    }));

    it('shows empty sections when the orders cannot be loaded', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      create().flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(el.textContent).not.toContain('Loading orders...');
      expect(el.querySelector('.active-orders')!.textContent).toContain('No active orders');
      expect(historyRows().length).toBe(0);
      expect(notifications.error).toHaveBeenCalledOnceWith('Your orders could not be loaded. Please reload the page to try again.');
    }));
  });

  describe('quick actions', () => {
    it('offers a new order and the contact to the sales manager', fakeAsync(() => {
      setup([]);

      expect(Array.from(el.querySelectorAll('.quick-action-card__title')).map(t => t.textContent!.trim()))
        .toEqual(['New order', 'Contact Sales Manager']);
    }));

    it('opens an empty contact form on "Contact"', fakeAsync(() => {
      setup([]);
      expect(el.querySelector('.modal-sheet')).toBeNull();

      openContactForm();

      expect(el.querySelector('.modal-sheet__title')!.textContent).toContain('Contact Service Manager');
      expect(textInputs().map(i => i.value)).toEqual(['', '', '']);
      expect(el.querySelector('.form-field__file-name')!.textContent!.trim()).toBe('No file chosen');
    }));
  });

  describe('contact form', () => {
    it('asks for subject and message and sends nothing while one of them is blank', fakeAsync(() => {
      setup([]);
      openContactForm();
      fillContact('   ', 'Please call me back.');

      send();

      expect(notifications.warning).toHaveBeenCalledOnceWith('Please fill in a subject and a message.');
      httpMock.expectNone(TICKETS_URL);
      expect(el.querySelector('.modal-sheet')).not.toBeNull();
    }));

    it('posts the trimmed message as a support ticket with medium urgency by default', fakeAsync(() => {
      setup([]);
      openContactForm();
      fillContact('  Screw worn out ', ' Please advise on a replacement. ');

      send();

      const req = httpMock.expectOne(TICKETS_URL);
      expect(req.request.method).toBe('POST');
      const body = req.request.body as FormData;
      expect(body.get('subject')).toBe('Screw worn out');
      expect(body.get('message')).toBe('Please advise on a replacement.');
      expect(body.get('urgency')).toBe('medium');
      expect(body.has('orderId')).toBeFalse();
      expect(body.has('machine')).toBeFalse();
      expect(body.has('attachment')).toBeFalse();
      // The browser has to set the multipart boundary itself
      expect(req.request.headers.has('Content-Type')).toBeFalse();
      req.flush({ id: 1 });
    }));

    it('includes order id, product, the chosen urgency and the attached file', fakeAsync(() => {
      setup([]);
      openContactForm();
      fillContact('Screw worn out', 'Please advise.');
      setValue(textInputs()[1], ' ORD-9 ');
      setValue(textInputs()[2], ' recoSTAR dynamic ');
      setValue(el.querySelector<HTMLSelectElement>('.modal-sheet select')!, 'high', 'change');
      const file = new File(['photo'], 'screw.jpg', { type: 'image/jpeg' });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      const fileInput = el.querySelector<HTMLInputElement>('.modal-sheet input[type="file"]')!;
      fileInput.files = transfer.files;
      fileInput.dispatchEvent(new Event('change'));
      render();

      expect(el.querySelector('.form-field__file-name')!.textContent!.trim()).toBe('screw.jpg');
      send();

      const req = httpMock.expectOne(TICKETS_URL);
      const body = req.request.body as FormData;
      expect(body.get('orderId')).toBe('ORD-9');
      expect(body.get('machine')).toBe('recoSTAR dynamic');
      expect(body.get('urgency')).toBe('high');
      expect((body.get('attachment') as File).name).toBe('screw.jpg');
      req.flush({ id: 1 });
    }));

    it('confirms the message and closes the form after it was sent', fakeAsync(() => {
      setup([]);
      openContactForm();
      fillContact('Screw worn out', 'Please advise.');
      send();

      httpMock.expectOne(TICKETS_URL).flush({ id: 1 });
      render();

      expect(notifications.success).toHaveBeenCalledOnceWith('Message sent. Our team will get back to you shortly.');
      expect(el.querySelector('.modal-sheet')).toBeNull();
    }));

    it('shows the reason given by the API and keeps the form when sending fails', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup([]);
      openContactForm();
      fillContact('Screw worn out', 'Please advise.');
      send();

      httpMock.expectOne(TICKETS_URL).flush(
        { detail: 'attachment: The file is too large.' },
        { status: 422, statusText: 'Unprocessable Entity' }
      );
      render();

      expect(notifications.error).toHaveBeenCalledOnceWith('attachment: The file is too large.');
      expect(el.querySelector('.modal-sheet')).not.toBeNull();
      expect(textInputs()[0].value).toBe('Screw worn out');
    }));

    it('shows a generic error when the failure carries no reason', fakeAsync(() => {
      spyOn(console, 'error'); // the failure is logged
      setup([]);
      openContactForm();
      fillContact('Screw worn out', 'Please advise.');
      send();

      httpMock.expectOne(TICKETS_URL).flush(null, { status: 500, statusText: 'Server Error' });
      render();

      expect(notifications.error).toHaveBeenCalledOnceWith('Failed to send your message. Please try again.');
    }));

    it('offers only the urgencies the API accepts (low, medium, high)', fakeAsync(() => {
      setup([]);
      openContactForm();

      const values = Array.from(el.querySelectorAll<HTMLOptionElement>('.modal-sheet select option'))
        .map(o => o.value)
        .filter(v => v !== '');
      expect(values).toEqual(['low', 'medium', 'high']);
    }));

    it('discards the typed message when the form is closed', fakeAsync(() => {
      setup([]);
      openContactForm();
      fillContact('Screw worn out', 'Please advise.');

      el.querySelector<HTMLButtonElement>('.modal-sheet__close')!.click();
      render();
      expect(el.querySelector('.modal-sheet')).toBeNull();

      openContactForm();
      expect(textInputs()[0].value).toBe('');
      httpMock.expectNone(TICKETS_URL);
    }));
  });
});
