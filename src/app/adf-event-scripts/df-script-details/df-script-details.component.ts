import { NgFor, NgIf } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { finalize } from 'rxjs';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfScriptEditorComponent } from 'src/app/shared/components/df-script-editor/df-script-editor.component';
import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import { SCRIPT_TYPES } from 'src/app/shared/constants/scripts';
import {
  EVENTS_SERVICE_TOKEN,
  EVENT_SCRIPT_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfScriptEnginesService } from 'src/app/shared/services/df-script-engines.service';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import {
  ScriptEvent,
  ScriptEventResponse,
  ScriptObject,
} from 'src/app/shared/types/scripts';
import {
  ScriptTypeChoice,
  ScriptingOff,
  isEngineAvailable,
  scriptTypeChoices,
  scriptingOffError,
} from 'src/app/shared/utilities/script-engines';
import {
  ScriptParamKind,
  scriptEventParameter,
} from './script-event-parameter';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-script-details',
  templateUrl: './df-script-details.component.html',
  styles: [
    `
      code {
        overflow-wrap: anywhere;
        color: var(--df-text-2);
      }
    `,
  ],
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    FormsModule,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    MatSlideToggleModule,
    TranslocoPipe,
    DfAlertComponent,
    DfScriptEditorComponent,
    DfSearchPipe,
    DfSelectSearchComponent,
  ],
})
export class DfScriptDetailsComponent implements OnInit, HasUnsavedChanges {
  scriptDetails: ScriptObject;
  /** Script types offered in the type select, see loadEngines(). */
  types: ScriptTypeChoice[] = SCRIPT_TYPES;
  /** Engines available on this instance; null until read, or when the list
   *  cannot be read (every type is offered then). */
  availableEngines: string[] | null = null;
  /** Set when the server refused a save because an engine is turned off. */
  saveRefused: ScriptingOff | null = null;
  scriptForm: FormGroup;
  type: 'create' | 'edit' = 'create';
  saving = false;

  storeServiceArray: string[] = [];
  /** Endpoints of the service, each with the calls it raises. */
  ungroupedEventOptions: ScriptEvent;
  ungroupedEventItems: string[] = [];
  loadingEvents = false;
  /** The chosen service offers nothing to run a script on. */
  noEvents = false;
  ungroupedRouteOptions: string[] = [];
  /** Tables or procedures the endpoint can be narrowed to, if it can. */
  tableOptions: string[] | null = null;
  tableProcedureFlag: ScriptParamKind | '' = '';

  selectedServiceItem = '';
  selectedEventItem = '';
  selectedRouteItem = '';
  selectTable = '';
  completeScriptName = '';

  trackByValue = (_: number, item: string): string => item;

  constructor(
    private activatedRoute: ActivatedRoute,
    private fb: FormBuilder,
    private router: Router,
    @Inject(EVENT_SCRIPT_SERVICE_TOKEN)
    private eventScriptService: DfBaseCrudService,
    @Inject(EVENTS_SERVICE_TOKEN)
    private eventsService: DfBaseCrudService,
    private scriptEngines: DfScriptEnginesService
  ) {
    this.scriptForm = this.fb.group({
      name: [''],
      type: ['nodejs', [Validators.required]],
      content: [''],
      storageServiceId: [null],
      storagePath: [''],
      scmRepository: [''],
      scmReference: [''],
      isActive: [true],
      allowEventModification: [false],
    });
  }

  ngOnInit(): void {
    this.activatedRoute.data
      .pipe(untilDestroyed(this))
      .subscribe(({ data, type }) => {
        this.type = type;
        if (type === 'edit') {
          this.scriptDetails = data;
          this.scriptForm.patchValue(data);
          this.scriptForm.controls['name'].disable();
          this.completeScriptName = data.name;
        } else {
          this.storeServiceArray = (data?.resource ?? []) as string[];
        }
      });
    this.loadEngines();
  }

  /**
   * Offers the script types whose engine is available on this instance. An
   * existing script keeps its type in the list, marked as turned off, so it
   * can still be opened, switched off or deleted.
   */
  loadEngines(): void {
    this.scriptEngines.available().subscribe(available => {
      this.availableEngines = available;
      this.types = scriptTypeChoices(
        SCRIPT_TYPES,
        available,
        this.type === 'edit' ? this.scriptDetails?.type : null
      );
      const typeControl = this.scriptForm.controls['type'];
      if (
        this.type !== 'edit' &&
        !this.types.some(type => type.value === typeControl.value)
      ) {
        typeControl.setValue(this.types[0]?.value ?? '');
      }
    });
  }

  /** Every script engine is turned off on this instance. */
  get scriptingOff(): boolean {
    return !!this.availableEngines && this.availableEngines.length === 0;
  }

  /** The engine of the selected script type is turned off. */
  get engineOff(): boolean {
    const type = this.scriptForm.controls['type'].value;
    return !!type && !isEngineAvailable(this.availableEngines, type);
  }

