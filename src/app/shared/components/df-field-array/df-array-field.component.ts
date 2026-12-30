import { NgFor, NgIf } from '@angular/common';
import {
  Component,
  ElementRef,
  Input,
  OnInit,
  forwardRef,
  inject,
} from '@angular/core';
import {
  ControlValueAccessor,
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
} from '@angular/forms';
import { ConfigSchema } from '../../types/service';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { DfDynamicFieldComponent } from '../df-dynamic-field/df-dynamic-field.component';
import { map } from 'rxjs';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfVerbPickerComponent } from '../df-verb-picker/df-verb-picker.component';
import { DfFieldInfoComponent } from '../df-field-info/df-field-info.component';

/** Any number of values, or of rows of values, in one config field. */
@Component({
  selector: 'df-array-field',
  templateUrl: './df-array-field.component.html',
  styleUrls: ['./df-array-field.component.scss'],
  standalone: true,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DfArrayFieldComponent),
      multi: true,
    },
  ],
  imports: [
    ReactiveFormsModule,
    NgFor,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    DfDynamicFieldComponent,
    DfFieldInfoComponent,
    NgIf,
    TranslocoPipe,
    DfVerbPickerComponent,
  ],
})
export class DfArrayFieldComponent implements OnInit, ControlValueAccessor {
  @Input() schema: ConfigSchema;
  fieldArray: FormArray;

  onChange: (value: any) => void;
  onTouched: () => void;

  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor(private fb: FormBuilder) {}

  /** Plain values, one per row, instead of rows with columns. */
  get isList(): boolean {
    return this.schema.items === 'string';
  }

  get controls() {
    return this.fieldArray.controls as FormControl[];
  }

  ngOnInit(): void {
    if (!this.fieldArray) {
      this.initialize();
    }
  }

  // One array per schema: a new one on every check would rebuild the cells.
  private columns: ConfigSchema[] = [];
  private columnsOf?: ConfigSchema;
  get schemas(): ConfigSchema[] {
    if (this.columnsOf !== this.schema) {
      this.columnsOf = this.schema;
      this.columns =
        this.schema.type === 'array'
          ? (this.schema.items as ConfigSchema[])
          : ([
              { name: 'key', ...this.schema.object?.key },
              { name: 'value', ...this.schema.object?.value },
            ] as ConfigSchema[]);
    }
    return this.columns;
  }

  trackByName(_: number, column: ConfigSchema): string {
    return column.name;
  }

  getFormGroup(index: number) {
    return this.fieldArray.at(index) as FormGroup;
  }

  createGroup(value?: any) {
    const group = this.fb.group({});
    this.schemas.forEach(schema => {
      group.addControl(
        schema.name,
        new FormControl(value ? value[schema.name] : schema.default)
      );
    });
    if (value) {
      group.patchValue(value);
    }
    return group;
  }

  initialize() {
    this.fieldArray = this.fb.array([]);
  }

  // Rebuilds the rows in place. Replacing `fieldArray` here would orphan the
  // valueChanges subscription registered by registerOnChange, so any writeValue
  // after the initial binding (e.g. a setValue from cURL import) would leave
  // later user edits unable to propagate back to the parent form.
  writeValue(value?: Array<any> | { [key: string]: any }): void {
    if (!this.fieldArray) {
      this.initialize();
    }
    this.fieldArray.clear({ emitEvent: false });

    if (value && Array.isArray(value) && this.schema.type === 'array') {
      value.forEach(v =>
        this.fieldArray.push(
          this.isList ? new FormControl(v) : this.createGroup(v),
          { emitEvent: false }
        )
      );
    } else if (value && this.schema.type === 'object') {
      Object.keys(value).forEach(key =>
        this.fieldArray.push(
          this.createGroup({
            key,
            value: (value as { [key: string]: any })[key],
          }),
          { emitEvent: false }
        )
      );
    }
  }

  registerOnChange(fn: any): void {
    this.onChange = fn;
    this.fieldArray.valueChanges
      .pipe(
        map(value => {
          if (this.schema.type === 'object') {
            return value.reduce((acc: any, curr: any) => {
              acc[curr.key] = curr.value;
              return acc;
            }, {});
          }
          return value;
        })
      )
      .subscribe(value => this.onChange(value));
  }

  registerOnTouched(fn: any): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    isDisabled ? this.fieldArray.disable() : this.fieldArray.enable();
  }

  add() {
    if (this.isList) {
      this.fieldArray.push(new FormControl(''));
    } else {
      this.fieldArray.push(this.createGroup());
    }
    // Type into the new row straight away.
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('tbody tr:last-child input')
        ?.focus()
    );
  }

  remove(index: number) {
    this.fieldArray.removeAt(index);
  }
}
