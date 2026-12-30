import { HttpParams } from '@angular/common/http';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import type { AlertChannel } from 'src/app/adf-alerts/df-alert-channels.service';
import { DfNewsService, newsOfAlerts } from './df-news.service';
import { NewsItem } from './news.types';

const HOUR = 3_600_000;

describe('DfNewsService', () => {
  let news: DfNewsService;
  let http: HttpTestingController;
  let answers: Record<
    string,
    unknown[] | number | ((params: HttpParams) => object)
  >;
  /** What the log of calls says to the question for answered ones. */
  let okCalls: unknown[];
  let saved: Array<Record<string, unknown>>;
  const me = { id: 1, email: 'me@example.org' };
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        {
          provide: DfUserDataService,
          useValue: { userData$: new BehaviorSubject(me), userData: me },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: {
            system: { resource: [{ name: 'role' }, { name: 'app' }] },
          },
        },
      ],
    });
    news = TestBed.inject(DfNewsService);
    http = TestBed.inject(HttpTestingController);
    saved = [];
    answers = {};
    okCalls = [];
  });

  /** Answers by the name of the resource, a number being an error status. */
  function serve(): void {
    for (let round = 0; round < 16; round++) {
      for (const req of http.match(() => true)) {
        if (req.request.method === 'POST') {
          saved.push(req.request.body.resource[0].value);
          req.flush({});
          continue;
        }
        const name = req.request.url
          .replace(/^\/(api\/v2|_internal)\/(system\/)?/, '')
          .replace(/\?.*/, '');
        const answer =
          req.request.params.get('outcome') === 'ok'
            ? okCalls
            : (answers[name] ?? (name.endsWith('_log') ? 404 : []));
        if (typeof answer === 'function') {
          req.flush(answer(req.request.params));
        } else if (typeof answer === 'number') {
          req.flush({}, { status: answer, statusText: 'x' });
        } else {
          req.flush({ resource: answer });
        }
      }
    }
  }
  function since(from: Date | null): NewsItem[] {
    let items: NewsItem[] = [];
    news.since(from).subscribe({
      next: found => (items = found.items),
      error: () => undefined,
    });
    serve();
    return items;
  }
  const app = (id: number, name: string, extra = {}) => ({
    id,
    name,
    created_by_id: 1,
    createdById: 1,
    createdDate: ago(99 * HOUR),
    lastModifiedDate: ago(50 * HOUR),
    ...extra,
  });
  const use = (subjectId: number, name: string, extra = {}) => ({
    subjectId,
    name,
    isActive: true,
    lastUsedAt: null,
    lastDeniedAt: null,
    requests30d: 0,
    topServices: [],
    ...extra,
  });

  it('names a refused key and leads to it', () => {
    answers = {
      app: [app(4, 'Dashboard')],
      access_usage: [use(4, 'Dashboard', { lastDeniedAt: ago(HOUR) })],
    };
    const [item] = since(new Date(Date.now() - 5 * HOUR));
    expect(item).toMatchObject({
      kind: 'refused',
      tone: 'plain',
      text: 'Dashboard was refused',
      link: '/api-connections/api-keys/4',
      action: 'See why',
    });
  });

  it('says so when the key was edited after the refusal', () => {
    answers = {
      app: [app(4, 'Dashboard', { lastModifiedDate: ago(HOUR / 2) })],
      access_usage: [use(4, 'Dashboard', { lastDeniedAt: ago(HOUR) })],
    };
    // The change itself comes before a refusal that it has settled.
    const [change, item] = since(new Date(Date.now() - 5 * HOUR));
    expect(change.kind).toBe('changed');
    expect(item.action).toBeUndefined();
    expect(item.detail).toBe('Its access was changed since');
  });

  it('says that a stopped key is still called only when it was refused later', () => {
    const stoppedAt = (ms: number) => ({
      app: [app(4, 'Old', { lastModifiedDate: ago(ms) })],
      access_usage: [
        use(4, 'Old', { isActive: false, lastDeniedAt: ago(HOUR) }),
      ],
    });
    answers = stoppedAt(2 * HOUR);
    expect(since(new Date(Date.now() - 5 * HOUR))[0].text).toBe(
      'Old is stopped and still being called'
    );
    news.forget();
    answers = stoppedAt(HOUR / 2);
    expect(
      since(new Date(Date.now() - 5 * HOUR)).find(i => i.id === 'refused-4')
        ?.text
    ).toBe('Old was refused');
  });

  it('knows when the last visit ended', () => {
    const end = Date.now() - 5 * HOUR;
    answers = {
      'user/custom': [
        {
          name: 'ui_visit',
          value: { start: end - HOUR, seen: end, previous: null },
        },
      ],
      app: [app(4, 'Known')],
      access_usage: [use(4, 'Known', { lastUsedAt: ago(HOUR) })],
    };
    let from: Date | null = null;
    news.lastVisit().subscribe(d => (from = d));
    serve();
    expect(from).toEqual(new Date(end));
    // That a key works is no news.
    expect(since(from)).toEqual([]);
  });

  it('finds a key behind another one that fills the newest calls', () => {
    const call = (id: number, appId: number, reason: string) => ({
      id,
      at: ago(HOUR - id),
      appId,
      caller: `Key ${appId}`,
      service: 'claims',
      table: 'members',
      resource: '_table/members',
      verb: 'GET',
      status: 403,
      outcome: 'refused',
      reason,
      console: false,
    });
    const sums = [
      { ...call(0, 4, ''), refused: 9000, lastReason: 'signed_out' },
      { ...call(0, 5, ''), refused: 2, lastReason: 'not_allowed' },
    ];
    const log = (summary: object) => (params: HttpParams) =>
      params.get('view') === 'summary'
        ? summary
        : params.get('app_id') === '5'
          ? { resource: [call(1, 5, 'not_allowed')] }
          : { resource: [call(9, 4, 'signed_out')], meta: { nextBefore: 9 } };
    const app5 = {
      app: [app(4, 'Key 4'), app(5, 'Key 5')],
      'claims/_table': ['members'],
    };
    answers = { ...app5, request_log: log({ resource: sums }) };
    const from = new Date(Date.now() - 5 * HOUR);
    expect(since(from).map(i => [i.text, i.detail])).toEqual([
      [
        'Key 5 was refused reading members',
        '2 calls refused in 7 days, claims.',
      ],
    ]);

    // What was left out is not passed off as a quiet time.
    news.forget();
    answers = {
      ...app5,
      request_log: log({ resource: [], meta: { truncated: true } }),
    };
    let error: unknown;
    news.since(from).subscribe({ error: e => (error = e) });
    serve();
    expect(error).toBeInstanceOf(Error);
  });

  it('tells from the logs which table was refused and what changed it', () => {
    const call = (id: number, hours: number, extra: object) => ({
      id,
      at: ago(hours * HOUR),
      app_id: 4,
      appId: 4,
      caller: 'Dashboard',
      service: 'claims',
      table: 'members',
      resource: '_table/members',
      verb: 'GET',
      status: 403,
      outcome: 'refused',
      reason: 'not_allowed',
      console: false,
      userId: null,
      agent: null,
      ...extra,
    });
    const row = (verbMask: number) => ({
      id: 9,
      service: 'claims',
      serviceId: 10,
      component: '_table/members/*',
      verbMask,
      requestorMask: 1,
    });
    answers = {
      app: [app(4, 'Dashboard', { roleId: 3 })],
      service: [{ id: 10, name: 'claims', label: 'Health claims' }],
      role: [{ id: 3, isActive: true, roleServiceAccessByRoleId: [] }],
      admin: [{ id: 2, name: 'Paula Reed', email: 'paula@example.org' }],
      'claims/_table': ['members'],
      request_log: params =>
        params.get('view') === 'summary'
          ? { resource: [{ ...call(0, 1, {}), refused: 13 }] }
          : { resource: [call(8, 1, {}), call(7, 1.5, {})] },
      change_log: [
        {
          id: 5,
          at: ago(2 * HOUR),
          actorId: 2,
          actor: 'paula@example.org',
          type: 'role',
          recordId: 3,
          name: 'Underwriting',
          action: 'changed',
          changes: [{ field: 'access', id: 9, old: row(1), new: null }],
        },
      ],
    };
    okCalls = [call(3, 4, { outcome: 'ok', status: 200, reason: null })];
    const start = new Date(Date.now() - 5 * HOUR);
    const [refused, changed] = since(start);
    // The link opens the calls that the line counts.
    expect(refused.query).toMatchObject({
      table: 'members',
      outcome: 'refused',
    });
    // Seven days, which is what the list shows by itself.
    expect(refused.query).not.toHaveProperty('since');
    expect(refused).toMatchObject({
      tone: 'needs',
      text: 'Dashboard was refused reading members',
    });
    expect(refused.detail).toMatch(
      /^13 calls refused in 7 days, Health claims\. Paula Reed changed the role Underwriting .*before that it was allowed\.$/
    );
    expect(changed.text).toBe('Paula Reed changed the role Underwriting');
  });

  it('takes changes only from the log where there is one', () => {
    answers = {
      admin: [{ id: 2, name: 'Paula Reed', email: 'paula@example.org' }],
      role: [
        {
          id: 9,
          name: 'Known from its record',
          createdDate: ago(3 * HOUR),
          lastModifiedDate: ago(3 * HOUR),
          createdById: 2,
        },
      ],
      change_log: [
        {
          id: 5,
          at: ago(2 * HOUR),
          actorId: 2,
          actor: 'paula@example.org',
          type: 'role',
          recordId: 3,
          name: 'Underwriting',
          action: 'created',
          changes: [],
        },
      ],
    };
    const start = new Date(Date.now() - 5 * HOUR);
    expect(since(start).map(({ text }) => text)).toEqual([
      'Paula Reed created the role Underwriting',
    ]);
  });

  it('tells what others changed, and lists the own changes', () => {
    const role = (id: number, name: string, by: number) => ({
      id,
      name,
      createdDate: ago(99 * HOUR),
      lastModifiedDate: ago(HOUR),
      lastModifiedById: by,
    });
    answers = {
      admin: [
        { id: 1, name: 'Me', email: me.email, createdDate: ago(999 * HOUR) },
        { id: 2, name: 'Paula Reed', email: 'paula@example.org' },
      ],
      role: [role(1, 'Mine', 1), role(2, 'Hers', 2)],
    };
    const from = new Date(Date.now() - 5 * HOUR);
    expect(since(from).map(i => i.text)).toEqual([
      'Paula Reed changed the role Hers',
      '1 change by you',
    ]);
    let all: string[] = [];
    news.changes(from).subscribe(a => (all = a.rows.map(c => c.name)));
    serve();
    expect(all.sort()).toEqual(['Hers', 'Mine']);
  });

  it('does not hide an author this admin may not look up', () => {
    answers = {
      admin: 403,
      role: [
        {
          id: 2,
          name: 'Theirs',
          createdDate: ago(99 * HOUR),
          lastModifiedDate: ago(HOUR),
          lastModifiedById: 7,
        },
      ],
    };
    expect(since(new Date(Date.now() - 5 * HOUR))[0].text).toBe(
      'Another admin changed the role Theirs'
    );
  });

  it('works without any source, and names the reads that failed', () => {
    answers = {
      access_usage: 404,
      'alerts/log': 403,
      app: 500,
      role: 500,
      admin: 403,
      custom: 404,
      'user/custom': 500,
      service: 404,
      service_type: 404,
    };
    const from = new Date(Date.now() - HOUR);
    expect(since(from)).toEqual([]);
    let missing: string[] = [];
    news.changes(from).subscribe(a => (missing = a.missing));
    serve();
    expect(missing).toEqual(['role changes', 'key changes']);
    // A visit that could not be read is not overwritten.
    expect(saved).toEqual([]);
  });

  it('asks once for all who read at the same time', fakeAsync(() => {
    news.keys().subscribe();
    news.keys().subscribe();
    expect(http.match(r => r.url.includes('access_usage'))).toHaveLength(1);
    tick(21_000);
    news.keys().subscribe();
    expect(http.match(r => r.url.includes('access_usage'))).toHaveLength(1);
  }));

  it('begins with alerts that do not arrive, whenever that began', () => {
    const channel = {
      id: 3,
      name: 'E-mail',
      type: 'email',
      target: 'a@example.org',
      is_active: true,
      last_failed_at: ago(HOUR),
      failing_since: ago(48 * HOUR),
      last_error: 'The mail server mail.example.org, port 25, did not answer.',
    } as AlertChannel;
    const [item, ...rest] = newsOfAlerts([], new Date(), [
      { ...channel, state: 'fails' },
      { ...channel, id: 4, state: 'delivers' },
      // An older server does not say how messages arrive.
      channel,
    ]);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ first: true, tone: 'needs', link: '/alerts' });
    expect(item.text).toMatch(/^Alert mails have not arrived since /);
    expect(item.detail).toBe(channel.last_error);
  });

  it('counts as many own changes as the list of changes shows', () => {
    const at = ago(HOUR);
    const one = (id: number, type: string) => ({
      id,
      at,
      actorId: 1,
      actor: 'Dora Hale',
      type,
      recordId: 3,
      name: 'Web',
      action: 'changed',
      origin: 'api',
      changes: [],
    });
    answers = {
      change_log: [one(1, 'role'), one(2, 'role'), one(3, 'alert_rule')],
    };
    const start = new Date(Date.now() - 5 * HOUR);
    expect(since(start).map(({ text }) => text)).toEqual([
      '3 changes with your account over the API',
    ]);
  });
});
