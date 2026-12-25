import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfSnackbarService } from '../../services/df-snackbar.service';
import { DfSecurityConfigComponent } from './df-security-config.component';

describe('DfSecurityConfigComponent', () => {
  let fixture: ComponentFixture<DfSecurityConfigComponent>;
  let step: DfSecurityConfigComponent;
  let http: HttpTestingController;
  let done: Array<string | null>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfSecurityConfigComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: DfSnackbarService, useValue: { openSnackBar: jest.fn() } },
      ],
    });
    fixture = TestBed.createComponent(DfSecurityConfigComponent);
    step = fixture.componentInstance;
    step.serviceName = 'claims';
    step.serviceId = 7;
    done = [];
    step.done.subscribe(key => done.push(key));
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  const role = () => http.expectOne('/api/v2/system/role');
  const app = () => http.expectOne(r => r.url.startsWith('/api/v2/system/app'));
  const option = (key: string) => step.options.find(o => o.key === key)!;

  it('starts with read access to the tables', () => {
    step.save();
    const access =
      role().request.body.resource[0].role_service_access_by_role_id;
    expect(access).toEqual([
      expect.objectContaining({
        service_id: 7,
        component: '_table/*',
        verb_mask: 1,
        requestor_mask: 3,
      }),
    ]);
  });

  it('gives each part its own level', () => {
    option('tables').level = 'write';
    step.select(option('procedures'), true);
    option('procedures').level = 'full';
    step.save();
    const access =
      role().request.body.resource[0].role_service_access_by_role_id;
    expect(access.map((a: any) => [a.component, a.verb_mask])).toEqual([
      ['_table/*', 15],
      ['_proc/*', 31],
    ]);
  });

  it('lets Everything stand alone', () => {
    step.select(option('all'), true);
    expect(step.options.filter(o => o.selected).map(o => o.key)).toEqual([
      'all',
    ]);
    step.select(option('schema'), true);
    expect(step.options.filter(o => o.selected).map(o => o.key)).toEqual([
      'schema',
    ]);
  });

  it('hands on the new key', async () => {
    step.save();
    role().flush({ resource: [{ id: 3 }] });
    const request = app();
    expect(request.request.body.resource[0]).toMatchObject({
      name: 'claims_app',
      role_id: 3,
    });
    request.flush({ resource: [{ id: 4, apiKey: 'the-key' }] });
    await fixture.whenStable();
    expect(done).toEqual(['the-key']);
  });

  it('adds only the key when it is tried again after the role was made', () => {
    step.save();
    role().flush({ resource: [{ id: 3 }] });
    app().flush(null, { status: 500, statusText: 'Error' });
    expect(done).toEqual([]);
    expect(step.saving).toBe(false);
    step.save();
    app();
  });

  it('takes the focus, as the form before it is gone', async () => {
    document.body.appendChild(fixture.nativeElement);
    step.ngAfterViewInit();
    await new Promise(done => setTimeout(done));
    expect(document.activeElement?.tagName).toBe('H2');
  });

  it('asks for a part when none is chosen, and saves nothing', () => {
    step.options.forEach(o => step.select(o, false));
    step.save();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('mat-error')).not.toBeNull();
    step.select(option('schema'), true);
    step.save();
    role();
  });
});
