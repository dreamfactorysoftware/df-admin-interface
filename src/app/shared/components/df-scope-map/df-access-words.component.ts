import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@ngneat/transloco';
import { Subject, catchError, map, of, switchMap } from 'rxjs';
import { DfPersonalDialog } from '../../access/df-personal-dialog';
import {
  DfPersonalColumnsService,
  PersonalMap,
  PersonalReach,
  givenIn,
  reachOf,
  comesAsStored,
} from '../../access/df-personal-columns.service';
import { Who, callerOf, maskedFor } from '../../access/real-values';
import { firstNames } from '../../access/sharing';
import { unseenText } from '../../access/access-words';
import { stateOf } from '../../access/values-state';
import { TranslatableText } from '../../utilities/access-usage';
import {
  ApiWords,
  DfRoleAccessService,
  RoleAccess,
} from './role-access.service';

export type { ApiWords, RoleAccess };

/** What a role can do, one line for each API: "Reads 4 of 8 tables". */
@Component({
  selector: 'df-access-words',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, TranslocoPipe],
  template: `
    <ul class="df-list" *ngIf="lines().length">
      <li *ngFor="let line of lines(); trackBy: trackByName">
        <span class="name df-name">{{
          line.name === null ? ('scopeMap.everyApi' | transloco) : line.label
        }}</span>
        <span>{{ line.words.key | transloco: line.words.params }}</span>
      </li>
    </ul>
    <p *ngIf="says() as line" class="masked" data-testid="masked">
      {{ line.key | transloco: line.params }}
      <ng-container *ngFor="let one of back()"
        >{{ one.key | transloco: one.params }}
      </ng-container>
      <button
        *ngIf="
          reach()?.tables?.length && (linked || !reach()?.values?.byColumn)
        "
        type="button"
        class="df-link"
        data-testid="masked-columns"
        (click)="showColumns()">
        {{ 'scopeMap.columns' | transloco }}
      </button>
    </p>
    <p *ngIf="unseen() as line" data-testid="unseen">
      {{ line.key | transloco: line.params }}
    </p>
    <p *ngIf="state() === 'empty'">{{ 'scopeMap.emptyTitle' | transloco }}</p>
    <p *ngIf="state() === 'failed'">{{ 'scopeMap.failed' | transloco }}</p>
  `,
  styles: [
    `
      @use '../../../../styles/screens' as *;

      :host {
        display: block;
      }
      li {
        display: flex;
        flex-wrap: wrap;
        gap: var(--df-gap-word) var(--df-gap-item);
        padding: var(--df-inset) 0;
      }
      .name {
        flex: 0 1 220px;
        overflow-wrap: anywhere;
      }
      @include phone {
        .name {
          flex-basis: 100%;
        }
      }
      li span:last-child,
      p {
        color: var(--df-text-2);
      }
      p {
        margin: 0;
      }
      .masked {
        padding: var(--df-inset) 0 0;
      }
    `,
  ],
})
export class DfAccessWordsComponent implements OnChanges {
  @Input({ required: true }) roleId!: number;
  /** Another number reads the role again. */
  @Input() version = 0;
  /** Who gets the values, for the list of columns; else the role. */
  @Input() name = '';
  /** With it the list asks as that key. */
  @Input() apiKey = '';
  /** The key whose access this is; else what anybody with the role gets. */
  @Input() keyId: number | null = null;
  /** Leads to the list of columns; off beside a switch that leads there too. */
  @Input() linked = true;
  /** Again once it is known what goes out masked. */
  @Output() loaded = new EventEmitter<RoleAccess>();
  /** What the role allows could not be read. */
  @Output() failed = new EventEmitter<void>();
  /** What goes out masked was changed on the server. */
  @Output() decided = new EventEmitter<void>();

  readonly lines = signal<ApiWords[]>([]);
  readonly state = signal<'loading' | 'ready' | 'empty' | 'failed'>('loading');

  /** The personal data it reads; null where nothing is known of it. */
  readonly reach = signal<PersonalReach | null>(null);
  private readonly personal = signal<PersonalMap | null>(null);
  private readonly access = signal<RoleAccess | null>(null);
  /** How many APIs of the role are not among the lines. */
  readonly unseen = computed(() => unseenText(this.access()?.rows ?? []));
  private roleName = '';

