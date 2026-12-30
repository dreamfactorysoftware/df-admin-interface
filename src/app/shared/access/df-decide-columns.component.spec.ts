import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { column } from 'src/app/adf-data-masking/dm-testing';
import { DfForEverybodyService } from './df-for-everybody.service';
import { DfDecideColumnsComponent } from './df-decide-columns.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const en = {
  ...require('src/assets/i18n/en.json'),
  dataMasking: require('src/assets/i18n/dataMasking/en.json'),
};

describe('DfDecideColumnsComponent', () => {
  const ref = (name: string) => ({
    service: 'crm',
    table: 'users',
    column: name,
  });
  const known = [
    column({
      id: 'crm.users.note',
      column: 'note',
      table: 'users',
      service: 'crm',
      verdict: 'review',
      class: 'email',
    }),
    column({
      id: 'crm.users.id',
      column: 'id',
      table: 'users',
      service: 'crm',
      verdict: 'clear',
      class: null,
      checked: false,
      uncheckedReason: 'key_column',
    }),
  ];
  let fixture: ComponentFixture<DfDecideColumnsComponent>;
  const api = {
    columns: jest.fn(() => of(known)),
    decideMany: jest.fn((..._: unknown[]) => of([])),
    undecide: jest.fn((..._: unknown[]) => of({})),
  };
  const may = jest.fn((..._: unknown[]) => of(true));
  const el = () => fixture.nativeElement as HTMLElement;
  const row = (name: string) =>
    el().querySelector(`[data-testid="decide-crm.users.${name}"]`)!;
  const press = (at: Element, id: string) => {
    at.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    jest.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [
        DfDecideColumnsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: DfDataMaskingApiService, useValue: api },
        { provide: DfForEverybodyService, useValue: { may } },
      ],
    });
    fixture = TestBed.createComponent(DfDecideColumnsComponent);
    fixture.componentRef.setInput('columns', [ref('note'), ref('id')]);
    fixture.detectChanges();
  });

  it('decides a column with one press, and the row says what', () => {
    const decided = jest.fn();
    fixture.componentInstance.decided.subscribe(decided);
    press(row('note'), 'decide-personal');
    expect(api.decideMany).toHaveBeenCalledWith(['crm.users.note'], 'email');
    expect(decided).toHaveBeenCalledWith([ref('note')]);
    // It is off the list now, and its row stays with the answer.
    fixture.componentRef.setInput('columns', [ref('id')]);
    fixture.detectChanges();
    expect(row('note').querySelector('.said')?.textContent).toBe('Personal');
    row('note').querySelector<HTMLButtonElement>('button.act')!.click();
    expect(api.undecide).toHaveBeenCalledWith('crm.users.note');
  });

  it('asks for the kind only where nothing tells it', () => {
    press(row('id'), 'decide-personal');
    expect(api.decideMany).not.toHaveBeenCalled();
    fixture.componentInstance.personal(
      fixture.componentInstance.open(),
      'username'
    );
    expect(api.decideMany.mock.calls).toEqual([
      [['crm.users.note'], 'email'],
      [['crm.users.id'], 'username'],
    ]);
  });

  it('decides the ticked ones together', () => {
    fixture.componentInstance.tickAll(true);
    fixture.detectChanges();
    press(el().querySelector('.all')!, 'decide-not');
    expect(api.decideMany).toHaveBeenCalledWith(
      ['crm.users.note', 'crm.users.id'],
      null
    );
    expect(fixture.componentInstance.open()).toEqual([]);
  });

  it('saves nothing for everybody when somebody leaves it', () => {
    may.mockReturnValueOnce(of(false));
    press(row('note'), 'decide-not');
    expect(may).toHaveBeenCalledWith([{ ...ref('note'), class: null }]);
    expect(api.decideMany).not.toHaveBeenCalled();
    press(row('note'), 'decide-not');
    expect(api.decideMany).toHaveBeenCalledWith(['crm.users.note'], null);
  });
});
