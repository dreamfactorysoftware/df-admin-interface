import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { URLS } from 'src/app/shared/constants/urls';
import { DfConfigPackageComponent } from './df-config-package.component';

describe('DfConfigPackageComponent', () => {
  let fixture: ComponentFixture<DfConfigPackageComponent>;
  let page: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfConfigPackageComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
    });
    fixture = TestBed.createComponent(DfConfigPackageComponent);
    page = fixture.nativeElement;
    document.body.appendChild(page);
    fixture.detectChanges();
  });

  afterEach(() => page.remove());

  it('keeps the focus on Download and asks once while it runs', () => {
    const http = TestBed.inject(HttpTestingController);
    const download = page.querySelector<HTMLButtonElement>(
      '[data-testid="config-export"]'
    )!;
    download.focus();
    download.click();
    fixture.detectChanges();
    expect(download.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(download);

    download.click();
    http
      .expectOne(URLS.CONFIG_PACKAGE)
      .flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(download.getAttribute('aria-disabled')).toBeNull();
    expect(document.activeElement).toBe(download);
  });
});
