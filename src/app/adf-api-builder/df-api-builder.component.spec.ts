import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfApiBuilderComponent } from './df-api-builder.component';

const API = { id: 4, name: 'care', label: 'Care', basePath: 'care' };
const BILLS = { id: 11, name: 'bills', label: 'Bills', type: 'pgsql' };
const CLAIMS = { id: 10, name: 'claims', label: 'Claims', type: 'pgsql' };

describe('DfApiBuilderComponent', () => {
  let fixture: ComponentFixture<DfApiBuilderComponent>;
  let page: DfApiBuilderComponent;
  let http: HttpTestingController;
  let sources: { serviceId: number }[];

  const host = () => fixture.nativeElement as HTMLElement;
  const find = (selector: string) =>
    host().querySelector<HTMLElement>(selector);
  const button = (text: string) =>
    Array.from(host().querySelectorAll('button')).find(
      b => b.textContent?.trim() === text
    )!;

  const answer = (method: string, url: string): unknown => {
    if (method === 'POST') return { resource: [{ id: 9 }] };
    if (method === 'PUT') return { id: 4 };
    if (url.endsWith('/system/service')) return { resource: [CLAIMS, BILLS] };
    if (url.endsWith('/service_type')) {
      return { resource: [{ name: 'pgsql', label: 'PostgreSQL' }] };
    }
    if (url.endsWith('/apis')) return { resource: [API] };
    if (
      url.endsWith('/builder/services') ||
      url.endsWith('_builder/services')
    ) {
      return { resource: sources };
    }
    if (url.endsWith('/_schema')) return { resource: [{ name: 'visits' }] };
    if (url.endsWith('/_schema/visits')) return { field: [{ name: 'id' }] };
    return { resource: [] };
  };
  /** Answers requests until none is left, then lets the timers run. */
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      fixture.detectChanges();
      http
        .match(() => true)
        .filter(r => !r.cancelled)
        .forEach(r =>
          r.flush(answer(r.request.method, r.request.url) as object)
        );
      fixture.detectChanges();
      await new Promise(resolve => setTimeout(resolve));
    }
    fixture.detectChanges();
  };

  beforeEach(async () => {
    sources = [{ serviceId: 10 }];
    TestBed.configureTestingModule({
      imports: [
        DfApiBuilderComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: {} },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              routeConfig: { path: ':id' },
              paramMap: convertToParamMap({ id: '4' }),
            },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DfApiBuilderComponent);
    page = fixture.componentInstance;
    document.body.append(host());
    await settle();
  });
  afterEach(() => host().remove());

  it('names the type of a source as the API list does', () => {
    expect(find('df-api-builder-workspace li small')?.textContent).toBe(
      'PostgreSQL'
    );
  });

  it('puts the focus in a new endpoint, then on its row', async () => {
    button('Add endpoint').click();
    await settle();
    expect(document.activeElement).toBe(find('.endpoint-source'));
    expect(page.hasUnsavedChanges()).toBe(false);

    page.chooseSourceService('claims');
    await settle();
    page.chooseSourceTable('visits');
    await settle();
    expect(page.hasUnsavedChanges()).toBe(true);
    page.saveEndpoint();
    await settle();
    expect(document.activeElement).toBe(
      find('.endpoint-open[aria-expanded="true"]')
    );
    // Reading the saved endpoint back is not a change.
    expect(page.hasUnsavedChanges()).toBe(false);
    page.toggleField('id', false);
    expect(page.hasUnsavedChanges()).toBe(true);
  });

  it('keeps the focus on the button that replaces Publish', async () => {
    button('Publish').click();
    await settle();
    expect(document.activeElement).toBe(button('Move to draft'));
  });

  it('returns to Edit details after saving them', async () => {
    button('Edit details').click();
    fixture.detectChanges();
    page.apiForm.markAsDirty();
    expect(page.hasUnsavedChanges()).toBe(true);
    page.saveApi();
    await settle();
    expect(document.activeElement).toBe(find('.edit-details'));
    expect(page.hasUnsavedChanges()).toBe(false);
  });

  it('returns to the select after adding a source', async () => {
    const select = find('df-api-builder-workspace mat-select');
    select?.click();
    await settle();
    document.querySelector<HTMLElement>('mat-option')?.click();
    await settle();
    (document.activeElement as HTMLElement).blur();
    button('Add source').click();
    await settle();
    expect(document.activeElement).toBe(select);
  });
});

