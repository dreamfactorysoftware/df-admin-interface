import { NgIf } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import {
  FormGroup,
  FormGroupDirective,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy } from '@ngneat/until-destroy';

/** Messages of the fields, by control; `name` is shown as the display name. */
const ERRORS: Record<string, string> = {
  required: 'required',
  email: 'invalid',
  minlength: 'minLength',
};

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-profile-details',
  templateUrl: './df-profile-details.component.html',
  standalone: true,
  imports: [
    MatFormFieldModule,
    MatInputModule,
    FormsModule,
    ReactiveFormsModule,
    TranslocoPipe,
    NgIf,
  ],
})
export class DfProfileDetailsComponent implements OnInit {
  rootForm: FormGroup;
  constructor(private rootFormGroup: FormGroupDirective) {}

  ngOnInit() {
    this.rootForm = this.rootFormGroup.control;
    this.rootFormGroup.ngSubmit.subscribe(() => {
      this.rootForm.markAllAsTouched();
    });
  }

  controlExists(control: string): boolean {
    return this.rootForm.get(control) !== null;
  }

  isRequired(control: string): boolean {
    return !!this.rootForm.get(control)?.hasValidator(Validators.required);
  }

  /** The message under a field; only read while the field is invalid. */
  errorOf(name: string): string {
    const errors = this.rootForm.get(['profileDetailsGroup', name])?.errors;
    if (!errors) return '';
    if (errors['server']) return errors['server'];
    const key = Object.keys(ERRORS).find(error => errors[error]);
    const field = name === 'name' ? 'displayName' : name;
    return key ? `userManagement.controls.${field}.errors.${ERRORS[key]}` : '';
  }
}
