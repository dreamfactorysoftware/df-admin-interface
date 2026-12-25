import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  inject,
} from '@angular/core';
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
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { noWhitespaceValidator } from 'src/app/shared/validators/no-whitespace.validator';
import { DfDisclosureComponent } from '../df-disclosure/df-disclosure.component';

@UntilDestroy()
@Component({
  selector: 'df-lookup-keys',
  templateUrl: './df-lookup-keys.component.html',
  styleUrls: ['./df-lookup-keys.component.scss'],
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSlideToggleModule,
    TranslocoPipe,
    DfDisclosureComponent,
  ],
})
export class DfLookupKeysComponent implements OnInit {
  rootForm: FormGroup;
  lookupKeys: FormArray;
  open = false;
  @Input() showAccordion = true;
  @Output() lookupDeleted = new EventEmitter<any>(); // Emit deleted lookup keys

  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor(private rootFormGroup: FormGroupDirective) {}

  ngOnInit() {
    this.rootForm = this.rootFormGroup.control;
    this.lookupKeys = this.rootForm.get('lookupKeys') as FormArray;
    this.rootFormGroup.ngSubmit.pipe(untilDestroyed(this)).subscribe(() => {
      this.lookupKeys.markAllAsTouched();
      if (this.lookupKeys.invalid) this.open = true;
    });
    this.updateDataSource();
  }

  /** The name of a saved key is fixed. */
  updateDataSource() {
    this.lookupKeys.controls.forEach(control => {
      if (control.get('id')?.value) {
        control.get('name')?.disable();
      }
    });
  }

  trackByControl = (_: number, control: AbstractControl) => control;

  nameError(key: AbstractControl): string {
    const name = key.get('name');
    if (name?.hasError('hasWhitespace')) return 'lookupKeys.noSpaces';
    if (name?.hasError('notUnique')) return 'lookupKeys.notUnique';
    return 'lookupKeys.nameRequired';
  }

  add() {
    this.lookupKeys.push(
      new FormGroup({
        name: new FormControl('', [Validators.required, noWhitespaceValidator]),
        value: new FormControl(''),
        private: new FormControl(false),
      })
    );
    this.rootForm.markAsDirty();
    this.focus('tbody tr:last-child input');
  }

  /** The row that was used is gone, or the one to use is not there yet. */
  private focus(selector: string): void {
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus()
    );
  }

  remove(index: number) {
    const deletedItem = this.lookupKeys.at(index).value;
    // Emit the deleted item if it has an id (existing record)
    if (deletedItem.id) {
      this.lookupDeleted.emit(deletedItem);
    }
    this.lookupKeys.removeAt(index);
    this.rootForm.markAsDirty();
    this.focus(index ? `tbody tr:nth-child(${index}) .remove-btn` : '.add');
  }
}
