import { Clipboard } from '@angular/cdk/clipboard';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Caller } from 'src/app/shared/access/access.types';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { DfPresentationService } from 'src/app/shared/services/df-presentation.service';
import { of, throwError } from 'rxjs';
import {
  DfHandoverDialogComponent,
  HandoverData,
} from './df-handover-dialog.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

const KEY = 'abcdef0123456789';
const caller = {
  keyId: 4,
  name: 'Claims dashboard',
  apiKey: KEY,
  rows: [
    {
      service: 'claims',
      component: '_table/members/*',
      verbMask: 1,
      requestorMask: 1,
    },
  ],
} as unknown as Caller;

describe('DfHandoverDialogComponent', () => {
  let copy: jest.Mock;
  let close: jest.Mock;

  const create = (extra: Partial<HandoverData>) => {
    copy = jest.fn(() => true);
    close = jest.fn();
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfHandoverDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: Clipboard, useValue: { copy } },
        { provide: MatDialogRef, useValue: { close } },
        { provide: DfPresentationService, useValue: { on$: of(false) } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            serviceName: 'claims',
            serviceLabel: 'Health claims',
            tables: ['claims', 'members'],
            callers: [],
            isDatabase: true,
            valuesFor: () =>
              of({ masked: [{ place: 'members.ssn' }], real: [] }),
            ...extra,
          },
        },
      ],
    });
    TestBed.inject(DfServerAddressService).address.set('https://api.test');
    const fixture = TestBed.createComponent(DfHandoverDialogComponent);
    fixture.detectChanges();
    const find = (id: string) =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        `[data-testid="${id}"]`
      );
    return { fixture, find };
  };

  it('shows the text with the key covered and copies it without', () => {
    const { find } = create({ callers: [caller] });
    expect(find('handover')?.textContent).toContain('/_table/members?limit=5');
    expect(find('handover')?.textContent).not.toContain(KEY);
    expect(find('handover')?.textContent).toContain('members.ssn');
    expect(find('openapi-file')).not.toBeNull();
    expect(find('handover-key')).not.toBeNull();
    find('handover-copy')?.click();
    expect(copy.mock.lastCall[0]).not.toContain(KEY);
  });

  it('starts with the key that can do the least, never one that writes', () => {
    const row = caller.rows[0];
    const wide = {
      ...caller,
      keyId: 1,
      rows: [{ ...row, component: '_table/*' }],
    };
    const writer = { ...caller, keyId: 2, rows: [{ ...row, verbMask: 31 }] };
    const chosen = (data: Partial<HandoverData>) => {
      TestBed.resetTestingModule();
      return create(data).fixture.componentInstance.caller()?.keyId;
    };
    expect(chosen({ callers: [wide, writer, caller] })).toBe(4);
    expect(chosen({ callers: [writer] })).toBeUndefined();
    expect(chosen({ callers: [writer, caller] })).toBe(4);
  });

  it('has an example that adds a record for a key that may', () => {
    const { rows } = caller;
    const writer = { ...caller, rows: [{ ...rows[0], verbMask: 3 }] };
    const { find, fixture } = create({ callers: [writer] });
    fixture.componentInstance.choose(writer.keyId);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v2/claims/_schema/members')
      .flush({ field: [{ name: 'plan', type: 'string', allowNull: false }] });
    fixture.detectChanges();
    find('copy-texts-try')?.querySelector('button')?.click();
    fixture.detectChanges();
    const ways = find('copy-texts')!.querySelectorAll('mat-button-toggle');
    expect(ways[1].getAttribute('data-testid')).toBe('copy-texts-write');
    find('copy-texts-write')?.querySelector('button')?.click();
    fixture.detectChanges();
    expect(find('copy-texts-changes')?.textContent).toContain('members');
    expect(find('handover')?.textContent).toContain(
      `-d '{"resource":[{"plan":"string"}]}'`
    );
  });

  it('names the key at the buttons', () => {
    const { fixture } = create({ callers: [caller] });
    const buttons = fixture.nativeElement.querySelector('.with');
    expect(buttons?.textContent).toContain(caller.name);
  });

  it('closes when its link leads to another page', () => {
    const { find, fixture } = create({ callers: [caller] });
    find('copy-texts-try')?.querySelector('button')?.click();
    fixture.detectChanges();
    find('copy-texts-web')?.querySelector('button')?.click();
    fixture.detectChanges();
    // To publish it, after trying it.
    const host: HTMLElement = fixture.nativeElement;
    host
      .querySelector<HTMLElement>(
        'mat-button-toggle-group[data-testid="copy-texts-web"] > :last-child button'
      )
      ?.click();
    fixture.detectChanges();
    const link = find('copy-texts-where')?.querySelector('a');
    link?.addEventListener('click', event => event.preventDefault());
    link?.click();
    expect(close).toHaveBeenCalled();
  });

  it('says nothing about a key in a text without one', () => {
    const { find, fixture } = create({});
    expect(find('handover')?.textContent).toContain('YOUR_API_KEY');
    // Nothing to choose from.
    expect(find('handover-key')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain(
      en.giveAccess.texts.apart
    );
    find('handover-copy')?.click();
    expect(copy.mock.calls[0][0]).toBe(find('handover')?.textContent);
  });

  it('does not leave out silently which columns come masked', () => {
    const valuesFor = jest
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('off')))
      .mockReturnValue(of({ masked: [{ place: 'members.ssn' }], real: [] }));
    const { find, fixture } = create({ callers: [caller], valuesFor });
    fixture.detectChanges();
    expect((find('handover-copy') as HTMLButtonElement).disabled).toBe(true);
    find('copy-texts-lacks')?.querySelector('button')?.click();
    fixture.detectChanges();
    expect(valuesFor).toHaveBeenLastCalledWith(caller, true);
    expect(find('handover')?.textContent).toContain('members.ssn');
    expect((find('handover-copy') as HTMLButtonElement).disabled).toBe(false);
  });
});
