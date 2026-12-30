import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { catchError, filter, map, of, switchMap } from 'rxjs';
import { headline } from 'src/app/adf-key-link/receiver';
import type { Caller } from '../access/access.types';
import { DfCallersService } from '../access/df-callers.service';
import { DfServerAddressService } from '../access/df-server-address.service';
import { BASE_URL } from '../constants/urls';
import { previewOf } from './link-preview';

/** What whoever opens a link sees, before there is one: the key itself is not
 *  in it, and no row is read for it. */
@Component({
  selector: 'df-link-preview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, TranslocoPipe],
  template: `
    <div data-testid="link-preview" *ngIf="caller() as c">
      <h4>{{ title() || c.name }}</h4>
      <dl>
        <dt>{{ 'keyLink.shows.key' | transloco }}</dt>
        <dd>{{ 'keyLink.shows.once' | transloco }}</dd>
        <dt>{{ 'keyPage.address' | transloco }}</dt>
        <dd>
          <code>{{ address() }}</code>
        </dd>
        <ng-container *ngIf="tables().length">
          <dt>{{ 'keyLink.shows.tables' | transloco }}</dt>
          <dd>
            <span *ngFor="let one of tables(); let last = last; trackBy: byName"
              ><span class="df-name">{{ one }}</span
              >{{ last ? '' : ', ' }}</span
            >{{
              (rows ? 'keyLink.shows.rows' : 'keyLink.shows.noRows') | transloco
            }}
          </dd>
        </ng-container>
        <dt>{{ 'keyPage.how' | transloco }}</dt>
        <dd>{{ 'keyLink.shows.how' | transloco }}</dd>
      </dl>
    </div>
  `,
  styles: [
    `
      div {
        display: grid;
        gap: var(--df-gap-item);
        padding-left: var(--df-inset);
        border-left: 1px solid var(--df-border);
      }
      h4,
      dl,
      dd {
        margin: 0;
      }
      h4 {
        font: var(--df-type-lead);
      }
      dl {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        gap: var(--df-gap-word) var(--df-gap-item);
      }
      dt {
        color: var(--df-text-2);
      }
      dd {
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfLinkPreviewComponent {
  private callers = inject(DfCallersService);
  private server = inject(DfServerAddressService);
  private transloco = inject(TranslocoService);

  @Input({ required: true }) set keyId(id: number) {
    this.id.set(id);
  }
  /** A few rows are shown as well. */
  @Input() rows = false;
  private id = signal(0);

  readonly caller = toSignal<Caller | null>(
    toObservable(this.id).pipe(
      filter(Boolean),
      switchMap(id =>
        this.callers.all().pipe(
          map(all => all.find(({ keyId }) => keyId === id) ?? null),
          catchError(() => of(null))
        )
      )
    )
  );
  private shown = computed(() => {
    const caller = this.caller();
    return caller ? previewOf(caller, this.server.forOthers()) : null;
  });
  readonly title = computed(() => {
    const shown = this.shown();
    const said = shown && headline(shown);
    return said
      ? this.transloco.translate(`keyPage.${said.key}`, said.params)
      : '';
  });
  readonly tables = computed(() =>
    (this.shown()?.tables ?? []).flatMap(({ table }) => (table ? [table] : []))
  );
  readonly address = computed(() => {
    const names = new Set(this.shown()?.can.map(({ service }) => service));
    const [only] = names;
    return `${this.server.forOthers()}${BASE_URL}${names.size === 1 && only ? `/${only}` : ''}`;
  });

  byName = (_: number, name: string): string => name;
}
