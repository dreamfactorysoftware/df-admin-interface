import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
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
