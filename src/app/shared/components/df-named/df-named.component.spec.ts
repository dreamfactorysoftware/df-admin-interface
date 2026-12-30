import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfNamedComponent } from './df-named.component';

describe('DfNamedComponent', () => {
  it('marks the names in a text and leaves the text as it is', () => {
    TestBed.configureTestingModule({
      imports: [
        DfNamedComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: { stop: 'Stop {{who}} on {{api}} now' } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    });
    const fixture = TestBed.createComponent(DfNamedComponent);
    fixture.componentRef.setInput('key', 'stop');
    fixture.componentRef.setInput('names', { who: 'il_App_0', api: 'db' });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toBe('Stop il_App_0 on db now');
    expect(
      Array.from(el.querySelectorAll('.df-name'), one => one.textContent)
    ).toEqual(['il_App_0', 'db']);
  });
});