describe('DfApiBuilderComponent with something to save', () => {
  const REL = 'Visits_by_member_id';
  const DRAFT = {
    service: 'claims',
    table: 'members',
    fields: ['id', 'plan'],
    path: '/members',
    limit: 50,
    order: 'id DESC',
    filter: "(plan = '007')",
    related: [{ name: REL, fields: ['day'] }],
  };
  let fixture: ComponentFixture<DfApiBuilderComponent>;
  let http: HttpTestingController;
  let posts: Array<{ url: string; body: string | object }>;
  let links: object[];
  let endpointFails: boolean;

  const answer = (method: string, url: string): object => {
    if (method === 'POST') return { resource: [{ id: 9 }] };
    if (url.endsWith('/system/service')) return { resource: [CLAIMS, BILLS] };
    if (url.endsWith('/apis')) return { resource: [API] };
    if (url.endsWith('_builder/services')) return { resource: links };
    if (url.endsWith('/_schema/members')) {
      return {
        field: [
          { name: 'id', type: 'id' },
          { name: 'plan', type: 'string' },
          { name: 'ssn', type: 'string' },
        ],
        related: [{ name: REL, type: 'has_many', refTable: 'visits' }],
      };
    }
    if (url.endsWith('/_schema/visits')) {
      return { field: [{ name: 'day' }, { name: 'room' }] };
    }
    return { resource: [] };
  };
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      fixture.detectChanges();
      for (const { request, flush } of http
        .match(() => true)
        .filter(r => !r.cancelled)
        .map(r => ({ request: r.request, flush: r.flush.bind(r) }))) {
        if (request.method === 'POST') posts.push(request);
        if (
          endpointFails &&
          /POST.*endpoints/.test(request.method + request.url)
        )
          flush({}, { status: 500, statusText: 'Error' });
        else flush(answer(request.method, request.url));
      }
      await new Promise(resolve => setTimeout(resolve));
    }
    fixture.detectChanges();
  };
  async function open() {
    history.replaceState({ endpoint: DRAFT }, '');
    TestBed.configureTestingModule({
      imports: [
        DfApiBuilderComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              routeConfig: { path: 'create' },
              paramMap: convertToParamMap({}),
            },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const go = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    fixture = TestBed.createComponent(DfApiBuilderComponent);
    await settle();
    return { page: fixture.componentInstance, go };
  }
  beforeEach(() => {
    posts = [];
    links = [];
    endpointFails = false;
  });
  afterEach(() => history.replaceState(null, ''));
  const sent = (part: string) =>
    posts
      .filter(({ url }) => url.endsWith(part))
      .map(({ body }) =>
        typeof body === 'string' ? JSON.parse(body).resource[0] : body
      );

  it('makes the API and the endpoint in one press', async () => {
    const { page, go } = await open();
    expect(page.apiForm.value.basePath).toBe('claims-api');
    page.saveEndpoint();
    await settle();
    expect(sent('/apis')).toHaveLength(1);
    const [endpoint] = sent('/endpoints');
    expect(endpoint).toMatchObject({ api_id: 9, path: '/members' });
    expect(endpoint.execution_plan.steps[0]).toMatchObject({
      service: 'claims',
      resource: '_table/members',
      params: {
        fields: 'id,plan',
        related: REL,
        // As the database writes it.
        [`${REL}_fields`]: 'day',
        filter: "plan = '007'",
        order: 'id DESC',
        limit: '50',
      },
    });
    expect(
      Object.keys(endpoint.response_schema.properties.resource.items.properties)
    ).toEqual(['id', 'plan', REL]);
    expect(go).toHaveBeenLastCalledWith(
      [page.builderPath, 9],
      expect.objectContaining({ state: { opened: 9 } })
    );
  });

  it('makes no second API when only the endpoint failed', async () => {
    const { page } = await open();
    endpointFails = true;
    page.saveEndpoint();
    await settle();
    endpointFails = false;
    page.saveEndpoint();
    await settle();
    expect(sent('/apis')).toHaveLength(1);
    expect(sent('/endpoints')).toHaveLength(2);
  });

  it('offers the APIs that take this source', async () => {
    const { page } = await open();
    expect(page.draftApis.map(({ id }) => id)).toEqual([4]);
    // A new one is chosen, and the field says so.
    expect(
      fixture.nativeElement.querySelector('[data-testid=draft-api]').textContent
    ).toContain('draft.new');
    page.chooseDraftApi(4);
    page.saveEndpoint();
    await settle();
    expect(sent('/apis')).toHaveLength(0);
    expect(sent('/endpoints')[0].api_id).toBe(4);
  });

  it('offers none that is made for other sources', async () => {
    links = [{ apiId: 4, serviceId: 11 }];
    const { page } = await open();
    expect(page.draftApis).toEqual([]);
  });

  it('leaves out a related table without a column', async () => {
    const { page } = await open();
    page.toggleRelatedField(REL, 'room', true);
    expect(page.relatedFields[REL]).toEqual(['day', 'room']);
    page.toggleRelatedField(REL, 'room', false);
    page.toggleRelatedField(REL, 'day', false);
    expect(page.endpointForm.value.executionPlan).not.toContain(REL);
  });
});
