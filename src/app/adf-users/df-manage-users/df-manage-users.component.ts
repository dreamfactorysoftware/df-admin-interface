import { Component, ViewChild } from '@angular/core';
import { EXPORT_TYPES } from 'src/app/shared/constants/supported-extensions';
import { DfManageUsersTableComponent } from './df-manage-users-table.component';

import { NgFor, UpperCasePipe } from '@angular/common';
import { MatMenuModule } from '@angular/material/menu';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';

@Component({
  selector: 'df-manage-users',
  templateUrl: './df-manage-users.component.html',
  standalone: true,
  imports: [
    DfManageUsersTableComponent,
    MatButtonModule,
    MatMenuModule,
    NgFor,
    UpperCasePipe,
    TranslocoPipe,
  ],
})
export class DfManageUsersComponent {
  exportTypes = EXPORT_TYPES;
  @ViewChild(DfManageUsersTableComponent)
  manageUserTableComponent!: DfManageUsersTableComponent;

  uploadUserList(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files) {
      this.manageUserTableComponent.uploadUserList(input.files);
    }
    // The same file can be chosen again after a failed import.
    input.value = '';
  }

  downLoadUserList(type: string) {
    this.manageUserTableComponent.downloadUserList(type);
  }
}
