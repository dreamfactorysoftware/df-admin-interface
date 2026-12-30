import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Driver } from 'src/app/shared/types/service';
import { DfDriverMissingComponent } from './df-driver-missing.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const SERVICES = require('src/assets/i18n/services/en.json');
const ROOT = require('src/assets/i18n/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

describe('DfDriverMissingComponent', () => {
  function create() {
    TestBed.configureTestingModule({
      imports: [
        DfDriverMissingComponent,
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...ROOT, services: SERVICES } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    });
    const fixture = TestBed.createComponent(DfDriverMissingComponent);
    fixture.componentRef.setInput('type', 'oracle');
    fixture.componentRef.setInput('label', 'Oracle');
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const el: HTMLElement = fixture.nativeElement;
    const loaded = jest.fn();
    fixture.componentInstance.loaded.subscribe(loaded);
    return {
      loaded,
      text: () => el.textContent?.replace(/\s+/g, ' ') ?? '',
      links: () => Array.from(el.querySelectorAll('a')).map(a => a.href),
      again: () =>
        el.querySelector<HTMLElement>('[data-testid=driver-again]')?.click(),
      answer: (driver?: Driver) => {
        http
          .expectOne(r => r.url.endsWith('/system/service_type/oracle'))
          .flush({ name: 'oracle', driver });
        fixture.detectChanges();
      },
    };
  }
  const MISSING: Driver = {
    loaded: false,
    needs: 'oci8',
    fix: {
      installation: 'docker',
      untilRebuild: true,
      commands: [
        { do: 'install_client', url: 'https://example.com/client' },
        { do: 'install_driver', command: 'pecl install {client_folder}' },
        { do: 'restart', command: 'docker restart {container}' },
      ],
    },
  };

  it('shows how to install it, and goes on once it is there', () => {
    const page = create();
    page.answer(MISSING);
    expect(page.text()).toContain('The PHP extension oci8 is missing.');
    expect(page.links()).toEqual(['https://example.com/client']);
    expect(page.text()).toContain('pecl install {client_folder}');
    expect(page.text()).toContain('is the folder below /opt/oracle');
    expect(page.text()).toContain('until the container is made anew');

    page.again();
    page.answer(MISSING);
    expect(page.text()).toContain('Still missing.');
    expect(page.loaded).not.toHaveBeenCalled();

    page.again();
    page.answer({ loaded: true, needs: 'oci8' });
    expect(page.loaded).toHaveBeenCalled();
  });

  it('refers to the maker where there are no commands', () => {
    const page = create();
    page.answer({ ...MISSING, fix: { installation: 'server', commands: [] } });
    expect(page.text()).toContain('The maker of the database');
    expect(page.text()).toContain('oci8');
  });

  it('names who can do it to somebody who gets no commands', () => {
    const page = create();
    page.answer({ loaded: false, needs: 'oci8' });
    expect(page.text()).toContain('Somebody with access to the server');
  });
});
