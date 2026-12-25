import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { ServiceType } from 'src/app/shared/types/service';
import { ConnectionParts, parseConnection } from './connection-string';

/** What most people connect, first. The rest follows by name. */
const COMMON = [
  'mysql',
  'pgsql',
  'sqlsrv',
  'oracle',
  'mariadb',
  'mongodb',
  'snowflake',
  'sqlite',
  'local_file',
  'aws_s3',
  'azure_blob',
  'sftp_file',
  'smtp_email',
  'cache_redis',
  'adldap',
  'saml',
  'oidc',
  'oauth_azure_ad',
];

interface TypeOption {
  type: ServiceType;
  text: string;
  locked: boolean;
}

/** Choose what to connect to: type to narrow, Enter takes the first match. */
@Component({
  selector: 'df-service-type-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic">
      <mat-icon matPrefix svgIcon="search"></mat-icon>
      <input
        matInput
        type="search"
        autocomplete="off"
        #input
        data-testid="service-type-search"
        [value]="term"
        [placeholder]="
          (takesConnection ? 'services.type.searchOrPaste' : 'search')
            | transloco
        "
        [attr.aria-label]="'services.type.search' | transloco"
        (input)="search($any($event.target).value)"
        (paste)="onPaste($event)"
        (keydown.enter)="pickFirst($event)" />
    </mat-form-field>

    <ul class="types" *ngIf="shown.length; else none">
      <li *ngFor="let option of shown; trackBy: trackByName">
        <button
          type="button"
          [attr.data-testid]="'service-type-' + option.type.name"
          (click)="pick(option)">
          <span>{{ option.type.label }}</span>
          <mat-icon
            *ngIf="option.locked"
            svgIcon="lock"
            role="img"
            [attr.aria-label]="'services.type.locked' | transloco"></mat-icon>
        </button>
      </li>
    </ul>
    <ng-template #none>
      <p class="none" role="status">
        {{ 'services.type.none' | transloco: { term } }}
      </p>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: grid;
        gap: 16px;
      }
      mat-form-field {
        max-width: 480px;
      }
      mat-form-field .mat-icon {
        box-sizing: content-box;
        width: 16px;
        height: 16px;
        padding: 0 8px 0 12px;
        color: var(--df-text-2);
      }
      /* Hairlines drawn by each cell, clipped at the outer edge. */
      .types {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        margin: 0;
        padding: 0;
        overflow: hidden;
        list-style: none;
        border: 1px solid var(--df-border);
        border-radius: var(--df-radius);
        background: var(--df-surface);
      }
      li {
        margin: 0 -1px -1px 0;
        border: solid var(--df-border-2);
        border-width: 0 1px 1px 0;
      }
      button {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        width: 100%;
        min-height: 56px;
        padding: 0 20px;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-size: var(--df-font-size-md);
        text-align: left;
        cursor: pointer;
      }
      button:hover {
        background: var(--df-hover);
      }
      button:focus-visible {
        outline-offset: -2px;
      }
      button .mat-icon {
        flex: none;
        width: 14px;
        height: 14px;
        color: var(--df-text-2);
      }
      .none {
        margin: 0;
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfServiceTypePickerComponent implements AfterViewInit {
  @Input({ required: true }) set types(types: ServiceType[]) {
    this.offered = types;
    this.arrange();
  }
  /** Types this licence does not include. */
  @Input() set lockedTypes(types: ServiceType[]) {
    this.locked = types;
    this.arrange();
  }
  /** A connection string pasted into the search picks its type. */
  @Input() takesConnection = false;
  @Output() pasted = new EventEmitter<ConnectionParts>();
  @Output() picked = new EventEmitter<ServiceType>();
  @Output() lockedPicked = new EventEmitter<ServiceType>();

  @ViewChild('input') private input?: ElementRef<HTMLInputElement>;

  term = '';
  shown: TypeOption[] = [];
  private offered: ServiceType[] = [];
  private locked: ServiceType[] = [];
  private options: TypeOption[] = [];

  trackByName = (_: number, option: TypeOption) => option.type.name;

  /** Ready to type, except on touch, where it would open the keyboard. */
  ngAfterViewInit(): void {
    if (window.matchMedia?.('(hover: hover)').matches) {
      // After this check, which has already rendered the field unfocused.
      setTimeout(() =>
        this.input?.nativeElement.focus({ preventScroll: true })
      );
    }
  }

  search(term: string): void {
    this.term = term.trim();
    const words = this.term.toLowerCase().split(/\s+/);
    this.shown = this.options.filter(option =>
      words.every(word => option.text.includes(word))
    );
  }

  onPaste(event: ClipboardEvent): void {
    if (!this.takesConnection) return;
    const parts = parseConnection(event.clipboardData?.getData('text') ?? '');
    if (!parts) return;
    // It holds a password, which must not end up in a search field.
    event.preventDefault();
    this.pasted.emit(parts);
  }

  pickFirst(event: Event): void {
    // Enter must not submit the form around the picker.
    event.preventDefault();
    if (this.term && this.shown[0]) this.pick(this.shown[0]);
  }

  pick(option: TypeOption): void {
    (option.locked ? this.lockedPicked : this.picked).emit(option.type);
  }

  private arrange(): void {
    const names = new Set(this.offered.map(type => type.name));
    const option = (locked: boolean) => (type: ServiceType) => ({
      type,
      locked,
      text: `${type.label} ${type.name} ${type.group}`.toLowerCase(),
    });
    const rank = ({ type }: TypeOption) =>
      (COMMON.indexOf(type.name) + 1 || COMMON.length + 1) as number;
    this.options = [
      ...this.offered.map(option(false)),
      ...this.locked.filter(type => !names.has(type.name)).map(option(true)),
    ].sort(
      (a, b) => rank(a) - rank(b) || a.type.label.localeCompare(b.type.label)
    );
    this.search(this.term);
  }
}
