import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { DfNewsService } from './df-news.service';
import { NewsItem } from './news.types';

const HOUR = 3_600_000;

describe('DfNewsService', () => {
  let news: DfNewsService;
  let http: HttpTestingController;
  let answers: Record<string, unknown[] | number>;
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
  });

  /** Answers by the name of the resource, a number being an error status. */
  function serve(): void {
    for (let round = 0; round < 8; round++) {
      for (const req of http.match(() => true)) {
        if (req.request.method === 'POST') {
          saved.push(req.request.body.resource[0].value);
          req.flush({});
          continue;
        }
        const name = req.request.url
          .replace(/^\/(api\/v2|_internal)\/(system\/)?/, '')
          .replace(/\?.*/, '');
        const answer = answers[name] ?? [];
        if (typeof answer === 'number') {
          req.flush({}, { status: answer, statusText: 'x' });
        } else {
          req.flush({ resource: answer });
        }
      }
    }
  }
  function since(from: Date | null): NewsItem[] {
    let items: NewsItem[] = [];
    news.since(from).subscribe(i => (items = i));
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

  it('puts a refused key first and leads to it', () => {
    answers = {
      app: [app(4, 'Dashboard')],
      access_usage: [use(4, 'Dashboard', { lastDeniedAt: ago(HOUR) })],
    };
    const [item] = since(new Date(Date.now() - 5 * HOUR));
    expect(item).toMatchObject({
      kind: 'refused',
      tone: 'needs',
      text: 'Dashboard was refused',
      link: '/api-connections/api-keys/4',
      action: 'See why',
    });
  });

  it('calms down once the key was edited after the refusal', () => {
    answers = {
      app: [app(4, 'Dashboard', { lastModifiedDate: ago(HOUR / 2) })],
      access_usage: [use(4, 'Dashboard', { lastDeniedAt: ago(HOUR) })],
    };
    const [item] = since(new Date(Date.now() - 5 * HOUR));
    expect(item.tone).toBe('plain');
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
      since(new Date(Date.now() - 5 * HOUR)).find(i => i.kind === 'refused')
        ?.text
    ).toBe('Old was refused');
  });

  it('tells a first call from the keys seen in the last visit', () => {
    const end = Date.now() - 5 * HOUR;
    answers = {
      custom: [],
      'user/custom': [
        {
          name: 'ui_visit',
          value: {
            start: end - HOUR,
            seen: end,
            previous: null,
            used: null,
            usedNow: [4],
          },
        },
      ],
      app: [app(4, 'Known'), app(5, 'New one')],
      access_usage: [
        use(4, 'Known', { lastUsedAt: ago(HOUR), requests30d: 9 }),
        use(5, 'New one', { lastUsedAt: ago(HOUR), requests30d: 1 }),
      ],
    };
    let from: Date | null = null;
    news.lastVisit().subscribe(d => (from = d));
    serve();
    expect(from).toEqual(new Date(end));
    expect(since(from).map(i => i.text)).toEqual([
      'New one made its first call',
    ]);
    // Seen now, so it is no first call in the next visit.
    expect(saved[saved.length - 1]['usedNow']).toEqual([4, 5]);
  });

  it('leaves out own changes and keeps those of others', () => {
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
        { id: 2, name: 'Priya Shah', email: 'priya@example.org' },
      ],
      role: [role(1, 'Mine', 1), role(2, 'Hers', 2)],
    };
    const from = new Date(Date.now() - 5 * HOUR);
    expect(since(from).map(i => i.text)).toEqual([
      'Priya Shah changed the role Hers',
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
});
