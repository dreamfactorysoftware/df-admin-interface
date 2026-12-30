import { HttpClientTestingModule } from '@angular/common/http/testing';
import { Clipboard } from '@angular/cdk/clipboard';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Observable, Subject, of, throwError } from 'rxjs';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { DfLineService } from 'src/app/shared/shell/df-line.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSemanticPreviewDialogComponent } from './df-semantic-preview-dialog.component';
import { SemanticPreviewBlock } from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

describe('DfSemanticPreviewDialogComponent', () => {
  let fixture: ComponentFixture<DfSemanticPreviewDialogComponent>;
  let preview: jest.Mock;
  const clipboard = { copy: jest.fn(() => true) };

  function setup(
    answer: Observable<SemanticPreviewBlock | null>,
    data: object = {},
    sources: object = {}
  ) {
    preview = jest.fn(() => answer);
    clipboard.copy.mockClear();
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfSemanticPreviewDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            service: 'my claims',
            servers: null,
            entries: [],
            ...data,
          },
        },
        { provide: MatDialogRef, useValue: {} },
        {
          provide: SemanticCatalogApiService,
          useValue: { preview, catalogTool: () => of('get_semantics') },
        },
        { provide: Clipboard, useValue: clipboard },
        { provide: DfSnackbarService, useValue: {} },
        {
          provide: TableReadersService,
          useValue: { sources: () => of(sources) },
        },
        { provide: DfLineService, useValue: { recent: () => [] } },
      ],
    });
    fixture = TestBed.createComponent(DfSemanticPreviewDialogComponent);
    fixture.detectChanges();
  }

  const q = (id: string) =>
    fixture.nativeElement.querySelector(
      `[data-testid="${id}"]`
    ) as HTMLElement | null;
  const URL = 'http://localhost/api/v2/my%20claims/_spec?model=semantics';

  it('shows the block as it is sent, and copies it', () => {
    const block = { guidance: 'Follow these.', metrics: [] };
    setup(of(block));
    expect(preview).toHaveBeenCalledWith('my claims');
    const json = q('semantic-json-block')!.textContent!;
    expect(JSON.parse(json)).toEqual({ semantics: block });
    q('semantic-json-copy')!.click();
    fixture.detectChanges();
    expect(clipboard.copy).toHaveBeenCalledWith(json);
    expect(q('semantic-json-copy')!.textContent).toContain('Copied');
    expect(q('semantic-json-copy-request')!.textContent).toContain('Copy');
  });

  it('gives the request that returns it', () => {
    setup(of({ guidance: 'x' }));
    expect(q('semantic-json-request')!.textContent).toContain(`GET ${URL}`);
    q('semantic-json-copy-request')!.click();
    expect(clipboard.copy).toHaveBeenCalledWith(URL);
  });

  it('says when nothing is approved yet', () => {
    setup(of(null));
    expect(q('semantic-json')!.textContent).toContain('Nothing approved yet');
    expect(q('semantic-json-block')).toBeNull();
    expect(q('semantic-json-request')).not.toBeNull();
  });

  it('shows what the key of an agent is sent, and what an administrator is', async () => {
    const asked = jest.fn((_url: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers(),
        text: () => Promise.resolve('{"semantics":{"guidance":"for Leo"}}'),
      })
    );
    const before = globalThis.fetch;
    globalThis.fetch = asked as unknown as typeof fetch;
    const server = { id: 3, label: 'Agent', semanticCatalog: true };
    const every = [
      { service: 'my claims', component: '*', verbMask: 1, requestorMask: 3 },
    ];
    setup(
      of({ guidance: 'everything' }),
      { servers: [server], entries: [{ kind: 'term', definition: {} }] },
      {
        servers: [{ id: 3, name: 'agent', takesKeys: true, asksRole: false }],
        roles: [
          { id: 6, name: 'None', active: true, rows: [] },
          { id: 7, name: 'Reader', active: true, rows: every },
        ],
        // The first one receives nothing.
        keys: [
          { id: 4, name: 'Batch', apiKey: 'k-4', active: true, roleId: 6 },
          { id: 5, name: 'Leo', apiKey: 'k-5', active: true, roleId: 7 },
        ],
        people: [],
      }
    );
    await new Promise(done => setTimeout(done));
    fixture.detectChanges();
    globalThis.fetch = before;
    expect(asked.mock.calls[0][0]).toBe(
      '/api/v2/my%20claims/_spec?model=semantics'
    );
    expect(preview).not.toHaveBeenCalled();
    expect(q('semantic-json-block')!.textContent).toContain('for Leo');
    expect(fixture.componentInstance.receiver?.name).toBe('Leo');
    expect(q('semantic-json-tool')!.textContent).toContain('get_semantics');
    fixture.componentInstance.choose(null);
    fixture.detectChanges();
    expect(q('semantic-json-block')!.textContent).toContain('everything');
  });

  it('shows that it is loading, then why it failed, and retries', () => {
    const answer = new Subject<SemanticPreviewBlock | null>();
    setup(answer);
    expect(fixture.nativeElement.querySelector('df-skeleton')).not.toBeNull();
    answer.error({ raw: { error: { message: 'boom' } } });
    fixture.detectChanges();
    const alert = fixture.nativeElement.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('boom');
    preview.mockReturnValue(of({ guidance: 'x' }));
    alert.querySelector('button').click();
    fixture.detectChanges();
    expect(q('semantic-json-block')).not.toBeNull();
  });
});
