import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');
import { DfUndoComponent } from './df-undo.component';

describe('DfUndoComponent', () => {
  it('asks why, and takes back with or without an answer', () => {
    TestBed.configureTestingModule({
      imports: [
        DfUndoComponent,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
    });
    const fixture = TestBed.createComponent(DfUndoComponent);
    const el: HTMLElement = fixture.nativeElement;
    const sent: string[] = [];
    fixture.componentInstance.undo.subscribe(reason => sent.push(reason));
    const press = (id: string) => {
      el.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.click();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    press('undo');
    expect(sent).toEqual([]);
    expect(el.querySelector('label')?.textContent).toContain('Why');
    el.querySelector('input')!.value = ' wrong column ';
    press('undo-send');
    press('undo');
    press('undo-send');
    expect(sent).toEqual(['wrong column', '']);
  });
});
