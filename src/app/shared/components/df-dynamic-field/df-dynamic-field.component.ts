import {
  Injector,
  Component,
  DoCheck,
  Input,
  OnInit,
  Optional,
  Self,
  ViewChild,
  AfterViewInit,
} from '@angular/core';
import {
  FormControl,
  NgControl,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ConfigSchema } from '../../types/service';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AsyncPipe, NgFor, NgIf } from '@angular/common';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfFieldInfoComponent } from '../df-field-info/df-field-info.component';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import {
  BehaviorSubject,
  Observable,
  combineLatest,
  map,
  startWith,
} from 'rxjs';
import { systemEvents } from 'src/app/adf-services/resolvers/system-events.resolver';
import { addGroupEntries } from '../../utilities/eventScripts';
import { DfPresentationService } from '../../services/df-presentation.service';
import { isSecretFieldName } from '../../utilities/mask';
import { insideSentence } from '../../utilities/sentence-case';
import {
  DfFileSelectorComponent,
  SelectedFile,
} from '../df-file-selector/df-file-selector.component';

@Component({
  selector: 'df-dynamic-field',
  templateUrl: './df-dynamic-field.component.html',
  styleUrls: ['./df-dynamic-field.component.scss'],
  standalone: true,
  imports: [
    MatFormFieldModule,
    MatInputModule,
    NgIf,
    MatSelectModule,
    MatCheckboxModule,
    ReactiveFormsModule,
    NgFor,
    MatButtonModule,
    TranslocoPipe,
    DfFieldInfoComponent,
    MatAutocompleteModule,
    AsyncPipe,
    DfFileSelectorComponent,
  ],
})
export class DfDynamicFieldComponent implements OnInit, DoCheck, AfterViewInit {
  @Input() schema: ConfigSchema;
  @Input() showLabel = true;
  @Input() hint?: string;
  @ViewChild('fileSelector') fileSelector: DfFileSelectorComponent;
  readonly certificateExtensions = ['.p8', '.pem', '.key'];
  control = new FormControl();
  /** Per-field override of the presentation-mode mask. */
  secretRevealed = false;
  private pendingFilePath: string | null = null;

  onChange: (value: any) => void;
  onTouched: () => void = () => undefined;

  constructor(
    @Optional() @Self() public controlDir: NgControl,
    private injector: Injector,
    public presentation: DfPresentationService
  ) {
    controlDir.valueAccessor = this;
  }

  get isInput(): boolean {
    return ['integer', 'string', 'password', 'text'].includes(this.schema.type);
  }

  get isSelect(): boolean {
    return ['picklist', 'multi_picklist'].includes(this.schema.type);
  }

  /** The label as it reads inside a sentence. */
  get fieldName(): string {
    return insideSentence(this.schema.label);
  }

  /** A password to be typed here, as opposed to a saved one, which arrives
   *  masked. */
  get typedPassword(): boolean {
    return (
      this.schema.type === 'password' &&
      (this.control.dirty || !this.control.value)
    );
  }

  get inputType(): string {
    if (this.schema.type === 'integer') return 'number';
    const hidden =
      this.schema.type === 'password' &&
      !(this.secretRevealed && this.typedPassword);
    return hidden || this.isMaskedSecret ? 'password' : 'text';
  }

  /** True when this config field holds a credential that presentation mode
   *  should cover. Service config schemas are inconsistent about marking
   *  secrets as `password` — oidc.client_secret ships as `text` and
   *  mcp.oauth_client_secret as `string` — so the field name decides. */
  get isMaskedSecret(): boolean {
    if (this.secretRevealed || !this.presentation.on) {
      return false;
    }
    return (
      ['string', 'text', 'password'].includes(this.schema?.type) &&
      isSecretFieldName(this.schema?.name)
    );
  }

  /** In presentation mode the eye only appears on a field that is covered right
   *  now, or that the user has since revealed. */
  get showSecretEye(): boolean {
    return (
      this.presentation.on &&
      ['string', 'text', 'password'].includes(this.schema?.type) &&
      isSecretFieldName(this.schema?.name)
    );
  }

  toggleSecretReveal(event?: Event): void {
    event?.stopPropagation();
    this.secretRevealed = !this.secretRevealed;
  }

  private events$ = new BehaviorSubject<string[]>([]);
  private eventsAsked = false;
  filteredEventList: Observable<string[]>;

  trackByOptionName(_index: number, option: { name: string }): string {
    return option.name;
  }

  trackByValue(_index: number, option: string): string {
    return option;
  }

  ngOnInit(): void {
    if (this.schema.type === 'event_picklist') {
      this.filteredEventList = combineLatest([
        this.control.valueChanges.pipe(startWith('')),
        this.events$,
      ]).pipe(
        map(([value, events]) =>
          value
            ? events.filter(event =>
                event.toLowerCase().includes(`${value}`.toLowerCase())
              )
            : []
        )
      );
    }
  }

  /** The server asks every database for it, so only typing here does. */
  readEvents(): void {
    if (this.eventsAsked) return;
    this.eventsAsked = true;
    systemEvents(this.injector).subscribe({
      next: ({ resource }) => this.events$.next(addGroupEntries(resource)),
      // An event can be typed as well.
      error: () => (this.eventsAsked = false),
    });
  }

  ngDoCheck(): void {
    if (
      this.controlDir.control instanceof FormControl &&
      this.controlDir.control.hasValidator(Validators.required) &&
      !this.control.hasValidator(Validators.required)
    ) {
      this.control.addValidators(Validators.required);
      // Before the template reads it, not when the input below is set up.
      this.control.updateValueAndValidity({ emitEvent: false });
    }
    // The form marks its own control; the visible one follows.
    if (this.controlDir.touched && !this.control.touched) {
      this.control.markAsTouched();
    }
  }

  ngAfterViewInit(): void {
    if (this.schema?.type === 'file_certificate_api' && this.fileSelector) {
      if (this.pendingFilePath) {
        this.fileSelector.setPath(this.pendingFilePath);
        this.pendingFilePath = null;
      } else if (this.control.value && typeof this.control.value === 'string') {
        this.fileSelector.setPath(this.control.value);
      }
    }
  }

  handleFileInput(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files) {
      this.control.setValue(input.files[0]);
    }
  }

  onFileSelected(file: SelectedFile | undefined) {
    this.control.setValue(file ? file.path : null);
  }

  writeValue(value: any): void {
    this.control.setValue(value, { emitEvent: false });
    if (
      this.schema?.type === 'file_certificate_api' &&
      typeof value === 'string' &&
      value
    ) {
      if (this.fileSelector) {
        this.fileSelector.setPath(value);
      } else {
        this.pendingFilePath = value;
      }
    }
  }

  registerOnChange(fn: any): void {
    this.onChange = fn;
    this.control.valueChanges.subscribe(value => this.onChange(value));
  }

  registerOnTouched(fn: any): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    isDisabled ? this.control.disable() : this.control.enable();
  }
}
