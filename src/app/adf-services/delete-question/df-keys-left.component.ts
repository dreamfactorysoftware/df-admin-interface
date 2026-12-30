import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Ending,
  KeyLeft,
  KeyRef,
  KeysLeftService,
  ServerLeft,
  canGo,
} from './keys-left.service';

const NAMED = 3;

/** Keys that open an API or MCP server, each with a box to stop it
 *  as well, or to delete it where it has nothing left to do. */
@Component({
  selector: 'df-keys-left',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, MatCheckboxModule, TranslocoPipe],
  template: `
    <ul
      *ngIf="servers().length || limits().length || pages().length"
      class="servers"
      data-testid="servers-left">
      <li *ngFor="let server of servers(); trackBy: trackServer">
        {{
          (server.empty ? 'keysLeft.serverEmpty' : 'keysLeft.server')
            | transloco: { name: server.label }
        }}
      </li>
      <li *ngIf="limits().length" data-testid="limits-left">
        {{
          (limits().length === 1 ? 'keysLeft.limit' : 'keysLeft.limits')
            | transloco: { names: limits().join(', ') }
        }}
      </li>
      <li *ngIf="pages().length" data-testid="pages-left">
        {{ 'keysLeft.pages' | transloco: { pages: pages().join(', ') } }}
      </li>
    </ul>
    <div role="status" data-testid="keys-left">
      <p *ngIf="keys() === undefined">{{ 'keysLeft.looking' | transloco }}</p>
      <p *ngIf="keys() === null">{{ 'keysLeft.unknown' | transloco }}</p>
      <p *ngIf="keys()?.length === 0">{{ 'keysLeft.none' | transloco }}</p>
      <p *ngIf="keys()?.length">
        {{
          (ending.gone ? 'keysLeft.titleGone' : 'keysLeft.title') | transloco
        }}
      </p>
    </div>
    <ul class="df-list" *ngIf="keys()?.length">
      <li *ngFor="let key of keys(); trackBy: trackKey">
        <span class="key">
          <span class="df-name">{{ key.name }}</span>
          <span class="opens"
            ><ng-container *ngIf="key.off as off">{{
              'keysLeft.off.' + off | transloco
            }}</ng-container>
            {{ opens(key) }}</span
          >
          <span
            *ngIf="goes(key) && key.role as role"
            class="opens"
            [attr.data-testid]="'keys-left-role-' + key.id"
            >{{
              roleText(key)
                | transloco: { role: role.name, limits: role.limits.join(', ') }
            }}</span
          >
        </span>
        <mat-checkbox
          *ngIf="goes(key) || key.off !== 'key'"
          [attr.data-testid]="'keys-left-' + key.id"
          [checked]="isTicked(key)"
          [aria-label]="
            (goes(key) ? 'keysLeft.deleteName' : 'keysLeft.stopName')
              | transloco: { name: key.name }
          "
          (change)="choose(key, $event.checked)"
          >{{
            (goes(key) ? 'keysLeft.delete' : 'keysLeft.stop') | transloco
          }}</mat-checkbox
        >
      </li>
    </ul>
  `,
  styles: [
    `
      :host {
        display: block;
        margin: var(--df-gap-item) 0 0;
      }
      p {
        margin: 0 0 var(--df-gap-control);
      }
      .servers {
        margin: 0 0 var(--df-gap-item);
        padding: 0;
        list-style: none;

        li {
          padding: 0;
          overflow-wrap: anywhere;
        }
      }
      ul {
        max-height: var(--df-scroll);
        overflow-y: auto;
      }
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--df-gap-item);
        min-height: var(--df-row);
        padding-block: var(--df-gap-word);
      }
      .key {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .opens {
        display: block;
        color: var(--df-text-2);
        font: var(--df-type-note);
      }
      mat-checkbox {
        flex: none;
      }
    `,
  ],
})
export class DfKeysLeftComponent implements OnInit {
  private service = inject(KeysLeftService);
  private transloco = inject(TranslocoService);

  @Input({ required: true }) ending!: Ending;

  /** undefined = being read, null = could not be read. */
  readonly keys = signal<KeyLeft[] | null | undefined>(undefined);
  private ticked = signal<number[]>([]);
  readonly chosen = computed<KeyRef[]>(() =>
    (this.keys() ?? []).flatMap((key): KeyRef[] => {
      const { id, name } = key;
      if (this.isTicked(key)) {
        // A key that stays keeps the role they share.
        const role = this.sharing(key).every(this.isTicked)
          ? key.role
          : undefined;
        return [{ id, name, ...(this.goes(key) && { gone: { role } }) }];
      }
      return [];
    })
  );

  /** MCP servers that lose the API. */
  readonly servers = signal<ServerLeft[]>([]);
  readonly limits = signal<string[]>([]);
  /** Addresses that stay allowed. */
  readonly pages = signal<string[]>([]);
  trackServer = (_: number, { name }: ServerLeft) => name;

  ngOnInit(): void {
    this.service
      .servers(this.ending)
      .subscribe(servers => this.servers.set(servers));
    this.service.limits(this.ending).subscribe(names => this.limits.set(names));
    this.service.pages(this.ending).subscribe(pages => this.pages.set(pages));
    this.service.of(this.ending).subscribe(keys => {
      this.keys.set(keys);
      this.ticked.set(
        (keys ?? [])
          // Only the key made for the server: it would go on without it.
          .filter(key => key.made)
          .map(({ id }) => id)
      );
    });
  }

  goes = (key: KeyLeft): boolean => canGo(key, this.ending);

  isTicked = ({ id }: KeyLeft): boolean => this.ticked().includes(id);

  /** The keys in this list with the same role, this one too. */
  private sharing = ({ role }: KeyLeft): KeyLeft[] =>
    role ? (this.keys() ?? []).filter(key => key.role?.id === role.id) : [];

  roleText(key: KeyLeft): string {
    const sharing = this.sharing(key);
    const text =
      sharing.length < 2
        ? 'role'
        : sharing.every(this.isTicked)
          ? 'roleGoes'
          : 'roleShared';
    return `keysLeft.${text}${key.role?.limits.length ? 'Limit' : ''}`;
  }

  choose(key: KeyLeft, on: boolean): void {
    this.ticked.update(ids => [
      ...ids.filter(id => id !== key.id),
      ...(on ? [key.id] : []),
    ]);
  }

  opens({ opens, all }: KeyLeft): string {
    if (all) return this.transloco.translate('keysLeft.opensAll');
    if (!opens.length) return this.transloco.translate('keysLeft.opensNothing');
    const rest = opens.length - NAMED;
    return this.transloco.translate(
      rest > 0 ? 'keysLeft.opensMore' : 'keysLeft.opens',
      { names: opens.slice(0, NAMED).join(', '), n: rest }
    );
  }

  trackKey = (_: number, key: KeyLeft) => key.id;
}
