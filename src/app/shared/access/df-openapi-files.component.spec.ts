import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import {
  DfOpenApiFileService,
  NO_COLUMNS,
} from 'src/app/adf-api-docs/df-api-docs/df-openapi-file.service';
import { DfOpenApiFilesComponent } from './df-openapi-files.component';

it('leaves out the columns only when somebody says so', () => {
  const save = jest
    .fn()
    .mockReturnValueOnce(throwError(() => new Error(NO_COLUMNS)))
    .mockReturnValue(of('claims.json'));
  TestBed.configureTestingModule({
    imports: [
      DfOpenApiFilesComponent,
      TranslocoTestingModule.forRoot({ langs: { en: {} } }),
    ],
    providers: [
      {
        provide: DfOpenApiFileService,
        useValue: { save, onlyHere: () => true },
      },
    ],
  });
  const fixture = TestBed.createComponent(DfOpenApiFilesComponent);
  const file = { service: 'claims', label: 'Claims', withTables: true };
  fixture.componentRef.setInput('files', [file]);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const press = (id: string) => {
    el.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.click();
    fixture.detectChanges();
  };
  press('openapi-file');
  expect(save).toHaveBeenLastCalledWith(file, undefined, false);
  expect(el.textContent).toContain('fileColumns');
  press('openapi-without-columns');
  expect(save).toHaveBeenLastCalledWith(file, undefined, true);
  // Whoever gets it cannot open an address of this computer.
  expect(el.textContent).toContain('fileLocal');
  expect(el.querySelector('[role="alert"]')).toBeNull();
});
