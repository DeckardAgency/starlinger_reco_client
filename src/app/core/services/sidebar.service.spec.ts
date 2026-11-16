import { TestBed } from '@angular/core/testing';
import { SidebarService } from './sidebar.service';

describe('SidebarService', () => {
  let service: SidebarService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SidebarService);
  });

  it('starts expanded', () => {
    expect(service.isCollapsed()).toBeFalse();
  });

  it('collapses and expands the sidebar in turn', () => {
    service.toggleSidebar();
    expect(service.isCollapsed()).toBeTrue();

    service.toggleSidebar();
    expect(service.isCollapsed()).toBeFalse();
  });
});
