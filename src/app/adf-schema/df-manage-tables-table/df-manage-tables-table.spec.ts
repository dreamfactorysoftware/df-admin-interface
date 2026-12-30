import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';

import { DfManageTablesTableComponent } from './df-manage-tables-table.component';
import { DfTablesListComponent } from './df-tables-list.component';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { of } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

describe('DfManageTablesTableComponent', () => {
  let component: DfManageTablesTableComponent;
  let fixture: ComponentFixture<DfManageTablesTableComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfManageTablesTableComponent,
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
            data: of({
              data: {
                resource: [
                  { name: 'claims', label: 'Claims' },
                  { name: 'v_people', label: 'Members' },
                ],
              },
            }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfManageTablesTableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('finds a table by its name or label without asking the server', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    const list = TestBed.createComponent(DfTablesListComponent);
    list.detectChanges();
    const host: HTMLElement = list.nativeElement;
    const box = host.querySelector<HTMLInputElement>('input[type=search]');
    const names = () =>
      Array.from(host.querySelectorAll('tr.mat-mdc-row')).map(row =>
        row.textContent?.includes('claims') ? 'claims' : 'v_people'
      );
    const type = (text: string) => {
      if (!box) throw new Error('no search field');
      box.value = text;
      box.dispatchEvent(new Event('input'));
      tick(300);
      list.detectChanges();
    };
    expect(names()).toEqual(['claims', 'v_people']);
    type(' MEMB');
    expect(names()).toEqual(['v_people']);
    type('nowhere');
    expect(names()).toEqual([]);
    type('');
    expect(names()).toEqual(['claims', 'v_people']);
    http.expectNone(({ url }) => url.includes('/_schema'));
  }));
});
