import { scriptEventParameter } from './script-event-parameter';
import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import { Component, Inject, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { UntilDestroy } from '@ngneat/until-destroy';
import { DfAceEditorComponent } from 'src/app/shared/components/df-ace-editor/df-ace-editor.component';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TranslocoPipe } from '@ngneat/transloco';
import { ScriptEvent, ScriptObject } from 'src/app/shared/types/scripts';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { AsyncPipe, NgFor } from '@angular/common';
import { SCRIPT_TYPES } from 'src/app/shared/constants/scripts';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { DfScriptEditorComponent } from 'src/app/shared/components/df-script-editor/df-script-editor.component';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatInputModule } from '@angular/material/input';
import { Observable, map, startWith } from 'rxjs';
import { groupEvents } from 'src/app/shared/utilities/eventScripts';
import {
  EVENTS_SERVICE_TOKEN,
  EVENT_SCRIPT_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { ScriptEventResponse } from 'src/app/shared/types/scripts';
import { CommonModule } from '@angular/common';
import { DfThemeService } from 'src/app/shared/services/df-theme.service';
import { DfLinkServiceComponent } from 'src/app/shared/components/df-link-service/df-link-service.component';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfScriptEnginesService } from 'src/app/shared/services/df-script-engines.service';
import {
  ScriptTypeChoice,
  ScriptingOff,
  isEngineAvailable,
  scriptTypeChoices,
  scriptingOffError,
} from 'src/app/shared/utilities/script-engines';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-script-details',
  templateUrl: './df-script-details.component.html',
  standalone: true,
  imports: [
    DfSelectSearchComponent,
    DfSearchPipe,
    DfAceEditorComponent,
    MatSlideToggleModule,
    TranslocoPipe,
    MatFormFieldModule,
    MatSelectModule,
    NgFor,
    FormsModule,
    ReactiveFormsModule,
    MatButtonModule,
    DfScriptEditorComponent,
    MatAutocompleteModule,
    MatInputModule,
    AsyncPipe,
    CommonModule,
    DfLinkServiceComponent,
    DfAlertComponent,
  ],
})
export class DfScriptDetailsComponent implements OnInit {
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
  scriptEvents: Array<ScriptEvent>;
  scriptEventsOptions: Observable<Array<ScriptEvent>>;
  unGroupedEvents: ScriptEventResponse;
  ungroupedEventItems: string[];
  ungroupedEventOptions: ScriptEvent;
  ungroupedRouteOptions: string[];
  tableOptions: string[];
  storeServiceArray: string[];

  trackByValue = (_: number, item: string): string => item;
  selectedStorageItem: string;
  selectedServiceItem: string;
  selectedEventItem: string;
  selectedRouteItem: string;
  tableProcedureFlag: string;
  selectTable: string;
  completeScriptName: string;
  loaded = false;
  constructor(
    private activatedRoute: ActivatedRoute,
    private fb: FormBuilder,
    private router: Router,
    @Inject(EVENT_SCRIPT_SERVICE_TOKEN)
    private eventScriptService: DfBaseCrudService,
    @Inject(EVENTS_SERVICE_TOKEN)
    private eventsService: DfBaseCrudService,
    private themeService: DfThemeService,
    private scriptEngines: DfScriptEnginesService
  ) {
    this.storeServiceArray = [];
    this.ungroupedEventItems = [];
    this.scriptForm = this.fb.group({
      name: [''],
      type: ['nodejs', [Validators.required]],
      content: [''],
      storageServiceId: [null],
      storagePath: [''],
      scmRepository: [''],
      scmReference: [''],
      isActive: [false],
      allowEventModification: [false],
    });
  }
  isDarkMode = this.themeService.darkMode$;

