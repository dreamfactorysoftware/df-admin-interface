import { NgIf, NgFor } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  FormGroupDirective,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';

/** The database functions of a field, in the form's `dbFunction` array. */
@Component({
  selector: 'df-function-use',
  templateUrl: './df-function-use.component.html',
  styleUrls: ['./df-function-use.component.scss'],
  standalone: true,
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    NgFor,
    NgIf,
    ReactiveFormsModule,
    TranslocoPipe,
  ],
})
export class DfFunctionUseComponent implements OnInit {
  keys: FormArray;

  readonly functionUsesDropdownOptions = [
    { name: 'SELECT (GET)', value: 'SELECT' },
    { name: 'FILTER (GET)', value: 'FILTER' },
    { name: 'INSERT (POST)', value: 'INSERT' },
    { name: 'UPDATE (PATCH)', value: 'UPDATE' },
  ];

  constructor(private rootFormGroup: FormGroupDirective) {}

  ngOnInit(): void {
    this.keys = this.rootFormGroup.control.get('dbFunction') as FormArray;
  }

  trackByControl = (_: number, control: AbstractControl) => control;

  add() {
    this.keys.push(
      new FormGroup({
        use: new FormControl([], Validators.required),
        function: new FormControl(''),
      })
    );
  }

  remove(index: number) {
    this.keys.removeAt(index);
  }
}
