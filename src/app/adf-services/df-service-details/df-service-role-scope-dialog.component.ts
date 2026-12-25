import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import { DfRoleScopeComponent } from 'src/app/shared/components/df-role-scope/df-role-scope.component';
import { ScopeVerb } from 'src/app/shared/services/df-scope.service';

export interface ServiceRoleScopeDialogData {
  roleId: number;
  /** Opened from one cell of an API's scope matrix. */
  verb?: ScopeVerb;
  serviceLabel?: string;
  /** Opened for the role as a whole. */
  roleName?: string;
}

/** What a role reaches. */
@Component({
  selector: 'df-service-role-scope-dialog',
  standalone: true,
  imports: [
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfRoleScopeComponent,
  ],
  // The routes of an API do not load the texts of the role view.
  providers: [provideTranslocoScope('roles')],
  template: `
    <h2 mat-dialog-title>
      <span
        [textContent]="
          data.roleName
            ? ('roles.roleScope.heading' | transloco: { name: data.roleName })
            : ('services.access.dialog.title'
              | transloco: { verb: data.verb, service: data.serviceLabel })
        "></span>
    </h2>
    <mat-dialog-content>
      <df-role-scope
        [roleId]="data.roleId"
        [heading]="!data.roleName"></df-role-scope>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-stroked-button mat-dialog-close type="button">
        {{ 'services.access.dialog.close' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
})
export class DfServiceRoleScopeDialogComponent {
  readonly data = inject<ServiceRoleScopeDialogData>(MAT_DIALOG_DATA);
}
