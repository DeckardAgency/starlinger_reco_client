import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FavoriteButtonComponent } from './favorite-button.component';
import { LoggerService } from '@services/logger.service';

@Component({
  imports: [FavoriteButtonComponent],
  template: `
    <div class="card" (click)="cardClicks = cardClicks + 1">
      <ui-favorite-button [active]="active" [disabled]="disabled" (toggleFavorite)="events.push($event)"></ui-favorite-button>
    </div>
  `
})
class HostComponent {
  active = false;
  disabled = false;
  cardClicks = 0;
  events: boolean[] = [];
}

describe('FavoriteButtonComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['warn']) }]
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  const button = (): HTMLButtonElement => fixture.nativeElement.querySelector('button.ui-favorite-button');

  it('asks to add the item when it is not a favorite yet', () => {
    button().click();

    expect(host.events).toEqual([true]);
    expect(button().classList).not.toContain('ui-favorite-button--active');
  });

  it('asks to remove the item when it already is a favorite', () => {
    host.active = true;
    fixture.detectChanges();
    expect(button().classList).toContain('ui-favorite-button--active');

    button().click();

    expect(host.events).toEqual([false]);
  });

  it('does not trigger the click handler of the surrounding card', () => {
    button().click();

    expect(host.cardClicks).toBe(0);
  });

  it('emits nothing while disabled', () => {
    host.disabled = true;
    fixture.detectChanges();

    button().click();

    expect(button().disabled).toBeTrue();
    expect(host.events).toEqual([]);
  });

  it('has an accessible name and does not submit a surrounding form', () => {
    expect(button().getAttribute('aria-label')).toBe('Toggle favorite');
    expect(button().type).toBe('button');
  });
});
