import { PLATFORM_ID } from '@angular/core';
import { TestBed, fakeAsync, tick, discardPeriodicTasks } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { AuthService } from './auth.service';
import {
  DEFAULT_IDLE_TIMEOUT_MS,
  IDLE_ACTIVITY_STORAGE_KEY,
  IDLE_TIMEOUT_MS,
  IdleTimeoutService
} from './idle-timeout.service';

describe('IdleTimeoutService', () => {
  const MINUTE = 60 * 1000;
  const TIMEOUT = 30 * MINUTE;

  let isAuthenticated$: BehaviorSubject<boolean>;
  let logoutSpy: jasmine.Spy;
  let navigateSpy: jasmine.Spy;
  let routerEvents: Subject<unknown>;

  /** Build the service the way the app does: it starts itself from the auth state. */
  function setup(authenticated: boolean, platformId: 'browser' | 'server' = 'browser'): void {
    TestBed.resetTestingModule();
    routerEvents = new Subject<unknown>();
    isAuthenticated$ = new BehaviorSubject<boolean>(authenticated);
    logoutSpy = jasmine.createSpy('logout').and.callFake(() => isAuthenticated$.next(false));
    navigateSpy = jasmine.createSpy('navigate').and.resolveTo(true);

    TestBed.configureTestingModule({
      providers: [
        IdleTimeoutService,
        { provide: IDLE_TIMEOUT_MS, useValue: TIMEOUT },
        { provide: AuthService, useValue: { isAuthenticated$, logout: logoutSpy } },
        { provide: PLATFORM_ID, useValue: platformId },
        { provide: Router, useValue: { events: routerEvents, navigate: navigateSpy } }
      ]
    });
    TestBed.inject(IdleTimeoutService);
  }

  beforeEach(() => localStorage.removeItem(IDLE_ACTIVITY_STORAGE_KEY));
  afterEach(() => {
    TestBed.resetTestingModule(); // detaches the listeners/timer of the service under test
    localStorage.removeItem(IDLE_ACTIVITY_STORAGE_KEY);
  });

  it('defaults to 30 minutes', () => {
    expect(DEFAULT_IDLE_TIMEOUT_MS).toBe(30 * MINUTE);
  });

  it('logs out and goes to /login after the timeout without activity', fakeAsync(() => {
    setup(true);

    tick(TIMEOUT - MINUTE);
    expect(logoutSpy).not.toHaveBeenCalled();

    tick(2 * MINUTE);
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith(['/login']);
    expect(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY)).toBeNull();
    discardPeriodicTasks();
  }));

  it('user activity postpones the logout', fakeAsync(() => {
    setup(true);

    tick(20 * MINUTE);
    document.dispatchEvent(new Event('keydown'));

    tick(20 * MINUTE); // 40 min after start, 20 min after the key press
    expect(logoutSpy).not.toHaveBeenCalled();

    tick(11 * MINUTE); // 31 min after the key press
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  it('activity in another tab (shared timestamp) keeps this tab signed in', fakeAsync(() => {
    setup(true);

    tick(20 * MINUTE);
    localStorage.setItem(IDLE_ACTIVITY_STORAGE_KEY, String(Date.now()));

    tick(20 * MINUTE);
    expect(logoutSpy).not.toHaveBeenCalled();

    tick(11 * MINUTE);
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  it('signs out when another tab ends the session (timestamp removed)', fakeAsync(() => {
    setup(true);

    window.dispatchEvent(new StorageEvent('storage', { key: IDLE_ACTIVITY_STORAGE_KEY, newValue: null }));

    expect(logoutSpy).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  it('signs out immediately when the session was already idle for too long (reload)', fakeAsync(() => {
    localStorage.setItem(IDLE_ACTIVITY_STORAGE_KEY, String(Date.now() - TIMEOUT - MINUTE));

    setup(true);

    expect(logoutSpy).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  it('does nothing while signed out, and a fresh login starts a fresh countdown', fakeAsync(() => {
    // Stale timestamp from an earlier session must not hit the next login.
    localStorage.setItem(IDLE_ACTIVITY_STORAGE_KEY, String(Date.now() - 2 * TIMEOUT));
    setup(false);

    tick(2 * TIMEOUT);
    expect(logoutSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY)).toBeNull();

    isAuthenticated$.next(true);
    expect(logoutSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY)).not.toBeNull();

    tick(TIMEOUT + MINUTE);
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  it('a completed navigation counts as activity, a started one does not', fakeAsync(() => {
    setup(true);

    tick(20 * MINUTE);
    routerEvents.next(new NavigationStart(1, '/customer/orders'));
    tick(11 * MINUTE); // 31 min after start: only the navigation start happened
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  it('a completed navigation postpones the logout', fakeAsync(() => {
    setup(true);

    tick(20 * MINUTE);
    routerEvents.next(new NavigationEnd(1, '/customer/orders', '/customer/orders'));
    tick(20 * MINUTE);
    expect(logoutSpy).not.toHaveBeenCalled();

    tick(11 * MINUTE);
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  ['mousemove', 'mousedown', 'touchstart', 'wheel', 'scroll'].forEach(eventName => {
    it(`${eventName} counts as activity`, fakeAsync(() => {
      setup(true);

      tick(20 * MINUTE);
      document.dispatchEvent(new Event(eventName));
      tick(20 * MINUTE);

      expect(logoutSpy).not.toHaveBeenCalled();
      discardPeriodicTasks();
    }));
  });

  it('writes the shared timestamp at most once per five seconds', fakeAsync(() => {
    setup(true);
    const started = localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY);

    tick(2000);
    document.dispatchEvent(new Event('mousemove'));
    expect(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY)).toBe(started);

    tick(4000);
    document.dispatchEvent(new Event('mousemove'));
    expect(Number(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY))).toBe(Number(started) + 6000);
    discardPeriodicTasks();
  }));

  it('the first interaction after the deadline signs out instead of extending the session', fakeAsync(() => {
    setup(true);
    // A suspended tab: the clock moves on without the interval running.
    const realNow = Date.now();
    spyOn(Date, 'now').and.returnValue(realNow + TIMEOUT + MINUTE);

    document.dispatchEvent(new Event('keydown'));

    expect(logoutSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith(['/login']);
    discardPeriodicTasks();
  }));

  it('ignores storage events for other keys and timestamp updates from other tabs', fakeAsync(() => {
    setup(true);

    window.dispatchEvent(new StorageEvent('storage', { key: 'cart_items', newValue: null }));
    window.dispatchEvent(new StorageEvent('storage', { key: IDLE_ACTIVITY_STORAGE_KEY, newValue: String(Date.now()) }));

    expect(logoutSpy).not.toHaveBeenCalled();
    discardPeriodicTasks();
  }));

  it('keeps counting from a recent timestamp left by a reload', fakeAsync(() => {
    localStorage.setItem(IDLE_ACTIVITY_STORAGE_KEY, String(Date.now() - 20 * MINUTE));

    setup(true);
    expect(logoutSpy).not.toHaveBeenCalled();

    tick(11 * MINUTE);
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  it('treats an unreadable timestamp as a fresh session', fakeAsync(() => {
    localStorage.setItem(IDLE_ACTIVITY_STORAGE_KEY, 'not-a-number');

    setup(true);

    expect(logoutSpy).not.toHaveBeenCalled();
    expect(Number(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY))).toBe(Date.now());
    discardPeriodicTasks();
  }));

  it('stops watching after a manual logout and forgets the timestamp', fakeAsync(() => {
    setup(true);

    isAuthenticated$.next(false);
    expect(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY)).toBeNull();

    tick(2 * TIMEOUT);
    document.dispatchEvent(new Event('keydown'));
    expect(logoutSpy).not.toHaveBeenCalled();
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY)).toBeNull();
  }));

  it('leaves the shared timestamp for the other tabs when the app is torn down', fakeAsync(() => {
    setup(true);

    TestBed.resetTestingModule();

    expect(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY)).not.toBeNull();
    tick(2 * TIMEOUT);
    expect(logoutSpy).not.toHaveBeenCalled();
  }));

  it('does nothing on the server', fakeAsync(() => {
    setup(true, 'server');

    tick(2 * TIMEOUT);

    expect(logoutSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem(IDLE_ACTIVITY_STORAGE_KEY)).toBeNull();
  }));
});