  readonly says = computed((): TranslatableText | null => {
    const reach = this.reach();
    if (!reach || !this.lines().length) return null;
    // The switch beside it says so already.
    if (!this.linked && reach.values?.present) return null;
    const { real, check: scanned } = comesAsStored(reach.tables);
    // The same columns as on the other pages, where they are known.
    const caller = callerOf(reach.values, this.who);
    const check = caller
      ? [...new Set(stateOf(caller).check.map(({ column }) => column))]
      : scanned;
    const n = caller ? stateOf(caller).check.length : check.length;
    if (real.length) {
      const columns = firstNames(real);
      return check.length
        ? {
            key: 'scopeMap.realCheck',
            params: { columns, n },
          }
        : { key: 'scopeMap.real', params: { columns } };
    }
    if (check.length) {
      return { key: 'scopeMap.check', params: { columns: firstNames(check) } };
    }
    // Also before a scan has found any.
    return reach.tables.length || maskedFor(reach.values, this.who)
      ? { key: 'scopeMap.masked' }
      : null;
  });

  /** What does not arrive at all, for everybody with the role. */
  readonly back = computed((): TranslatableText[] => {
    const [personal, access] = [this.personal(), this.access()];
    if (!personal || !access) return [];
    const { tables } = reachOf(personal, { role: this.roleId }, access.rows);
    return (['nothing', 'held'] as const).flatMap(key => {
      const names = [...new Set(tables.flatMap(one => one[key]))];
      return names.length
        ? [{ key: `scopeMap.${key}`, params: { columns: firstNames(names) } }]
        : [];
    });
  });

  private roles = inject(DfRoleAccessService);
  private masking = inject(DfPersonalColumnsService);
  private dialog = inject(DfPersonalDialog);
  private destroyRef = inject(DestroyRef);
  private asked = new Subject<number>();
  private asking = true;
  /** What goes out masked could not be read the last time. */
  private unread = false;

  trackByName = (_: number, line: ApiWords) => line.name;

  constructor() {
    this.asked
      .pipe(
        switchMap(id =>
          this.masking.known(this.unread).pipe(
            map(personal => (id === this.roleId ? personal : null)),
            catchError(() => of(undefined))
          )
        ),
        takeUntilDestroyed()
      )
      .subscribe(personal => {
        this.unread = personal === undefined;
        this.asking = false;
        this.personal.set(personal ?? null);
        this.tell();
      });
    this.asked
      .pipe(
        switchMap(id =>
          this.roles.read(id).pipe(
            map(({ name, access }) => {
              this.roleName = name;
              return access;
            }),
            catchError(() => of(null))
          )
        ),
        takeUntilDestroyed(inject(DestroyRef))
      )
      .subscribe(access => {
        this.lines.set(access?.apis ?? []);
        this.access.set(access);
        this.state.set(
          !access
            ? 'failed'
            : access.apis.length || this.unseen()
              ? 'ready'
              : 'empty'
        );
        if (!access) this.failed.emit();
        this.tell();
      });
  }

  /** Both come in their own time, and the words do not wait for the mask. */
  private tell(): void {
    const access = this.access();
    const personal = this.personal();
    if (!access) return;
    const reach = personal && reachOf(personal, this.who, access.rows);
    this.reach.set(reach);
    this.loaded.emit({
      ...access,
      ...(!this.asking && {
        given: this.unread
          ? null
          : personal
            ? givenIn(personal, this.who, access.rows)
            : new Map(),
      }),
    });
  }

  /** Reads all of it once more. */
  again(): void {
    this.asking = true;
    this.tell();
    this.asked.next(this.roleId);
  }

  private get who(): Who {
    return this.keyId ? { key: this.keyId } : { role: this.roleId };
  }

  showColumns(): void {
    this.dialog
      .open({
        who: this.who,
        name: this.name || this.roleName,
        rows: this.access()?.rows ?? [],
        apiKey: this.apiKey,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(changed => {
        if (!changed) return;
        this.asked.next(this.roleId);
        this.decided.emit();
      });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['roleId']) {
      this.lines.set([]);
      this.reach.set(null);
      this.personal.set(null);
      this.asking = true;
      this.access.set(null);
      this.state.set('loading');
    }
    if (changes['roleId'] || changes['version']) this.asked.next(this.roleId);
  }
}