  /** Display name of an engine, e.g. "Node.js" for nodejs. */
  engineLabel(engine: string | null | undefined): string {
    const value = engine ?? this.scriptForm.controls['type'].value;
    return SCRIPT_TYPES.find(type => type.value === value)?.label ?? value;
  }

  private onSaveError(error: unknown): void {
    this.saveRefused = scriptingOffError(error);
    if (this.saveRefused) {
      // The setting may have changed since the page opened.
      this.loadEngines();
    }
  }

  getControl(name: string) {
    return this.scriptForm.controls[name] as FormControl;
  }

  hasUnsavedChanges(): boolean {
    return this.scriptForm.dirty;
  }

  goBack(): void {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  submit(): void {
    if (this.saving) return;
    const script = this.scriptForm.getRawValue();
    // storageServiceId may be a raw id or a service object with {id, type}
    // from older saves; normalize to the id.
    const storageServiceId =
      script.storageServiceId && typeof script.storageServiceId === 'object'
        ? (script.storageServiceId.id ?? null)
        : (script.storageServiceId ?? null);
    const scriptItem = {
      ...script,
      storageServiceId,
      storagePath: script.storagePath || null,
      name: this.completeScriptName || this.selectedRouteItem,
    };
    if (!this.scriptForm.valid || !scriptItem.name) {
      this.scriptForm.markAllAsTouched();
      return;
    }

    this.saveRefused = null;
    this.saving = true;
    const saved$ =
      this.type === 'edit'
        ? this.eventScriptService.update(scriptItem.name, scriptItem, {
            snackbarSuccess: 'scripts.updateSuccessMsg',
          })
        : this.eventScriptService.create(
            scriptItem,
            { snackbarSuccess: 'scripts.createSuccessMsg' },
            scriptItem.name
          );
    saved$.pipe(finalize(() => (this.saving = false))).subscribe({
      next: () => {
        this.scriptForm.markAsPristine();
        if (this.type === 'edit') {
          this.scriptDetails = { ...this.scriptDetails, ...scriptItem };
        } else {
          this.router.navigate(['../', scriptItem.name], {
            relativeTo: this.activatedRoute,
          });
        }
      },
      error: error => this.onSaveError(error),
    });
  }

  selectedServiceItemEvent() {
    this.scriptForm.markAsDirty();
    this.ungroupedEventItems = [];
    this.noEvents = false;
    this.selectedEventItem = '';
    this.resetEvent();

    const serviceName = this.selectedServiceItem;
    if (!serviceName) return;

    this.loadingEvents = true;
    this.eventsService
      .getAll<ScriptEventResponse>({
        additionalParams: [
          { key: 'service', value: serviceName },
          { key: 'scriptable', value: true },
        ],
        limit: 0,
        includeCount: false,
      })
      .pipe(
        finalize(() => {
          if (serviceName === this.selectedServiceItem) {
            this.loadingEvents = false;
          }
        }),
        untilDestroyed(this)
      )
      .subscribe(response => {
        // A slower answer for the service chosen before.
        if (serviceName !== this.selectedServiceItem) return;
        // system/event keeps the server's keys (see case.interceptor.ts), so
        // they match the service name verbatim.
        this.ungroupedEventOptions = response[serviceName] as ScriptEvent;
        this.ungroupedEventItems = Object.keys(
          this.ungroupedEventOptions ?? {}
        );
        this.noEvents = !this.ungroupedEventItems.length;
      });
  }

  selectedEventItemEvent() {
    this.resetEvent();
    const event = this.ungroupedEventOptions[this.selectedEventItem];
    this.ungroupedRouteOptions = [...event.endpoints];
    const param = scriptEventParameter(event.parameter, this.selectedEventItem);
    this.tableProcedureFlag = param?.kind ?? '';
    this.tableOptions = param?.options ?? null;
  }

  /** `get.pre_process`: the endpoint in front of it is chosen above. */
  callName(event: string): string {
    const prefix = `${this.selectedEventItem}.`;
    return event.startsWith(prefix) ? event.slice(prefix.length) : event;
  }

  /** The script is named after its event: `db._table.orders.get.pre_process`,
   *  or with `{table_name}` left in for every table. */
  selectedRoute() {
    this.completeScriptName =
      this.selectTable && this.tableProcedureFlag
        ? this.selectedRouteItem.replace(
            `{${this.tableProcedureFlag}_name}`,
            this.selectTable
          )
        : this.selectedRouteItem;
  }

  /** An event belongs to the endpoint it was chosen for. */
  private resetEvent(): void {
    this.ungroupedRouteOptions = [];
    this.selectedRouteItem = '';
    this.tableOptions = null;
    this.tableProcedureFlag = '';
    this.selectTable = '';
    this.completeScriptName = '';
  }
}
