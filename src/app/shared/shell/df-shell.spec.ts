import { Component, signal } from '@angular/core';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule, Translation } from '@ngneat/transloco';
import { DfBreakpointService } from '../services/df-breakpoint.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { UserSession } from '../types/user';
import { of } from 'rxjs';
import { DfEmptyServerService } from './df-empty-server.service';
import { DfLineService } from './df-line.service';
import { wordOf } from './df-shell-menu.component';
import { DfShellComponent } from './df-shell.component';
import {
  HandedOver,
  callerDoor,
  draftDoor,
  columnsDoor,
  rulesDoor,
  stopDoor,
} from './doors';
import { LINE_READERS } from './line-readers';
import { coverSecrets, inOneLine, uncover } from './line-text';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const EN: Translation = require('../../../assets/i18n/en.json');

@Component({ standalone: true, template: '<input /><button>x</button>' })
class PageComponent {}

describe('DfShellComponent', () => {
  let fixture: ComponentFixture<DfShellComponent>;
  let router: Router;
  const empty = signal<boolean | null>(null);
  let phone: boolean;

  beforeEach(() => {
    localStorage.clear();
    empty.set(null);
    phone = false;
  });

  function create(user: Partial<UserSession> | null, tabs: string[] = []) {
    TestBed.configureTestingModule({
      imports: [
        DfShellComponent,
        HttpClientTestingModule,
        MatDialogModule,
        MatSnackBarModule,
        RouterTestingModule.withRoutes([
          { path: '**', component: PageComponent },
        ]),
        TranslocoTestingModule.forRoot({
          langs: { en: EN },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: DfEmptyServerService, useValue: { empty } },
        {
          provide: DfBreakpointService,
          useValue: { isXSmallScreen: of(phone), isSmallScreen: of(phone) },
        },
      ],
    });
    if (user) {
      TestBed.inject(DfUserDataService).userData = {
        id: 7,
        name: 'Pat',
        email: 'pat@example.com',
        sessionToken: 'token',
        ...user,
      } as UserSession;
      TestBed.inject(HttpTestingController)
        .match(r => r.url.endsWith(`/role/${user.roleId}`))
        .forEach(r => r.flush({ id: user.roleId, accessibleTabs: tabs }));
    }
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(DfShellComponent);
    fixture.detectChanges();
  }
  const page = () => fixture.nativeElement as HTMLElement;
  const words = () =>
    Array.from(page().querySelectorAll('df-shell-menu a')).map(a =>
      a.textContent?.trim()
    );
  const admin = { isSysAdmin: true, isRootAdmin: true };

  it('four words for an administrator, and one content box', () => {
    create(admin);
    expect(words()).toEqual(['Rules', 'Calls', 'Changes', 'Everything']);
    expect(page().querySelectorAll('main#main.shell-content')).toHaveLength(1);
    expect(
      page().querySelector('[data-testid=account]')?.textContent
    ).toContain('Pat');
  });

  it('a word only where its address may be opened', () => {
    create({ isSysAdmin: true, isRootAdmin: false, roleId: 5 }, [
      'apps',
      'roles',
      'services',
    ]);
    expect(words()).toEqual(['Rules', 'Everything']);
  });

  it.each([
    [
      'an administrator with fewer tabs',
      { isSysAdmin: true, isRootAdmin: false, roleId: 5 },
    ],
    ['somebody who is no administrator', { isSysAdmin: false, roleId: 5 }],
  ])('only Everything for %s', (_, user) => {
    create(user, ['apps']);
    expect(words()).toEqual(['Everything']);
  });

  it('only Everything, and no line, on a server without an API and a key', () => {
    create(admin);
    expect(page().querySelector('df-line')).not.toBeNull();
    empty.set(true);
    fixture.detectChanges();
    expect(words()).toEqual(['Everything']);
    expect(page().querySelector('df-line')).toBeNull();
    empty.set(false);
    fixture.detectChanges();
    expect(words()).toHaveLength(4);
  });

  it('nothing around the page for who is signed out', () => {
    create(null);
    expect(words()).toEqual([]);
    expect(page().querySelector('.top')).toBeNull();
    expect(page().querySelector('main')).not.toBeNull();
  });

  it('the words stand once, at the bottom of a phone', () => {
    phone = true;
    create(admin);
    expect(page().querySelectorAll('df-shell-menu')).toHaveLength(1);
    expect(page().querySelector('df-shell-menu.bottom')).not.toBeNull();
    expect(words()).toHaveLength(4);
  });

  it('the words on a phone make room for the keyboard until a press is over', () => {
    jest.useFakeTimers();
    phone = true;
    create(admin);
    const { typing } = fixture.componentInstance;
    const field = document.createElement('input');
    const button = document.createElement('button');
    document.body.append(field, button);
    const press = (on: Element, type: string) =>
      on.dispatchEvent(new Event(type, { bubbles: true }));
    field.focus();
    expect(typing()).toBe(true);
    press(button, 'pointerdown');
    button.focus();
    jest.advanceTimersByTime(5000);
    expect(typing()).toBe(true);
    press(button, 'pointerup');
    expect(typing()).toBe(true);
    jest.advanceTimersByTime(1000);
    expect(typing()).toBe(false);
    field.remove();
    button.remove();
    jest.useRealTimers();
  });

  describe('missing admin app role notice', () => {
    const notice = () => page().querySelector('.app-role-missing');
    it('is shown to a non-admin user without a role', () => {
      create({ isSysAdmin: false });
      expect(notice()).not.toBeNull();
    });
    it('is not shown to a user with a role or to an admin', () => {
      create({ isSysAdmin: false, roleId: 3 });
      expect(notice()).toBeNull();
      TestBed.resetTestingModule();
      create({ isSysAdmin: true });
      expect(notice()).toBeNull();
    });
  });

  describe('letters', () => {
    const press = (key: string, on: Element = document.body) =>
      on.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      );
    const typed = document.createElement('input');
    beforeEach(() => document.body.append(typed));
    afterEach(() => typed.remove());

    it('g and a letter go somewhere, a letter alone does nothing', () => {
      create(admin);
      const go = jest.spyOn(router, 'navigate').mockResolvedValue(true);
      press('h');
      expect(go).not.toHaveBeenCalled();
      press('g');
      press('h');
      expect(go).toHaveBeenCalledWith(['/activity'], {
        queryParams: { view: 'changes' },
      });
    });

    it('none in a field, and none once they are switched off', () => {
      create(admin);
      const go = jest.spyOn(router, 'navigate').mockResolvedValue(true);
      const open = jest.spyOn(TestBed.inject(DfLineService), 'open');
      press('g', typed);
      press('r', typed);
      press('/', typed);
      localStorage.setItem('ui_letters', 'off');
      press('g');
      press('r');
      press('/');
      expect(go).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
      localStorage.clear();
      press('/');
      expect(open).toHaveBeenCalled();
    });
  });
});

