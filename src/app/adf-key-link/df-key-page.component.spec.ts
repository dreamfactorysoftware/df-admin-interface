import { Clipboard } from '@angular/cdk/clipboard';
import { Location } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { DfKeyPageComponent } from './df-key-page.component';
import { OpenedKey, accessOf } from './opened-key';

const KEY = 'ab'.repeat(32);
const OPENED: OpenedKey = {
  name: 'Claims app',
  api_key: KEY,
  active: true,
  can: [
    {
      service: 'claims',
      label: 'Claims',
      type: 'sqlite',
      components: ['_table/a/*', '_table/b/*', '_table/c/*'],
      verbs: ['GET'],
    },
  ],
  made_by: 'Ada',
  expires_at: '2026-12-28 08:00:00',
};

describe('DfKeyPageComponent', () => {
  const copy = jest.fn(() => true);
  const replaceState = jest.fn();
  const ask = jest.fn();
  const answer = (status: number, body: unknown = {}, wait?: string) => ({
    status,
    ok: status === 200,
    json: () => Promise.resolve(body),
    headers: { get: () => wait ?? null },
  });
  let fixture: ComponentFixture<DfKeyPageComponent>;
  const before = window.fetch;
  afterEach(() => (window.fetch = before));

  const open = (
    token: string | null = 'T0ken',
    session: string | null = null
  ) => {
    [copy, replaceState, ask].forEach(mock => mock.mockClear());
    window.fetch = ask;
    TestBed.configureTestingModule({
      imports: [
        DfKeyPageComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: Clipboard, useValue: { copy } },
        { provide: Location, useValue: { replaceState } },
        { provide: DfUserDataService, useValue: { token: session } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap(token ? { token } : {})) },
        },
      ],
    });
    fixture = TestBed.createComponent(DfKeyPageComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  };
  const find = (id: string) =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);

  it('asks only when pressed, and takes the token out of the address', async () => {
    const page = open();
    expect(ask).not.toHaveBeenCalled();
    expect(document.querySelector('meta[name="referrer"]')).not.toBeNull();
    ask.mockResolvedValue(answer(200, OPENED));
    await page.show();
    fixture.detectChanges();
    expect(JSON.parse(ask.mock.calls[0][1].body)).toEqual({ token: 'T0ken' });
    expect(ask.mock.calls[0][0]).not.toContain('T0ken');
    expect(fixture.nativeElement.textContent).not.toContain(KEY);
    find('key-page-reveal').click();
    fixture.detectChanges();
    expect(find('key-page-key').textContent).toBe(KEY);
    expect(find('key-page-text').textContent).not.toContain(KEY);
    expect(replaceState).toHaveBeenCalledWith('/key');
    find('key-page-copy').click();
    expect(copy).toHaveBeenLastCalledWith(KEY);
    fixture.destroy();
    expect(document.querySelector('meta[name="referrer"]')).toBeNull();
  });

  it('opens it without a session that has ended', async () => {
    const page = open('T0ken', 'old');
    ask.mockResolvedValueOnce(answer(401));
    ask.mockResolvedValueOnce(answer(200, OPENED));
    await page.show();
    const sent = ask.mock.calls.map(([, { headers }]) =>
      Object.keys(headers).includes('X-DreamFactory-Session-Token')
    );
    expect(sent).toEqual([true, false]);
    expect(page.key()?.name).toBe('Claims app');
  });

  it('says why there is no key, and offers another try only where it helps', async () => {
    const context = { code: 'key_changed', key: 'replaced', at: null };
    const cases: Array<[unknown, string, boolean]> = [
      [
        answer(410, { error: { context: { code: 'opened' } } }),
        'opened',
        false,
      ],
      [answer(410, { error: { context } }), 'replaced', false],
      [answer(404), 'none', false],
      [answer(429, {}, '30'), 'wait', false],
      [null, 'lost', true],
    ];
    for (const [reply, why, again] of cases) {
      TestBed.resetTestingModule();
      const page = open();
      if (reply) ask.mockResolvedValue(reply);
      else ask.mockRejectedValue(new TypeError('offline'));
      await page.show();
      expect([page.wrong()?.why, page.again()]).toEqual([why, again]);
      fixture.destroy();
    }
  });

  it('has nothing to press without a token', () => {
    open(null);
    expect(find('key-page-show')).toBeNull();
    expect(find('key-page-wrong').textContent).toContain('wrong.empty');
  });

  it('counts no tables that it does not know of', () => {
    expect(accessOf(OPENED).apis[0]).toMatchObject({
      tables: ['a', 'b', 'c'],
      words: { key: 'access.words.parts' },
    });
    const [{ components, ...rest }] = OPENED.can;
    const one = { can: [{ ...rest, components: components.slice(0, 1) }] };
    expect(accessOf(one).apis[0].words.key).toBe('access.words.readsOne');
    const all = { can: [{ ...rest, components: ['_table/*'] }] };
    expect(accessOf(all).apis[0].words.key).toBe('access.words.parts');
  });
});
