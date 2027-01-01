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
import { DfProductMarkComponent } from 'src/app/shared/components/df-product-mark/df-product-mark.component';
import { ServiceType } from 'src/app/shared/types/service';
import { ConnectionParts, readConnection } from './connection-string';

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

/** What else people call it, or who makes it, where the label does not say so. */
const ALSO: Record<string, string> = {
  alloydb: 'google cloud',
  aws_dynamodb: 'amazon',
  aws_redshift_db: 'amazon',
  azure_documentdb: 'microsoft cosmosdb',
  azure_table: 'microsoft',
  bigquery: 'google cloud',
  cassandra: 'apache',
  couchdb: 'apache',
  sqlanywhere: 'sybase',
  sqlsrv: 'microsoft mssql sqlserver azure',
};

interface TypeOption {
  type: ServiceType;
  text: string;
  locked: boolean;
  /** The server cannot connect to it yet. */
  noDriver: boolean;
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
    DfProductMarkComponent,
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
          (databases ? 'services.type.searchOrPaste' : 'search') | transloco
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
          <df-product-mark
            *ngIf="databases"
            [type]="option.type.name"></df-product-mark>
          <span class="df-name">{{ option.type.label }}</span>
          <small *ngIf="option.locked">{{
            'services.type.locked' | transloco
          }}</small>
          <small
            *ngIf="option.noDriver"
            [attr.data-testid]="'no-driver-' + option.type.name"
            >{{ 'services.type.noDriver' | transloco }}</small
          >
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
        gap: var(--df-gap-item);
      }
      mat-form-field {
        width: min(var(--df-field-l), 100%);
      }
      .types {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        column-gap: var(--df-gap-block);
        margin: 0;
        padding: 0;
        list-style: none;
        border-top: 1px solid var(--df-text);
      }
      .types:has(df-product-mark) {
        grid-template-columns: repeat(auto-fill, minmax(256px, 1fr));
      }
      li {
        border-bottom: 1px solid var(--df-border);
      }
      button {
        display: flex;
        align-items: center;
        gap: var(--df-gap-control);
        width: 100%;
        min-height: var(--df-row);
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      button > span {
        text-decoration: underline;
        text-decoration-color: var(--df-border-strong);
        text-decoration-thickness: 1px;
        text-underline-offset: 4px;
      }
      button:hover > span {
        text-decoration-color: currentColor;
      }
      button:focus-visible {
        outline-offset: -2px;
      }
      small {
        flex: none;
        margin-left: auto;
        color: var(--df-text-2);
        font: var(--df-type-note);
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
  /** Each has the mark of its maker, and a connection string pasted into the
   *  search picks its type. */
  @Input() databases = false;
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
    const found = (also: boolean) =>
      this.options.filter(({ type, text }) => {
        const all = also ? `${text} ${ALSO[type.name] ?? ''}` : text;
        return words.every(word => all.includes(word));
      });
    // What is called so comes before what is made by somebody called so.
    this.shown = [...new Set([...found(false), ...found(true)])];
  }

  onPaste(event: ClipboardEvent): void {
    if (!this.databases) return;
    const found = readConnection(event.clipboardData?.getData('text') ?? '');
    if (!found) return;
    // It holds a password, which must not end up in a search field.
    event.preventDefault();
    this.pasted.emit(found.parts);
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
      noDriver: !locked && type.driver?.loaded === false,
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
