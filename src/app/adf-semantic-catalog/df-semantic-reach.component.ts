import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  inject,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subscription, switchMap } from 'rxjs';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { ReaderSources } from 'src/app/adf-data-explorer/table-readers';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { SemanticEntry, SemanticMcpServer } from './semantic-catalog';
import { CatalogReach, catalogReach } from './semantic-reach';

/** Names spelled out per line. */
const NAMES_SHOWN = 3;

interface ReachLine {
  st: 'ok' | 'warn' | 'open';
  text: string;
  /** Roles that miss the right to read what the catalog is sent with. */
  allow?: number[];
}

/** How much of the approved catalog each server sends, and to whom. */
@Component({
  selector: 'df-semantic-reach',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, TranslocoPipe],
  template: `
    <ul *ngIf="lines.length" data-testid="semantic-reach">
      <li *ngFor="let line of lines; trackBy: trackLine">
        {{ line.text
        }}<i
          *ngIf="line.st !== 'ok'"
          class="df-square"
          [attr.data-st]="line.st"
          aria-hidden="true"></i>
        <button
          *ngIf="line.allow as roles"
          type="button"
          class="act"
          [attr.aria-disabled]="allowing || null"
          [attr.aria-label]="
            'semanticCatalog.reach.' +
              (roles.length > 1 ? 'allowForAll' : 'allowFor') | transloco
          "
          data-testid="semantic-reach-allow"
          (click)="allow(roles)">
          {{ 'semanticCatalog.reach.allow' | transloco }}
        </button>
      </li>
    </ul>
  `,
  styles: [
    `
      ul {
        list-style: none;
        margin: 0 0 var(--df-gap-item);
        padding: 0;
      }

      li {
        color: var(--df-text-2);
        overflow-wrap: anywhere;
        padding: var(--df-gap-word) 0;
      }

      button {
        margin-left: var(--df-gap-control);
      }
    `,
  ],
})
export class DfSemanticReachComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) service = '';
  /** The running MCP servers that serve this database. */
  @Input() servers: SemanticMcpServer[] | null = null;
  /** The approved entries. */
  @Input({ required: true }) entries: SemanticEntry[] = [];

  /** A role was given the right to read them. */
  @Output() allowed = new EventEmitter<void>();

  lines: ReachLine[] = [];
  allowing = false;
  private readonly api = inject(SemanticCatalogApiService);
  private readonly snackbar = inject(DfSnackbarService);
  private sources: ReaderSources | null = null;
  private readonly readers = inject(TableReadersService);
  private readonly transloco = inject(TranslocoService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;

  ngOnChanges(): void {
    // Only asked for where something is sent.
    if (!this.sub && this.entries.length && this.sending.length) {
      this.sub = this.readers.sources().subscribe({
        next: sources => {
          this.sources = sources;
          this.build();
          this.cdr.markForCheck();
        },
        error: () => undefined,
      });
    }
    this.build();
  }

  /** The right is given here, and the lines say what came of it. */
  allow(roleIds: number[]): void {
    if (this.allowing) return;
    this.allowing = true;
    this.api
      .allowSpec(this.service, roleIds)
      .pipe(switchMap(() => this.readers.sources(true)))
      .subscribe({
        next: sources => {
          this.allowing = false;
          this.sources = sources;
          this.build();
          this.allowed.emit();
          this.cdr.markForCheck();
        },
        error: err => {
          this.allowing = false;
          this.snackbar.openSnackBar(normalizeError(err).message, 'error');
          this.cdr.markForCheck();
        },
      });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  trackLine = (_: number, line: ReachLine) => line.text;

  private get sending(): SemanticMcpServer[] {
    return (this.servers ?? []).filter(s => s.semanticCatalog);
  }

  private build(): void {
    const { sources } = this;
    const records = sources?.servers;
    this.lines =
      sources && records && this.entries.length
        ? this.sending.flatMap(({ id, label }) => {
            const record = records.find(r => r.id === id);
            if (!record) return [];
            const reach = catalogReach(
              sources,
              record,
              this.service,
              this.entries
            );
            if (!reach) return [];
            return reach.length
              ? reach.map(r => this.line(label, r))
              : [{ st: 'warn', text: this.t('adminsOnly', { server: label }) }];
          })
        : [];
  }

  private line(server: string, r: CatalogReach): ReachLine {
    const total = this.entries.length;
    const who = [
      ...(r.keys.length ? [this.named('key', r.keys)] : []),
      ...(r.people.length ? [this.named('person', r.people)] : []),
    ].join('; ');
    // The right to the description would open nothing for these.
    const opens = r.noSpec && !r.blind;
    const what = opens
      ? r.roleIds.length > 1
        ? 'noSpecs'
        : 'noSpec'
      : !r.count
        ? 'none'
        : r.unsure
          ? 'upTo'
          : r.count === total
            ? 'all'
            : 'some';
    return {
      st: r.count === total && !r.unsure ? 'ok' : r.count ? 'warn' : 'open',
      text: `${server}, ${who}: ${this.t(what, { count: r.count, total })}`,
      ...(opens ? { allow: r.roleIds } : {}),
    };
  }

  private named(kind: 'key' | 'person', names: string[]): string {
    const more = names.length - NAMES_SHOWN;
    const shown = names.slice(0, NAMES_SHOWN).join(', ');
    return this.t(kind, { names: more > 0 ? `${shown} +${more}` : shown });
  }

  private t(key: string, params: Record<string, unknown>): string {
    return this.transloco.translate(`semanticCatalog.reach.${key}`, params);
  }
}