  ngOnInit(): void {
    this.activatedRoute.data.subscribe(({ data, type }) => {
      this.type = type;
      if (type === 'edit') {
        this.scriptDetails = data;
        this.scriptForm.patchValue(data);
        this.scriptForm.controls['name'].disable();
        this.completeScriptName = data.name;
      } else {
        this.scriptEvents = [];
        this.unGroupedEvents = {};
        this.storeServiceArray = (data?.resource ?? []) as string[];
      }
    });
    this.scriptEventsOptions = this.scriptForm.controls[
      'name'
    ].valueChanges.pipe(
      startWith(''),
      map(value => this.filterGroup(value))
    );
    this.loadEngines();
    this.loaded = true;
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

  goBack(): void {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  submit(): void {
    if (!this.scriptForm.valid) {
      return;
    }
    const script = this.scriptForm.getRawValue();
    // storageServiceId may be a raw id (explorer flow) or a service object
    // with {id, type} from the legacy dropdown flow — normalize to the id.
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

    this.saveRefused = null;
    if (this.type === 'edit') {
      this.eventScriptService.update(scriptItem.name, scriptItem).subscribe({
        next: () => {
          this.scriptDetails = { ...this.scriptDetails, ...scriptItem };
          this.goBack();
        },
        error: error => this.onSaveError(error),
      });
    } else {
      this.eventScriptService
        .create(scriptItem, undefined, scriptItem.name)
        .subscribe({
          next: () => {
            this.scriptDetails = scriptItem;
            this.goBack();
          },
          error: error => this.onSaveError(error),
        });
    }
  }

  private filterGroup(value: string): Array<ScriptEvent> {
    if (value) {
      return this.scriptEvents
        .map(group => ({
          name: group.name,
          endpoints: group.endpoints.filter(option =>
            option.toLowerCase().includes(value.toLowerCase())
          ),
        }))
        .filter(group => group.endpoints.length > 0);
    }
    return this.scriptEvents;
  }

  selectedServiceItemEvent() {
    this.ungroupedEventItems = [];
    this.ungroupedRouteOptions = [];
    this.selectedRouteItem = '';
    this.selectedEventItem = '';
    this.tableOptions = undefined as unknown as string[];
    this.completeScriptName = '';

    const serviceName = this.selectedServiceItem;
    if (!serviceName) return;

    this.eventsService
      .getAll<ScriptEventResponse>({
        additionalParams: [
          { key: 'service', value: serviceName },
          { key: 'scriptable', value: true },
        ],
        limit: 0,
        includeCount: false,
      })
      .subscribe(response => {
        this.unGroupedEvents = response;
        this.scriptEvents = groupEvents(response);
        // /system/event responses are now exempt from the case interceptor
        // (see case.interceptor.ts) so keys match the service name verbatim.
        this.ungroupedEventOptions = response[serviceName] as ScriptEvent;
        if (this.ungroupedEventOptions) {
          Object.keys(this.ungroupedEventOptions).forEach(key => {
            this.ungroupedEventItems.push(key);
          });
        }
      });
  }

  selectedEventItemEvent() {
    this.ungroupedRouteOptions = [
      ...this.ungroupedEventOptions[this.selectedEventItem].endpoints,
    ];
    const param = scriptEventParameter(
      this.ungroupedEventOptions[this.selectedEventItem].parameter,
      this.selectedEventItem
    );
    this.tableProcedureFlag = param?.kind ?? '';
    this.tableOptions = param?.options as string[];
  }

  selectedTable() {
    if (this.tableProcedureFlag === 'table') {
      this.completeScriptName = this.selectedRouteItem.replace(
        '{table_name}',
        this.selectTable
      );
    } else if (this.tableProcedureFlag === 'procedure') {
      this.completeScriptName = this.selectedRouteItem.replace(
        '{procedure_name}',
        this.selectTable
      );
    } else if (this.tableProcedureFlag === 'function') {
      this.completeScriptName = this.selectedRouteItem.replace(
        '{function_name}',
        this.selectTable
      );
    }
  }

  selectedRoute() {
    this.completeScriptName = this.selectedRouteItem;
    if (this.selectTable) {
      if (this.tableProcedureFlag === 'table') {
        this.completeScriptName = this.completeScriptName.replace(
          '{table_name}',
          this.selectTable
        );
      } else if (this.tableProcedureFlag === 'procedure') {
        this.completeScriptName = this.completeScriptName.replace(
          '{procedure_name}',
          this.selectTable
        );
      } else if (this.tableProcedureFlag === 'function') {
        this.completeScriptName = this.completeScriptName.replace(
          '{function_name}',
          this.selectTable
        );
      }
    }
  }
}
