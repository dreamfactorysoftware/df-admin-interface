import { DfSearchPipe } from 'src/app/shared/components/df-select-search/df-select-search.component';
import { Component, Input, OnInit } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  FormGroupDirective,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';

import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { AppType } from 'src/app/shared/types/apps';
import { RoleType } from '../../types/role';
import { DfDisclosureComponent } from '../df-disclosure/df-disclosure.component';
import { TranslocoPipe } from '@ngneat/transloco';
import { NgFor, NgIf } from '@angular/common';

@Component({
  selector: 'df-user-app-roles',
  templateUrl: './df-user-app-roles.component.html',
  styleUrls: ['./df-user-app-roles.component.scss'],
  standalone: true,
  imports: [
    DfSearchPipe,
    FormsModule,
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatIconModule,
    MatInputModule,
    DfDisclosureComponent,
    TranslocoPipe,
    NgIf,
    NgFor,
  ],
})
export class DfUserAppRolesComponent implements OnInit {
  @Input() apps: Array<AppType> = [];
  @Input() roles: Array<RoleType> = [];
  rootForm: FormGroup;
  appRoles: FormArray;
  open = false;

  constructor(private rootFormGroup: FormGroupDirective) {}

  ngOnInit() {
    this.rootForm = this.rootFormGroup.control;
    this.rootFormGroup.ngSubmit.subscribe(() => {
      this.rootForm.markAllAsTouched();
      if (this.appRoles.invalid) this.open = true;
    });
    this.appRoles = this.rootForm.get('appRoles') as FormArray;
    this.appRoles.valueChanges.subscribe(
      () => (this._availableAppsStale = true)
    );
  }

  // Recomputed only when the form value or apps input changes: this is bound
  // in every row's autocomplete, so the O(apps x roles) filter otherwise ran on
  // every CD cycle.
  private _availableApps: Array<AppType> = [];
  private _availableAppsStale = true;
  private _availableAppsSource?: Array<AppType>;
  get availableApps() {
    if (this._availableAppsStale || this._availableAppsSource !== this.apps) {
      this._availableAppsSource = this.apps;
      this._availableApps = this.apps.filter(
        app =>
          !this.appRoles.value.find((appRole: any) => appRole.app === app.name)
      );
      this._availableAppsStale = false;
    }
    return this._availableApps;
  }

  trackByControl = (_: number, control: AbstractControl) => control;

  trackByAppId(_index: number, app: AppType): number {
    return app.id;
  }

  trackByRoleName(_index: number, role: RoleType): string {
    return role.name;
  }

  get showAddButton() {
    return this.appRoles.length < this.apps.length;
  }

  add() {
    this.appRoles.push(
      new FormGroup({
        app: new FormControl('', Validators.required),
        role: new FormControl('', Validators.required),
      })
    );
    this.rootForm.markAsDirty();
  }

  remove(index: number) {
    this.appRoles.removeAt(index);
    this.rootForm.markAsDirty();
  }
}
