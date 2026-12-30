import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfServerCommandComponent } from './df-server-command.component';

/* eslint-disable-next-line @typescript-eslint/no-var-requires */
const en = require('../../../../assets/i18n/en.json');

describe('DfServerCommandComponent', () => {
  function show(command: string | string[]) {
    TestBed.configureTestingModule({
      imports: [
        DfServerCommandComponent,
        TranslocoTestingModule.forRoot({
          langs: { en },
          preloadLangs: true,
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
    });
    const fixture = TestBed.createComponent(DfServerCommandComponent);
    fixture.componentRef.setInput('command', command);
    fixture.detectChanges();
    const all = (id: string) =>
      Array.from<HTMLElement>(
        fixture.nativeElement.querySelectorAll(`[data-testid=${id}]`)
      ).map(el => el.textContent?.trim() ?? '');
    return {
      command: all('server-command')[0],
      fill: all('server-command-fill'),
    };
  }

  it('shows commands that belong together as one text', () => {
    const { command, fill } = show(['one', 'two']);
    expect(command).toBe('one\ntwo');
    expect(fill).toEqual([]);
  });

  it('says once what a name in braces stands for', () => {
    const { fill } = show([
      'docker cp a {container}:/a',
      'docker cp b {container}:/b',
    ]);
    expect(fill).toHaveLength(1);
    expect(fill[0]).toMatch(/^\{container\} is the name of the container/);
  });

  it('leaves braces alone that are no name of the server', () => {
    expect(show("awk '{print $1}'").fill).toEqual([]);
  });
});
