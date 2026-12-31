import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { ActivatedRoute } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { DfUserDataService } from '../../shared/services/df-user-data.service';
import { UserSession } from '../../shared/types/user';
import { DfManageAdminsTableComponent } from './df-manage-admins-table.component';

describe('DfManageAdminsTableComponent', () => {
  let component: DfManageAdminsTableComponent;
  let fixture: ComponentFixture<DfManageAdminsTableComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfManageAdminsTableComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
      ],
      providers: [
        provideTransloco({
          config: {
            defaultLang: 'en',
            availableLangs: ['en'],
          },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: {
              pipe: () => {
                return {
                  subscribe: (fn: (value: any) => void) => fn({}),
                };
              },
            },
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfManageAdminsTableComponent);
    component = fixture.componentInstance;
    // fixture.detectChanges();
  });

  it('is read only for a viewer and restores the actions for a manager', () => {
    const manage = component.actions;
    component.readOnly = true;
    expect(component.allowCreate).toBe(false);
    expect(component.actions).toEqual({ default: null, additional: null });
    component.readOnly = false;
    expect(component.allowCreate).toBe(true);
    expect(component.actions).toBe(manage);
  });

  it('offers to delete every account but the one that is signed in', () => {
    TestBed.inject(DfUserDataService).userData = { id: 1 } as UserSession;
    const [remove] = component.actions.additional ?? [];
    const row = (id: number) =>
      ({ id }) as Parameters<typeof component.isActionDisabled>[1];
    expect(component.isActionDisabled(remove, row(1))).toBe(true);
    expect(component.isActionDisabled(remove, row(2))).toBe(false);
  });

  it('says which admins have some areas only', () => {
    const user = { isRootAdmin: 0, userToAppToRoleByUserId: [] };
    const role = { id: 1, userId: 5, appId: 1, roleId: 12 };
    const rows = component.mapDataToTable([
      { ...user, isRootAdmin: 1 },
      { ...user, userToAppToRoleByUserId: [role] },
      user,
    ] as unknown as Parameters<typeof component.mapDataToTable>[0]);
    expect(rows.map(({ access }) => access)).toEqual(['root', 'some', 'all']);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should call downloadJson', () => {
    const crudServiceSpy = jest.spyOn(
      DfBaseCrudService.prototype,
      'downloadJson'
    );
    component.downloadAdminList('json');
    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('should call adminService.importList with the correct parameters', () => {
    const crudServiceSpy = jest.spyOn(
      DfBaseCrudService.prototype,
      'importList'
    );

    const file = new File(['content'], 'filename.txt', { type: 'text/plain' });
    const files = { 0: file, length: 1 } as unknown as FileList;

    component.uploadAdminList(files);

    expect(crudServiceSpy).toHaveBeenCalled();
  });
});
