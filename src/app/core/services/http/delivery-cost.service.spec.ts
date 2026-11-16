import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { LoggerService } from '@core/services/logger.service';
import { DeliveryCostResult, DeliveryCostService } from './delivery-cost.service';

const url = `${environment.apiBaseUrl}${environment.apiPath}/delivery-cost/calculate`;

function paramsOf(req: TestRequest): Record<string, string[]> {
  const params = req.request.params;
  return Object.fromEntries(params.keys().map(key => [key, params.getAll(key) ?? []]));
}

describe('DeliveryCostService', () => {
  let service: DeliveryCostService;
  let httpMock: HttpTestingController;
  let loggerSpy: jasmine.SpyObj<LoggerService>;

  beforeEach(() => {
    loggerSpy = jasmine.createSpyObj<LoggerService>('LoggerService', ['error']);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LoggerService, useValue: loggerSpy },
      ],
    });
    service = TestBed.inject(DeliveryCostService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('calculateDeliveryCost', () => {
    it('sends country and weight and emits the calculated cost', () => {
      const cost: DeliveryCostResult = {
        deliveryCost: 20,
        fuelSurchargeMultiplier: 1.15,
        fuelSurchargeCost: 3,
        packagingCost: 2,
        totalShippingCost: 25,
        deliveryDays: 3,
      };
      let result: DeliveryCostResult | undefined;

      service.calculateDeliveryCost(14, 2.5).subscribe(r => (result = r));

      const req = httpMock.expectOne(r => r.url === url);
      expect(req.request.method).toBe('GET');
      expect(paramsOf(req)).toEqual({ countryId: ['14'], weight: ['2.5'] });
      req.flush(cost);

      expect(result).toEqual(cost);
    });

    it('adds the delivery type when one is selected', () => {
      service.calculateDeliveryCost(14, 2.5, 3).subscribe();

      const req = httpMock.expectOne(r => r.url === url);
      expect(paramsOf(req)).toEqual({ countryId: ['14'], weight: ['2.5'], deliveryTypeId: ['3'] });
      req.flush({});
    });

    it('logs a failed calculation and emits a zero cost flagged as an error', () => {
      let result: DeliveryCostResult | undefined;
      let failed = false;

      service.calculateDeliveryCost(14, 2.5).subscribe({ next: r => (result = r), error: () => (failed = true) });
      httpMock.expectOne(r => r.url === url).flush(null, { status: 500, statusText: 'Server Error' });

      expect(failed).toBeFalse();
      expect(result).toEqual({
        deliveryCost: 0,
        fuelSurchargeMultiplier: 1,
        fuelSurchargeCost: 0,
        packagingCost: 0,
        totalShippingCost: 0,
        deliveryDays: null,
        message: 'Could not calculate delivery cost',
        error: true,
      });
      expect(loggerSpy.error).toHaveBeenCalledWith('Error calculating delivery cost:', jasmine.any(HttpErrorResponse));
    });
  });

  describe('parseWeight', () => {
    it('reads a decimal comma with a kg suffix', () => {
      expect(service.parseWeight('0,4 kg')).toBe(0.4);
    });

    it('reads a decimal point with or without a kg suffix', () => {
      expect(service.parseWeight('0.263 kg')).toBe(0.263);
      expect(service.parseWeight('1.5')).toBe(1.5);
      expect(service.parseWeight('12KG')).toBe(12);
    });

    it('returns 0 for a missing or empty weight', () => {
      expect(service.parseWeight(undefined)).toBe(0);
      expect(service.parseWeight('')).toBe(0);
    });

    it('returns 0 for text that is not a number', () => {
      expect(service.parseWeight('n/a')).toBe(0);
    });
  });
});
