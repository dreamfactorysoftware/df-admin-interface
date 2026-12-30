import { HttpClientTestingModule } from '@angular/common/http/testing';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Clipboard } from '@angular/cdk/clipboard';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, of, throwError } from 'rxjs';
import { McpPaidService } from 'src/app/adf-mcp/mcp-paid.service';
import { DfSemanticRunComponent } from './df-semantic-run.component';
import {
  SemanticParam,
  SemanticRequest,
  SemanticRunResult,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

const request = (over: Partial<SemanticRequest> = {}): SemanticRequest => ({
  method: 'GET',
  path: 'claims/_table/claims',
  query: { limit: 10 },
  ...over,
});
const total = (label = 'paid') => ({ label, aggregate: true });
const group = (label: string) => ({ label, aggregate: false });
const result = (
  rows: SemanticRunResult['rows'],
  count: number | null = null
): SemanticRunResult => ({ rows, count });

describe('DfSemanticRunComponent', () => {
  let fixture: ComponentFixture<DfSemanticRunComponent>;
  let api: { request: jest.Mock; run: jest.Mock };
  let announce: jest.Mock;
  let copy: jest.Mock;
  let page: object;
  let asks: boolean;
  const agree = jest.fn(() => (asks = false));

  beforeEach(() => {
    api = { request: jest.fn(), run: jest.fn() };
    announce = jest.fn(() => Promise.resolve());
    copy = jest.fn(() => true);
    page = {};
    asks = false;
    agree.mockClear();
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfSemanticRunComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        { provide: SemanticCatalogApiService, useValue: api },
        { provide: LiveAnnouncer, useValue: { announce } },
        { provide: Clipboard, useValue: { copy } },
        {
          provide: McpPaidService,
          useValue: { asksFirstBy: () => of(asks), agree },
        },
        { provide: ActivatedRoute, useFactory: () => page },
      ],
    });
  });

  afterEach(() => fixture.nativeElement.remove());

  function create(inputs: Partial<DfSemanticRunComponent> = {}) {
    fixture = TestBed.createComponent(DfSemanticRunComponent);
    set({ service: 'claims', target: { id: 1 }, ...inputs });
    // Focus only works on elements that are in the page.
    document.body.appendChild(fixture.nativeElement);
  }

  function set(inputs: Partial<DfSemanticRunComponent>) {
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  }

  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
    fixture.nativeElement.querySelector(`[data-testid="semantic-run${id}"]`);
  const text = (el: Element | null) =>
    el?.textContent?.replace(/\s+/g, ' ').trim();
  const inputs = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="semantic-run-param"]'
      )
    ) as HTMLInputElement[];
  const button = () => q<HTMLButtonElement>('')!;
  const press = () => {
    button().click();
    fixture.detectChanges();
  };
  const type = (input: HTMLInputElement, value: string) => {
    if (input.type === 'checkbox') input.checked = value === 'true';
    else input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const enter = (input: HTMLInputElement) => {
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const cells = () =>
    Array.from(fixture.nativeElement.querySelectorAll('tr')).map(tr =>
      Array.from((tr as HTMLElement).children).map(td => text(td))
    );

  it('asks before it reads a database that can cost money', () => {
    asks = true;
    api.request.mockReturnValue(of(request()));
    api.run.mockReturnValue(of(result([])));
    create();
    press();
    expect(text(q('-costs'))).toContain('can cost money');
    press();
    expect(api.request).not.toHaveBeenCalled();
    expect(api.run).not.toHaveBeenCalled();
    q('-know')!.querySelector('input')!.click();
    fixture.detectChanges();
    press();
    expect(agree).toHaveBeenCalledWith([{ name: 'claims' }]);
    expect(api.run).toHaveBeenCalledTimes(1);
    expect(q('-costs')).toBeNull();
  });

  /** Runs once and shows what the server answered. */
  function show(
    req: SemanticRequest,
    res: SemanticRunResult,
    inputsFor: Partial<DfSemanticRunComponent> = {}
  ) {
    api.request.mockReturnValue(of(req));
    api.run.mockReturnValue(of(res));
    create(inputsFor);
    press();
  }

  it('runs nothing until it is pressed', () => {
    create();
    set({ target: { id: 2 } });
    expect(api.request).not.toHaveBeenCalled();
    expect(text(button())).toContain('Run');
    expect(q('-copy')).toBeNull();
  });

  it('is disabled while there is nothing valid to run', () => {
    create({ target: null });
    expect(button().disabled).toBe(true);
    set({ target: { id: 1 } });
    expect(button().disabled).toBe(false);
  });

  it('a total stands beside the button, with its unit, and runs again', () => {
    const req = request({ columns: [total()] });
    show(req, result([{ sum_paid_cents: '139199400' }]), { unit: 'US cents' });
    expect(api.request).toHaveBeenCalledWith('claims', { id: 1 }, {});
    expect(api.run).toHaveBeenCalledWith(req);
    expect(text(q('-single'))).toBe('139,199,400 US cents');
    expect(text(button())).toBe('Run');
    expect(button().getAttribute('aria-label')).toBe('Run');
    expect(q('-table')).toBeNull();
    expect(announce).toHaveBeenCalledWith('139,199,400 US cents');

    api.run.mockReturnValue(of(result([{ sum_paid_cents: '7' }])));
    press();
    expect(text(q('-single'))).toBe('7 US cents');
  });

  it('says what it runs', () => {
    const req = request({ columns: [total()] });
    show(req, result([{ n: 5 }]), { name: 'paid amount' });
    expect(button().getAttribute('aria-label')).toBe('Run paid amount');
    set({ target: { id: 2 }, name: 'active members' });
    expect(q('-single')).toBeNull();
    expect(button().getAttribute('aria-label')).toBe('Run active members');
  });

  describe('with Data Masking on', () => {
    const notes = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll(
          '[data-testid="semantic-run-note"]'
        )
      ).map(p => text(p as HTMLElement));
    const keyed = (label: string, key: string, aggregate = true) => ({
      label,
      key,
      aggregate,
    });

    it('rows without the calculation are not taken for its value', () => {
      const req = request({ columns: [keyed('m', 'max_ssn')] });
      const ids = [{ member_id: 1 }, { member_id: 2 }];
      for (const rows of [ids, ids.slice(0, 1)]) {
        show(req, result(rows));
        expect(notes()).toEqual([
          'm was not calculated. The column may be covered.',
        ]);
        expect(q('-single')).toBeNull();
        expect(q('-table')).toBeNull();
        expect(announce).toHaveBeenLastCalledWith(notes()[0]);
        fixture.nativeElement.remove();
      }
    });

    it('finds a calculation whatever the case of its key', () => {
      const req = request({ columns: [keyed('m', 'max_ssn')] });
      show(req, result([{ MAX_SSN: 7 }]));
      expect(text(q('-value'))).toBe('7');
      expect(notes()).toEqual([]);
    });

    it('keeps what was calculated, each under its own name', () => {
      show(
        request({
          columns: [
            keyed('state', 'state', false),
            keyed('Largest ssn', 'max_ssn'),
            keyed('Count', 'count_all'),
          ],
        }),
        result([{ count_all: 6000, state: 1000 }])
      );
      expect(cells()).toEqual([
        ['Count', 'state'],
        ['6,000', '1000'],
      ]);
      expect(notes()).toEqual([
        'Largest ssn was not calculated. The column may be covered.',
      ]);
    });

    it('says which columns the filter could not use', () => {
      const req = request({ columns: [total()] });
      const masking = { filter: ['full_name', 'ssn'], sort: null, more: 0 };
      show(req, { ...result([{ n: 0 }]), masking });
      expect(text(q('-value'))).toBe('0');
      expect(notes()).toEqual([
        'Conditions on covered columns match no rows: full_name, ssn',
      ]);
      expect(announce).toHaveBeenCalledWith(`0. ${notes()[0]}`);
      fixture.nativeElement.remove();
      show(req, {
        ...result([{ n: 0 }]),
        masking: { filter: [], sort: ['ssn'], more: 2 },
      });
      expect(notes()).toEqual([
        'A filter data masking could not check matched no rows · Not sorted or grouped by covered columns: ssn · +2 more',
      ]);
    });
  });

  it('keeps every digit of a decimal, and text that is not a number', () => {
    const one = request({ columns: [total()] });
    show(one, result([{ a: '12345678901234567890.123456789' }]));
    expect(text(q('-value'))).toBe('12,345,678,901,234,567,890.123456789');
    fixture.nativeElement.remove();
    show(one, result([{ a: '2026-12-01' }]));
    expect(text(q('-value'))).toBe('2026-12-01');
  });

  it('zero is a result; null is "No value"; no rows is "No rows"', () => {
    const one = request({ columns: [total()] });
    show(one, result([{ n: 0 }]));
    expect(text(q('-value'))).toBe('0');
    fixture.nativeElement.remove();
    show(one, result([{ n: null }]), { unit: 'US cents' });
    expect(text(q('-single'))).toBe('No value');
    fixture.nativeElement.remove();
    show(request({ columns: [group('status'), total()] }), result([]));
    expect(text(q('-single'))).toBe('No rows');
    expect(q('-table')).toBeNull();
  });

  it('a grouped metric is a table, labelled by position', () => {
    show(
      request({ columns: [group('status'), total('paid')] }),
      result([
        { status: 2, sum_paid_cents: '139199400' },
        { status: 1000, sum_paid_cents: null },
      ]),
      { unit: 'US cents' }
    );
    expect(cells()).toEqual([
      ['status', 'paid (US cents)'],
      ['2', '139,199,400'],
      // A code is not a quantity: no thousands separator.
      ['1000', 'null'],
    ]);
    expect(q('-part')).toBeNull();
    expect(q('-table')!.getAttribute('aria-label')).toBe('2 rows');
    expect(q('-table')!.tabIndex).toBe(0);
    expect(text(button())).toContain('Run');
  });

  it('never labels by position when the columns do not line up', () => {
    const columns = [group('status'), total('a'), total('b')];
    show(request({ columns }), result([{ status: 1, sum_a: 5 }]));
    expect(cells()[0]).toEqual(['status', 'sum_a']);
    fixture.nativeElement.remove();
    // JavaScript lists a key like "2024" first, whatever the server sent.
    show(
      request({ columns: [group('x'), total('y')] }),
      result([{ x: 1, '2024': 5 }])
    );
    expect(cells()[0]).toEqual(['2024', 'x']);
  });

  it('several calculations without a group are one table row', () => {
    show(
      request({ columns: [total('Average paid'), total('Count')] }),
      result([{ avg: '92799.600000000000', count_all: 6000 }]),
      { unit: 'US cents' }
    );
    expect(cells()).toEqual([
      ['Average paid', 'Count'],
      ['92,799.6', '6,000'],
    ]);
  });

  it('a query shows five rows at most, and of how many', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      plan_code: 'G',
      'Sent On': i ? `2025-01-0${i}` : null,
      member: { id: i },
      claim_id: 10000 + i,
    }));
    show(request(), result(rows, 1500), { kind: 'query' });
    expect(cells()).toHaveLength(6);
    expect(cells()[0]).toEqual(['plan_code', 'Sent On', 'member', 'claim_id']);
    expect(cells()[1]).toEqual(['G', 'null', '{"id":0}', '10000']);
    expect(text(q('-part'))).toBe('First 5 of 1,500');
    expect(announce).toHaveBeenCalledWith('First 5 of 1,500');
  });

  it('does not claim to know how many rows there are when it cannot', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ i }));
    const grouped = request({ columns: [group('i')] });
    show(grouped, result(rows(10)));
    expect(text(q('-part'))).toBe('First 5');
    fixture.nativeElement.remove();
    show(grouped, result(rows(7)));
    expect(text(q('-part'))).toBe('First 5 of 7');
    fixture.nativeElement.remove();
    // The query's own limit is 3, and more rows match.
    show(request({ query: { limit: 3, fields: 'i' } }), result(rows(3), 50));
    expect(text(q('-part'))).toBe('First 3 of 50');
  });

  it('a term answers with how many rows it means', () => {
    const term = request({
      query: { filter: 'status = 3', limit: 10, include_count: true },
    });
    show(term, result([{ claim_id: 1 }], 1500), { kind: 'term' });
    expect(text(q('-single'))).toBe('1,500 rows');
    expect(q('-table')).toBeNull();
    fixture.nativeElement.remove();
    show(term, result([{ claim_id: 1 }], 1), { kind: 'term' });
    expect(text(q('-single'))).toBe('1 row');
    fixture.nativeElement.remove();
    show(term, result([], 0), { kind: 'term' });
    expect(text(q('-single'))).toBe('No rows');
    fixture.nativeElement.remove();
    // A database that ignores include_count.
    const ten = Array.from({ length: 10 }, (_, i) => ({ i }));
    show(term, result(ten), { kind: 'term' });
    expect(text(q('-single'))).toBe('10+ rows');
  });

  it('an unsaved definition brings its own kind', () => {
    const bare = request({ query: { limit: 10, include_count: true } });
    const definition = { meaning: 'm', maps_to: { table: 'claims' } };
    show(bare, result([{ id: 1 }], 7), {
      target: { kind: 'term', definition },
    });
    expect(text(q('-single'))).toBe('7 rows');
    fixture.nativeElement.remove();
    show(bare, result([{ id: 1 }], 1), { kind: 'query' });
    expect(q('-table')).not.toBeNull();
  });

  describe('params', () => {
    const params: SemanticParam[] = [
      { name: 'since', type: 'date', description: 'First service date' },
      { name: 'least', type: 'integer' },
      { name: 'rate', type: 'number' },
      { name: 'test', type: 'boolean' },
      { name: 'plan', type: 'string' },
    ];

    it('asks on the first press, checks, and runs on Enter', () => {
      api.request.mockReturnValue(of(request({ columns: [total()] })));
      api.run.mockReturnValue(of(result([{ n: 5 }])));
      create({ params });
      expect(inputs()).toHaveLength(0);
      press();
      expect(api.request).not.toHaveBeenCalled();
      expect(inputs().map(i => i.type)).toEqual([
        'date',
        'number',
        'number',
        'checkbox',
        'text',
      ]);
      expect(inputs().map(i => text(i.closest('label')))).toEqual([
        'First service date',
        'least',
        'rate',
        'test',
        'plan',
      ]);
      expect(document.activeElement).toBe(inputs()[0]);

      // Empty values stay here: the browser points at the first one.
      press();
      expect(api.request).not.toHaveBeenCalled();

      type(inputs()[0], '2025-01-01');
      type(inputs()[1], '2');
      type(inputs()[2], '0.5');
      type(inputs()[4], ' G ');
      const event = enter(inputs()[4]);
      expect(event.defaultPrevented).toBe(true);
      expect(api.request).toHaveBeenCalledWith(
        'claims',
        { id: 1 },
        {
          since: '2025-01-01',
          least: '2',
          rate: '0.5',
          test: 'false',
          plan: 'G',
        }
      );
      expect(text(q('-value'))).toBe('5');
      expect(inputs()[0].value).toBe('2025-01-01');
    });

    it('a changed value takes away the answer to the old one', () => {
      const plan = [params[4]];
      api.request.mockReturnValue(of(request({ columns: [total()] })));
      const slow = new Subject<SemanticRunResult>();
      api.run.mockReturnValueOnce(of(result([{ n: 5 }])));
      api.run.mockReturnValueOnce(slow);
      create({ params: plan });
      press();
      type(inputs()[0], 'G');
      press();
      expect(text(q('-value'))).toBe('5');
      type(inputs()[0], 'S');
      expect(q('-value')).toBeNull();
      press();
      type(inputs()[0], 'B');
      expect(slow.observed).toBe(false);
    });

    it('remembers values while the page is open, and no longer', () => {
      api.request.mockReturnValue(of(request({ columns: [total()] })));
      api.run.mockReturnValue(of(result([{ n: 5 }])));
      const asked = [params[0], params[3]];
      create({ params: asked });
      press();
      type(inputs()[0], '2025-06-01');
      type(inputs()[1], 'true');
      fixture.destroy();

      // The same param of an entry on the other side of the page.
      create({ params: asked, target: { id: 2 } });
      press();
      expect(inputs()[0].value).toBe('2025-06-01');
      expect(inputs()[1].checked).toBe(true);
      fixture.destroy();

      page = {};
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [
          HttpClientTestingModule,
          DfSemanticRunComponent,
          NoopAnimationsModule,
          TranslocoTestingModule.forRoot(translocoEn),
        ],
        providers: [
          { provide: SemanticCatalogApiService, useValue: api },
          { provide: ActivatedRoute, useValue: page },
        ],
      });
      create({ params: asked });
      press();
      expect(inputs()[0].value).toBe('');
      expect(inputs()[1].checked).toBe(false);
    });
  });

  it('shows the sentence of the server, and says it', () => {
    api.request.mockReturnValue(
      throwError(() => ({
        raw: { error: { message: 'table &quot;x&quot; does not exist' } },
      }))
    );
    create();
    press();
    expect(text(q('-error'))).toBe('table "x" does not exist');
    expect(announce).toHaveBeenCalledWith('table "x" does not exist');
    expect(text(button())).toContain('Run');

    api.request.mockReturnValue(of(request({ columns: [total()] })));
    api.run.mockReturnValue(of(result([{ n: 1 }])));
    press();
    expect(q('-error')).toBeNull();
    expect(text(q('-value'))).toBe('1');
  });

  it('a second press replaces a slow request; leaving drops it', () => {
    const req = request({ columns: [total()] });
    api.request.mockReturnValue(of(req));
    const first = new Subject<SemanticRunResult>();
    const second = new Subject<SemanticRunResult>();
    api.run.mockReturnValueOnce(first).mockReturnValueOnce(second);
    create();
    press();
    expect(button().getAttribute('aria-busy')).toBe('true');
    press();
    expect(first.observed).toBe(false);
    second.next(result([{ n: 2 }]));
    fixture.detectChanges();
    expect(text(q('-value'))).toBe('2');
    expect(button().getAttribute('aria-busy')).toBeNull();

    const third = new Subject<SemanticRunResult>();
    api.run.mockReturnValueOnce(third);
    press();
    // The last answer stays until the next one.
    expect(text(q('-value'))).toBe('2');
    fixture.destroy();
    expect(third.observed).toBe(false);
  });

  it('another target or other params start over; an equal one does not', () => {
    const definition = {
      table: 'claims',
      aggregates: [{ function: 'COUNT', field: '*' }],
    };
    show(request({ columns: [total()] }), result([{ n: 5 }]), {
      target: { kind: 'metric', definition },
    });
    set({ target: { kind: 'metric', definition: { ...definition } } });
    expect(text(q('-value'))).toBe('5');
    set({
      target: {
        kind: 'metric',
        definition: { ...definition, filter: 'status = 1' },
      },
    });
    expect(q('-value')).toBeNull();

    press();
    expect(text(q('-value'))).toBe('5');
    set({ params: [{ name: 'since', type: 'date' }] });
    expect(q('-value')).toBeNull();
  });

  it('an entry that was saved again loses its result, not its values', () => {
    const params: SemanticParam[] = [{ name: 'since', type: 'date' }];
    create({ kind: 'metric', params });
    api.request.mockReturnValue(of(request({ columns: [total()] })));
    api.run.mockReturnValue(of(result([{ n: 5 }])));
    press();
    type(inputs()[0], '2025-01-01');
    press();
    expect(text(q('-value'))).toBe('5');

    set({ unit: 'US cents' });
    expect(text(q('-value'))).toBe('5');
    set({ target: { id: 1 } });
    expect(q('-value')).toBeNull();
    expect(inputs()[0].value).toBe('2025-01-01');
  });

  it('copies the URL of what it shows, ready to paste', () => {
    show(
      request({
        path: 'claims/_table/Appeal%20Letters',
        query: { filter: "outcome = 'won' and (a < 1)", limit: 10 },
      }),
      result([{ id: 1 }], 1),
      { kind: 'query' }
    );
    q('-copy')!.click();
    fixture.detectChanges();
    expect(copy).toHaveBeenCalledWith(
      `${window.location.origin}/api/v2/claims/_table/Appeal%20Letters` +
        '?filter=outcome%20%3D%20%27won%27%20and%20%28a%20%3C%201%29&limit=10'
    );
    expect(announce).toHaveBeenLastCalledWith('Copied');
    expect(text(q('-copy'))).toBe('Copied');
    expect(q('-copy')!.getAttribute('aria-label')).toBe('Copy request');
  });
});
