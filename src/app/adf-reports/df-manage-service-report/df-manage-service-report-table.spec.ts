import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfManageServiceReportTableComponent } from './df-manage-service-report-table.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { of } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

describe('DfManageServiceReportTableComponent', () => {
  let component: DfManageServiceReportTableComponent;
  let fixture: ComponentFixture<DfManageServiceReportTableComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfManageServiceReportTableComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
      ],
      providers: [
        provideTransloco({
          config: {
            defaultLang: 'en',
            availableLangs: ['en'],
          },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({}),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfManageServiceReportTableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows local time and names the row field each column sorts by', () => {
    // Local parts, so the test holds in every time zone.
    const moment = new Date(2026, 11, 24, 15, 39, 11).toISOString();
    const row = {
      id: 1,
      serviceId: null,
      serviceName: 'claims',
      userEmail: 'admin@example.com',
      action: 'Service created',
      requestVerb: 'POST',
      createdDate: moment,
      lastModifiedDate: moment,
    };
    const [time] = component.columns;
    expect(time.cell(row)).toBe('Dec 24, 2026, 15:39');
    component.columns.forEach(c => expect(row).toHaveProperty(c.columnDef));
  });
});
