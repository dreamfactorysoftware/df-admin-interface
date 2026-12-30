import { Component, Inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  FormControl,
  FormsModule,
  ReactiveFormsModule,
  Validators,
  AbstractControl,
  ValidationErrors,
} from '@angular/forms';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { NgIf } from '@angular/common';

export interface DuplicateDialogData {
  /** No longer shown; the name of the original is the title. */
  title: string;
  /** No longer shown. */
  message?: string;
  label: string;
  /** What the copy keeps, in the reader's language. */
  note?: string;
  originalName: string;
  existingNames?: string[];
}

import { DF_DIALOG } from '../../constants/dialog';

@Component({
  selector: 'df-duplicate-dialog',
  templateUrl: './df-duplicate-dialog.component.html',
  styleUrls: ['./df-duplicate-dialog.component.scss'],
  standalone: true,
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    FormsModule,
    ReactiveFormsModule,
    TranslocoPipe,
    NgIf,
  ],
})
export class DfDuplicateDialogComponent {
  nameControl: FormControl;

  constructor(
    public dialogRef: MatDialogRef<DfDuplicateDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: DuplicateDialogData
  ) {
    dialogRef.updateSize?.(DF_DIALOG.small.width);
    this.nameControl = new FormControl('', [
      Validators.required,
      this.uniqueNameValidator.bind(this),
    ]);
  }

  uniqueNameValidator(control: AbstractControl): ValidationErrors | null {
    if (
      this.data.existingNames &&
      this.data.existingNames.includes(control.value)
    ) {
      return { nameExists: true };
    }
    if (control.value === this.data.originalName) {
      return { sameName: true };
    }
    return null;
  }

  onDuplicate(): void {
    this.nameControl.markAsTouched();
    if (this.nameControl.valid) {
      this.dialogRef.close(this.nameControl.value);
    }
  }

  onCancel(): void {
    this.dialogRef.close(null);
  }
}
