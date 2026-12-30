import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfRoleCopyService } from 'src/app/adf-apps/key-control/df-role-copy.service';
import { DfManageRolesTableComponent } from './df-manage-roles-table.component';

const ROW = { id: 3, name: 'reader', description: '', active: true };
const source = {
  role: { name: 'reader', description: null, isActive: true },
  names: ['reader'],
  limits: [{}],
  masked: true,
  realValues: false,
  privateLookups: ['token'],
};

describe('DfManageRolesTableComponent', () => {
  const read = jest.fn();
  const create = jest.fn();
  const setUp = (answer?: string) => {
    read.mockReset().mockReturnValue(of(source));
    create.mockReset().mockReturnValue(of(9));
    TestBed.configureTestingModule({
      imports: [
        DfManageRolesTableComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: ActivatedRoute, useValue: { data: of({}) } },
        { provide: DfRoleCopyService, useValue: { read, create } },
      ],
    });
    const table = TestBed.createComponent(
      DfManageRolesTableComponent
    ).componentInstance;
    const open = jest
      .spyOn(MatDialog.prototype, 'open')
      .mockReset()
      .mockReturnValue({ afterClosed: () => of(answer) } as never);
    return { table, open, http: TestBed.inject(HttpTestingController) };
  };

  it('copies a role with its rate limit and masking, and says so', () => {
    const { table, open } = setUp('writer');
    table.duplicateRole(ROW);
    const note = (open.mock.calls[0][1]?.data as { note: string }).note;
    expect(note).toContain('withLimit');
    expect(note).toContain('lookups');
    expect(create).toHaveBeenCalledWith(source, 'writer');
  });

  it('copies nothing that it could not read', () => {
    const { table, open } = setUp('writer');
    read.mockReturnValue(of(null));
    table.duplicateRole(ROW);
    expect(open).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('names the keys that lose access with a role', () => {
    const { table, open, http } = setUp();
    table.confirmDelete(ROW);
    http
      .expectOne(({ params }) => params.get('filter') === 'role_id=3')
      .flush({ resource: [{ name: 'Portal' }, { name: 'Batch' }] });
    expect(open.mock.calls[0][1]?.data).toMatchObject({
      item: 'reader',
      message: 'deleteNote.roleKeys',
      params: { names: 'Portal, Batch' },
    });
  });
});
