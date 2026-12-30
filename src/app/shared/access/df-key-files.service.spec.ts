import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfOpenApiFileService } from 'src/app/adf-api-docs/df-api-docs/df-openapi-file.service';
import { DfServerSettingsService } from '../services/df-server-settings.service';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { DfSetupService } from '../setup/df-setup.service';
import { Caller } from './access.types';
import { DfCallersService } from './df-callers.service';
import { DfKeyFilesService, filesFor } from './df-key-files.service';

const api = (name: string, type = 'mysql', group = 'database') => ({
  name,
  type,
  link: `/api-connections/api-types/${group}/1`,
});
const row = (service: string | null, component: string, verbMask = 1) => ({
  service,
  component,
  verbMask,
  requestorMask: 1,
});

describe('the files of a key', () => {
  const files = (rows: ReturnType<typeof row>[]) =>
    filesFor({ keyId: 4, name: 'Portal', rows } as Caller, [
      api('claims'),
      api('orders'),
      api('weather', 'rws', 'network'),
      api('tools', 'mcp', 'x'),
    ]);

  it('are those of the APIs that it can call', () => {
    expect(
      files([row('claims', '_table/members/*'), row('tools', '*')])
    ).toEqual([
      expect.objectContaining({
        service: 'claims',
        withTables: true,
        who: { key: 4 },
      }),
    ]);
  });

  it('are all of them for a role that allows every API', () => {
    expect(files([row(null, '*')]).map(f => [f.service, f.withTables])).toEqual(
      [
        ['claims', true],
        ['orders', true],
        ['weather', false],
      ]
    );
  });
});

describe('what is said once a file is saved', () => {
  const said = (onlyHere: boolean, canOpen: boolean) => {
    const openSnackBar = jest.fn();
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en: {} } })],
      providers: [
        {
          provide: DfCallersService,
          useValue: {
            all: () =>
              of([{ keyId: 4, name: 'Portal', rows: [row('claims', '*')] }]),
          },
        },
        {
          provide: DfSetupService,
          useValue: { state: signal({ rows: [api('claims')] }) },
        },
        {
          provide: DfOpenApiFileService,
          useValue: { save: () => of('claims.json'), onlyHere: () => onlyHere },
        },
        {
          provide: DfServerSettingsService,
          useValue: { canOpen$: of(canOpen) },
        },
        { provide: DfSnackbarService, useValue: { openSnackBar } },
      ],
    });
    TestBed.inject(DfKeyFilesService).save(4);
    return openSnackBar.mock.calls[0];
  };

  it.each([
    [true, true, '/system-settings/config/server-settings'],
    [true, false, undefined],
    [false, true, undefined],
  ])(
    'leads to the address only where it is missing and can be entered',
    (onlyHere, canOpen, path) => {
      expect(said(onlyHere, canOpen)[2]?.path).toBe(path);
    }
  );
});
