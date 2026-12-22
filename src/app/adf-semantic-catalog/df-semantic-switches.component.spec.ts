import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, of, throwError } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSemanticSwitchesComponent } from './df-semantic-switches.component';
import { SemanticMcpServer, SemanticOverviewRow } from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

const server = (
  id: number,
  over: Partial<SemanticMcpServer> = {}
): SemanticMcpServer => ({
  id,
  name: `mcp${id}`,
  label: `Server ${id}`,
  isActive: true,
  semanticCatalog: false,
  exposes: ['claims'],
  ...over,
});

const row = (service: string, approved: number): SemanticOverviewRow => ({
  service,
  label: `The ${service}`,
  counts: { term: { approved, draft: 4 } },
});

describe('DfSemanticSwitchesComponent', () => {
  let fixture: ComponentFixture<DfSemanticSwitchesComponent>;
  let api: Record<string, jest.Mock>;
  let dialog: { open: jest.Mock; openDialogs: unknown[] };
  let snackbar: { openSnackBar: jest.Mock };
  let agree: boolean;
  let saved: Array<{ id: number; on: boolean }>;

  function setup(
    servers: SemanticMcpServer[],
    rows: SemanticOverviewRow[] = []
  ) {
    agree = true;
    saved = [];
    api = {
      overview: jest.fn(() => of(rows)),
      setSemanticCatalog: jest.fn(() => of({})),
    };
    dialog = {
      open: jest.fn(() => ({ afterClosed: () => of(agree) })),
      openDialogs: [],
    };
    snackbar = { openSnackBar: jest.fn() };
    TestBed.configureTestingModule({
      imports: [
        DfSemanticSwitchesComponent,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        { provide: SemanticCatalogApiService, useValue: api },
        { provide: DfSnackbarService, useValue: snackbar },
      ],
    });
    TestBed.overrideProvider(MatDialog, { useValue: dialog });
    fixture = TestBed.createComponent(DfSemanticSwitchesComponent);
    fixture.componentRef.setInput('service', 'claims');
    fixture.componentRef.setInput('servers', servers);
    fixture.componentInstance.switched.subscribe(e => saved.push(e));
    // Focus only works on elements that are in the document.
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  }

  afterEach(() => fixture.nativeElement.remove());

  const buttons = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll('[role="switch"]')
    ) as HTMLButtonElement[];
  const q = (id: string) =>
    fixture.nativeElement.querySelector(
      `[data-testid="${id}"]`
    ) as HTMLElement | null;
  const on = (b: HTMLButtonElement) => b.getAttribute('aria-checked');
  const flip = (i = 0) => {
    buttons()[i].click();
    fixture.detectChanges();
  };
  const toast = () => snackbar.openSnackBar.mock.calls[0];

  it('leads to the MCP servers when none serves the database', () => {
    setup([]);
    expect(q('semantic-connect')!.getAttribute('href')).toBe('/ai/mcp');
    expect(buttons()).toHaveLength(0);
  });

  it('labels each switch with its server and says what it does', () => {
    setup([server(1, { semanticCatalog: true }), server(2)]);
    const labels = fixture.nativeElement.querySelectorAll('label');
    expect(Array.from(labels, (l: any) => l.textContent.trim())).toEqual([
      'Server 1',
      'Server 2',
    ]);
    expect(buttons().map(b => [b.getAttribute('aria-label'), on(b)])).toEqual([
      ['Send to Server 1', 'true'],
      ['Send to Server 2', 'false'],
    ]);
    expect(q('semantic-switches-all')).toBeNull();
  });

  it('folds more than three', () => {
    setup([1, 2, 3, 4, 5].map(i => server(i)));
    expect(buttons()).toHaveLength(3);
    expect(q('semantic-switches-all')!.textContent).toContain('Show all 5');
    q('semantic-switches-all')!.click();
    fixture.detectChanges();
    expect(buttons()).toHaveLength(5);
    // The button is gone; the keyboard carries on where the list grew.
    expect(document.activeElement).toBe(buttons()[3]);
  });

  it('a server for this database alone is switched without a question', () => {
    setup([server(1)]);
    flip();
    expect(api['overview']).not.toHaveBeenCalled();
    expect(api['setSemanticCatalog']).toHaveBeenCalledWith(1, true);
    expect(saved).toEqual([{ id: 1, on: true }]);
    expect(toast()).toEqual([
      'Server 1 now gets this catalog. Connected agents get it when they reconnect.',
      'success',
    ]);
  });

  it('other databases without anything approved are no reason to ask', () => {
    setup(
      [server(1, { exposes: ['claims', 'lending'] })],
      [row('claims', 3), row('lending', 0), row('hr', 8)]
    );
    flip();
    expect(dialog.open).not.toHaveBeenCalled();
    expect(saved).toHaveLength(1);
  });

  it.each([
    [false, 'Send to Server 1?', 'starts getting', 'Send'],
    [true, 'Stop sending to Server 1?', 'stops getting', 'Stop sending'],
  ])(
    'names the other databases it reaches (was on: %p)',
    (semanticCatalog, title, says, confirm) => {
      setup(
        [server(1, { semanticCatalog, exposes: null })],
        [row('claims', 3), row('lending', 1), row('empty', 0), row('hr', 8)]
      );
      agree = false;
      flip();
      const { data } = dialog.open.mock.calls[0][1];
      expect(data).toEqual({
        title,
        message: `Server 1 also ${says} the catalogs of The lending and The hr.`,
        confirm,
      });
      expect(api['setSemanticCatalog']).not.toHaveBeenCalled();
      expect(on(buttons()[0])).toBe(String(semanticCatalog));

      agree = true;
      flip();
      expect(api['setSemanticCatalog']).toHaveBeenCalledWith(
        1,
        !semanticCatalog
      );
      expect(saved).toEqual([{ id: 1, on: !semanticCatalog }]);
    }
  );

  it('does not list fifty names', () => {
    setup(
      [server(1, { exposes: null })],
      Array.from({ length: 50 }, (_, i) => row(`db${i}`, 1))
    );
    flip();
    expect(dialog.open.mock.calls[0][1].data.message).toBe(
      'Server 1 also starts getting the catalogs of The db0, The db1, The db2, The db3, The db4, and 45 more.'
    );
  });

  it('goes back when the change is refused, with the reason', () => {
    setup([server(1, { semanticCatalog: true })]);
    api['setSemanticCatalog'].mockReturnValue(
      throwError(() => ({ raw: { error: { message: 'Not allowed' } } }))
    );
    flip();
    expect(on(buttons()[0])).toBe('true');
    expect(saved).toEqual([]);
    expect(toast()).toEqual(['Not allowed', 'error']);
  });

  it('changes nothing when the other databases cannot be read', () => {
    setup([server(1, { exposes: null })]);
    api['overview'].mockReturnValue(throwError(() => ({ status: 500 })));
    flip();
    expect(api['setSemanticCatalog']).not.toHaveBeenCalled();
    expect(on(buttons()[0])).toBe('false');
    expect(toast()[1]).toBe('error');
  });

  it('ignores a second flip while the first is being saved', () => {
    setup([server(1)]);
    const answer = new Subject<unknown>();
    api['setSemanticCatalog'].mockReturnValue(answer);
    flip();
    flip();
    expect(api['setSemanticCatalog']).toHaveBeenCalledTimes(1);
    expect(on(buttons()[0])).toBe('true');
    answer.next({});
    expect(saved).toEqual([{ id: 1, on: true }]);
  });
});
