import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfErrorComponent } from './df-error.component';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

describe('DfErrorComponent', () => {
  let component: DfErrorComponent;
  let fixture: ComponentFixture<DfErrorComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfErrorComponent,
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
            data: {
              pipe: () => {
                return {
                  subscribe: (fn: (value: any) => void) => fn({}),
                };
              },
            },
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfErrorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('offers no second try to someone without access', () => {
    const show = (status: number, message: string) => {
      component.error = normalizeError(
        new HttpErrorResponse({ status, error: { error: { message } } })
      );
      fixture.detectChanges();
      const buttons = '.error-actions button';
      return [
        component.noAccess,
        component.headline,
        fixture.nativeElement.querySelectorAll(buttons).length,
      ];
    };
    expect(show(403, 'Forbidden')).toEqual([true, null, 1]);
    expect(show(500, 'boom')).toEqual([false, 'errors.http5xx', 2]);
  });
});
