import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { RULE_FIXTURES, bookOf } from 'src/app/shared/rules/rules.fixture';
import { DfRequestLinesComponent } from './df-request-lines.component';
import { DraftStore } from './draft.store';
import { readText } from './line/read-text';

/* eslint-disable @typescript-eslint/no-var-requires */
const RULES = require('../../assets/i18n/rules/en.json');
const DRAFT = require('../../assets/i18n/draft/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

function show(text: string) {
  const book = bookOf(RULE_FIXTURES.small);
  const callers = [{ id: 'key:12', name: 'Order dashboard', role: 4 }];
  TestBed.configureTestingModule({
    imports: [
      DfRequestLinesComponent,
      RouterTestingModule,
      TranslocoTestingModule.forRoot({
        langs: { en: { rules: RULES, draft: DRAFT } },
        translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        preloadLangs: true,
      }),
    ],
    providers: [
      {
        provide: DraftStore,
        useValue: {
          api: (name: string) => book.api(name),
          roleOf: () => null,
          names: () => ({ callers }),
          rules: {
            book: () => book,
            rule: (...of: Parameters<typeof book.rule>) => book.rule(...of),
          },
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(DfRequestLinesComponent);
  fixture.componentRef.setInput(
    'lines',
    readText(text, {
      apis: book.apis.map(api => ({
        name: api.name,
        label: api.label,
        kind: api.kind,
        tables: book.tables(api).names,
      })),
      callers,
      roles: [],
    })
  );
  fixture.detectChanges();
  return fixture;
}

it('leads from a refused call to the refused calls of that table', () => {
  const page = show('Order dashboard gets 401 on card_vault').nativeElement;
  const href = page.querySelector('li a').getAttribute('href');
  expect(href).toContain('key=12');
  expect(href).toContain('outcome=refused');
  expect(href).toContain('table=card_vault');
});

it('answers a question among pasted lines and drafts nothing for it', () => {
  const fixture = show(
    'Can Order dashboard read card_vault?\nKiosk reads item'
  );
  const [question, rule] = fixture.nativeElement.querySelectorAll('li');
  expect(question.textContent).toContain('No. Order dashboard reads');
  expect(question.querySelector('a').getAttribute('href')).toContain(
    'table=card_vault'
  );
  expect(question.querySelector('button')).toBeNull();
  expect(rule.querySelector('button')).not.toBeNull();
  expect(fixture.componentInstance.rules()).toHaveLength(1);
});

it('says which rows a line means, and leads a group to its page', () => {
  const page = show(
    'Kiosk reads item where price is 3\ngroup Sales reads item\nhttps://pets.example.com/openapi.json'
  ).nativeElement;
  const [rule, group, network] = page.querySelectorAll('li');
  expect(rule.textContent).toContain('Only rows: price is 3.');
  expect(group.textContent).toContain('Sales');
  expect(group.querySelector('a').getAttribute('href')).toContain(
    '/api-security/authentication'
  );
  expect(network.textContent).toContain('pets.example.com');
  expect(network.querySelector('button')).not.toBeNull();
});
