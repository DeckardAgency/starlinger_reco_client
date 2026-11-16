import { TestBed } from '@angular/core/testing';
import { MobileMenuService } from './mobile-menu.service';

describe('MobileMenuService', () => {
  let service: MobileMenuService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MobileMenuService);
  });

  it('starts closed', () => {
    expect(service.isOpen()).toBeFalse();
  });

  it('opens and stays open when opened twice', () => {
    service.open();
    service.open();

    expect(service.isOpen()).toBeTrue();
  });

  it('closes an open menu and stays closed when closed twice', () => {
    service.open();

    service.close();
    service.close();

    expect(service.isOpen()).toBeFalse();
  });

  it('toggles between open and closed', () => {
    service.toggle();
    expect(service.isOpen()).toBeTrue();

    service.toggle();
    expect(service.isOpen()).toBeFalse();
  });

  it('exposes the state read-only, so consumers cannot set it directly', () => {
    expect((service.isOpen as unknown as { set?: unknown }).set).toBeUndefined();
  });
});
