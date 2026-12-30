import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { NO_HISTORY } from 'src/app/shared/calls/calls-testing';
import { DfUndoToastService } from 'src/app/shared/components/df-undo-toast/df-undo-toast.component';
import { DfRoleUndoService, RoleSaved } from './df-role-undo.service';
import { SavedRights } from './role-undo';

const role = (...masks: number[]): SavedRights => ({
  isActive: true,
  roleServiceAccessByRoleId: masks.map((verbMask, i) => ({
    id: i + 1,
    serviceId: 10,
    component: '_table/a/*',
    verbMask,
    requestorMask: 1,
    filters: [],
    filterOp: 'AND',
  })),
});

describe('DfRoleUndoService', () => {
  const toast = { open: jest.fn() };
  const snackbar = { openSnackBar: jest.fn() };
  const dialog = { open: jest.fn() };
  const roles = { get: jest.fn(), patch: jest.fn() };
  const restored = jest.fn();

  const save = (before: SavedRights, after: SavedRights, now = after) => {
    roles.get.mockReturnValue(of(now));
    roles.patch.mockReturnValue(of({}));
    TestBed.inject(DfRoleUndoService).saved({
      id: 7,
      before,
      after,
      roles: roles as unknown as RoleSaved['roles'],
      nameOf: () => 'claims',
      edited: () => false,
      restored,
    });
    return () => toast.open.mock.calls[0][2]();
  };
  const answer = (yes?: boolean) =>
    dialog.open.mockReturnValue({ afterClosed: () => of(yes) });

  beforeEach(() => {
    jest.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en: {} } })],
      providers: [
        { provide: DfUndoToastService, useValue: toast },
        { provide: DfSnackbarService, useValue: snackbar },
        { provide: MatDialog, useValue: dialog },
        NO_HISTORY,
      ],
    });
  });

  it('offers no undo when the rights are the same', () => {
    save(role(1), role(1));
    expect(toast.open).not.toHaveBeenCalled();
    expect(snackbar.openSnackBar).toHaveBeenCalledTimes(1);
  });

  it('takes a wider right back without a question', () => {
    save(role(1), role(3))();
    expect(dialog.open).not.toHaveBeenCalled();
    expect(roles.patch.mock.calls[0][1].roleServiceAccessByRoleId).toEqual([
      expect.objectContaining({ id: 1, verbMask: 1 }),
    ]);
    expect(restored).toHaveBeenCalled();
  });

  it('asks before it opens something again', () => {
    const undo = save(role(3), role(1));
    answer();
    undo();
    expect(roles.patch).not.toHaveBeenCalled();
    answer(true);
    undo();
    expect(roles.patch).toHaveBeenCalledTimes(1);
  });

  it('leaves a role alone that somebody changed since', () => {
    save(role(1), role(3), role(7))();
    expect(roles.patch).not.toHaveBeenCalled();
    expect(restored).not.toHaveBeenCalled();
    expect(snackbar.openSnackBar).toHaveBeenCalledWith(
      'roles.undo.outdated',
      'error'
    );
  });
});
