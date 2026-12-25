import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { finalize, map, of, switchMap } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSystemService } from 'src/app/shared/services/df-system.service';

/** What a level lets a key do: GET 1, POST 2, PUT 4, PATCH 8, DELETE 16. */
const LEVELS = { read: 1, write: 15, full: 31 };
type Level = keyof typeof LEVELS;

interface AccessOption {
  key: 'all' | 'tables' | 'schema' | 'procedures' | 'functions';
  component: string;
  selected: boolean;
  level: Level;
}

/**
 * The last step of creating a database API: a role that reaches it and a key
 * that uses the role. Can be skipped; the API then waits for a role.
 */
@Component({
  selector: 'df-security-config',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-security-config.component.html',
  styleUrls: ['./df-security-config.component.scss'],
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatSelectModule,
    TranslocoPipe,
  ],
})
export class DfSecurityConfigComponent implements AfterViewInit {
  @Input({ required: true }) serviceName = '';
  @Input({ required: true }) serviceId: number | null = null;
  /** The new key, or null when the step was skipped. */
  @Output() done = new EventEmitter<string | null>();

  private systemService = inject(DfSystemService);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private cdr = inject(ChangeDetectorRef);

  readonly levels = Object.keys(LEVELS) as Level[];
  readonly options: AccessOption[] = [
    { key: 'tables', component: '_table/*', selected: true, level: 'read' },
    { key: 'schema', component: '_schema/*', selected: false, level: 'read' },
    { key: 'procedures', component: '_proc/*', selected: false, level: 'read' },
    { key: 'functions', component: '_func/*', selected: false, level: 'read' },
    { key: 'all', component: '*', selected: false, level: 'read' },
  ];
  saving = false;
  /** Submitted with nothing chosen. */
  missing = false;
  /** Set once the role exists, so a retry only adds the key. */
  private roleId: number | null = null;

  @ViewChild('title') private title?: ElementRef<HTMLElement>;
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The form this step replaces took the focus with it. */
  ngAfterViewInit(): void {
    setTimeout(() => this.title?.nativeElement.focus());
  }

  trackByKey = (_: number, option: AccessOption) => option.key;

  get valid(): boolean {
    return this.options.some(option => option.selected);
  }

  /** "Everything" covers the parts, so it stands alone. */
  select(option: AccessOption, selected: boolean): void {
    for (const other of this.options) {
      if (selected && (option.key === 'all' || other.key === 'all')) {
        other.selected = false;
      }
    }
    option.selected = selected;
  }

  save(): void {
    if (this.saving || !this.serviceId) return;
    this.missing = !this.valid;
    if (this.missing) {
      this.host.nativeElement
        .querySelector<HTMLElement>('input[type="checkbox"]')
        ?.focus();
      return;
    }
    this.saving = true;
    (this.roleId ? of(this.roleId) : this.createRole())
      .pipe(
        switchMap(roleId => {
          this.roleId = roleId;
          return this.createKey(roleId);
        }),
        finalize(() => {
          this.saving = false;
          this.cdr.markForCheck();
        })
      )
      // A failure is reported by the error interceptor; the step stays open.
      .subscribe({
        next: apiKey => this.finish(apiKey),
        error: () => undefined,
      });
  }

  skip(): void {
    if (!this.saving) this.done.emit(null);
  }

  private createRole() {
    const access = this.options
      .filter(option => option.selected)
      .map(option => ({
        service_id: this.serviceId,
        component: option.component,
        verb_mask: LEVELS[option.level],
        requestor_mask: 3,
        filters: [],
        filter_op: 'AND',
      }));
    return this.systemService
      .post('role', {
        resource: [
          {
            name: `${this.serviceName}_auto_role`,
            description: `Auto-generated role for service ${this.serviceName}`,
            is_active: true,
            role_service_access_by_role_id: access,
            user_to_app_to_role_by_role_id: [],
          },
        ],
      })
      .pipe(map((res: any): number => res.resource[0].id));
  }

  private createKey(roleId: number) {
    return this.systemService
      .post('app?fields=*&related=role_by_role_id', {
        resource: [
          {
            name: `${this.serviceName}_app`,
            description: `Auto-generated app for service ${this.serviceName}`,
            type: '0',
            role_id: roleId,
            is_active: true,
            url: null,
            storage_service_id: null,
            storage_container: null,
            path: null,
          },
        ],
      })
      .pipe(map((res: any): string => res.resource[0].apiKey));
  }

  private async finish(apiKey: string): Promise<void> {
    const copied = await (
      navigator.clipboard?.writeText(apiKey) ?? Promise.reject()
    ).then(
      () => true,
      () => false
    );
    this.snackbar.openSnackBar(
      this.transloco.translate(
        copied ? 'services.security.createdCopied' : 'services.security.created'
      ),
      'success'
    );
    this.done.emit(apiKey);
  }
}