describe('the word of an address', () => {
  it.each([
    ['/home', 'rules'],
    ['/home/draft?kind=key', 'rules'],
    ['/activity?days=7', 'calls'],
    ['/activity?view=changes', 'changes'],
    ['/api-connections/api-keys/4', 'everything'],
    ['/homes', 'everything'],
  ])('%s: %s', (url, word) => expect(wordOf(url)).toBe(word));
});

describe('what is typed into the line', () => {
  it.each([
    [
      'mysql://shop:s3cret@db.example.com/x',
      'mysql://shop:••••••••@db.example.com/x',
    ],
    ['Server=db;Uid=a;Pwd=s3cret;', 'Server=db;Uid=a;Pwd=••••••••;'],
    ['password: "two words" and more', 'password: •••••••• and more'],
    ['orders at 10:30 for a@example.com', 'orders at 10:30 for a@example.com'],
    [
      'host db1, user a, password s3cret, port 1',
      'host db1, user a, password ••••••••, port 1',
    ],
    ['the password is s3cret.', 'the password is ••••••••.'],
    ['DB_PASSWORD=s3,c&ret', 'DB_PASSWORD=••••••••'],
    ['Pwd=two words;Uid=a', 'Pwd=••••••••;Uid=a'],
    ['mysql://shop:a@b/c%@db1/x', 'mysql://shop:••••••••@db1/x'],
    // Not the whole address yet.
    ['mysql://shop:s3cret', 'mysql://shop:••••••••'],
    ['http://db1:8080/a@b', 'http://db1:8080/a@b'],
    ['postgres://db1:5432/claims', 'postgres://db1:5432/claims'],
    ['password reset for a user', 'password reset for a user'],
  ])('covers a password: %s', (text, shown) => {
    expect(coverSecrets(text)).toBe(shown);
    expect(coverSecrets(shown)).toBe(shown);
  });

  it('keeps a covered password while somebody types on', () => {
    let raw = '';
    for (const letter of 'mysql://shop:s3cret@db1/x') {
      raw = uncover(coverSecrets(raw) + letter, raw);
    }
    expect(raw).toBe('mysql://shop:s3cret@db1/x');
    expect(uncover('mysql://shop:•••@db1/x', raw)).toBe('mysql://shop:@db1/x');
    expect(uncover('claims', raw)).toBe('claims');
  });

  it('shows several lines as one', () => {
    expect(inOneLine(' a \r\n\r\n b\n')).toBe('a b');
  });

  it('asks a reader for its texts only', () => {
    const wanting = (text: string) =>
      LINE_READERS.filter(reader => reader.wants(text)).map(({ id }) => id);
    expect(wanting('customer')).toEqual(['filter']);
    expect(wanting('a'.repeat(64))).toContain('key');
    expect(wanting('app fails with 403')).toContain('key');
    expect(wanting('one\ntwo')).toEqual(['request']);
    expect(wanting('postgres://a:b@c/d')).toContain('request');
    expect(wanting(' ')).toEqual([]);
  });

  it('keeps no text in the browser', () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
    });
    localStorage.clear();
    const line = TestBed.inject(DfLineService);
    line.set('mysql://shop:s3cret@db');
    expect(line.shown()).not.toContain('s3cret');
    expect(line.secret()).toBe(true);
    expect(JSON.stringify({ ...localStorage })).not.toContain('s3cret');
    line.clear();
    expect(line.text()).toBe('');
  });
});

describe('doors', () => {
  it('leaves out what is not known', () => {
    expect(rulesDoor()).toEqual({ path: '/home' });
    expect(rulesDoor({ table: 'customer', api: null })).toEqual({
      path: '/home',
      query: { table: 'customer' },
    });
    expect(
      columnsDoor({ caller: 'key:4', api: 'orders', table: 'customer' }).query
    ).toEqual({ caller: 'key:4', api: 'orders', columns: 'customer' });
    expect(stopDoor()).toEqual({ path: '/home/stop' });
    expect(stopDoor(4)).toEqual({ path: '/home/stop/4' });
    expect(draftDoor({ like: 'key:4' }).query).toEqual({ like: 'key:4' });
    expect(callerDoor('person:9:4')).toEqual({
      path: '/admin-settings/users/9',
    });
    expect(callerDoor('nokey')).toBeNull();
  });

  it('hands something over once', () => {
    const over = new HandedOver();
    over.give('request', 'one\ntwo');
    expect(over.take('request')).toBe('one\ntwo');
    expect(over.take('request')).toBeNull();
  });
});
