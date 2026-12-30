import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { SemanticCatalogApiService } from 'src/app/adf-semantic-catalog/semantic-catalog-api.service';
import { readFileSync } from 'fs';
import { DfMcpCodesComponent } from './df-mcp-codes.component';
import { McpPaidService } from './mcp-paid.service';

const en = JSON.parse(readFileSync('src/assets/i18n/en.json', 'utf8'));

const term = (status: string) => ({
  kind: 'term',
  status,
  definition: { maps_to: { table: 'loan', field: 'state' } },
});

function show(
  entries: object[] | null,
  { comments = 0, passesOn = false, asksFirst = false } = {}
) {
  const semantic = {
    list: jest.fn(() =>
      entries ? of(entries) : throwError(() => ({ status: 404 }))
    ),
    seedDryRun: jest.fn(() => of({ entries: Array(comments).fill({}) })),
  };
  TestBed.configureTestingModule({
    imports: [
      DfMcpCodesComponent,
      TranslocoTestingModule.forRoot({
        langs: { en },
        translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        preloadLangs: true,
      }),
    ],
    providers: [
      provideRouter([]),
      { provide: SemanticCatalogApiService, useValue: semantic },
      {
        provide: McpPaidService,
        useValue: { asksFirstBy: () => of(asksFirst) },
      },
    ],
  });
  const fixture = TestBed.createComponent(DfMcpCodesComponent);
  fixture.componentRef.setInput('api', 'lending');
  fixture.componentRef.setInput('table', 'loan');
  fixture.componentRef.setInput('columns', ['state']);
  fixture.componentRef.setInput('server', 3);
  fixture.componentRef.setInput('passesOn', passesOn);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  return {
    semantic,
    text: el.textContent?.replace(/\s+/g, ' ').trim(),
    link: el.querySelector('a')?.getAttribute('href'),
  };
}

describe('DfMcpCodesComponent', () => {
  it('leads to the comments the database has', () => {
    const { text, link } = show([], { comments: 5 });
    expect(text).toBe(
      'The model does not know what state means. 5 comments in the database: use them'
    );
    expect(link).toBe('/ai/semantic-catalog/lending?server=3');
  });

  it('leads to where somebody can say it', () => {
    expect(show([]).text).toBe(
      'The model does not know what state means. Say what it means'
    );
  });

  it('asks a database that sends a bill for each use for nothing', () => {
    const { semantic, link } = show([], { comments: 5, asksFirst: true });
    expect(semantic.seedDryRun).not.toHaveBeenCalled();
    expect(link).toBeTruthy();
  });

  it('knows a draft, and what is approved but not passed on', () => {
    expect(show([term('draft')]).text).toContain('waits to be approved');
    TestBed.resetTestingModule();
    expect(show([term('approved')]).text).toContain('does not pass it on');
  });

  it('is silent where the model is told, and where nothing keeps meanings', () => {
    expect(show([term('approved')], { passesOn: true }).text).toBe('');
    TestBed.resetTestingModule();
    expect(show(null).text).toBe('');
  });
});
