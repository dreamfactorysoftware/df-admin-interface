import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { DfPortComponent } from 'src/app/shared/setup/df-port.component';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { DfSetupTextService } from 'src/app/shared/setup/setup-text.service';
import { API_PORTS, ApiPort } from 'src/app/shared/setup/setup.types';

/**
 * What an API is, at the top of its page: the address to call, the way to its
 * docs and data (projected), what protects it, and the next open step.
 */
@Component({
  selector: 'df-api-summary',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    DfPortComponent,
  ],
  template: `
    <div class="address">
      <span class="type" *ngIf="typeLabel">{{ typeLabel }}</span>
      <code data-testid="api-base-url">{{ baseUrl() }}</code>
      <button
        mat-icon-button
        type="button"
        data-testid="api-base-url-copy"
        [attr.aria-label]="
          (copied() ? 'errors.copied' : 'services.summary.copyUrl') | transloco
        "
        (click)="copy()">
        <mat-icon [svgIcon]="copied() ? 'check' : 'content_copy'"></mat-icon>
      </button>
      <nav [attr.aria-label]="'services.summary.links' | transloco">
        <ng-content></ng-content>
      </nav>
    </div>

    <ul class="ports" *ngIf="ports().length" data-testid="api-ports">
      <li *ngFor="let port of ports(); trackBy: trackPort">
        <a
          [routerLink]="port.link.path"
          [queryParams]="port.link.query"
          [attr.data-testid]="'api-port-' + port.id">
          <df-port [state]="port.state" [warn]="port.warn"></df-port>
          <span class="name">{{ port.name }}</span>
          <span class="state">{{ port.status }}</span>
        </a>
      </li>
    </ul>

    <div class="next" *ngIf="next() as step" data-testid="api-next-step">
      <span>{{ step.headline }}</span>
      <a
        mat-flat-button
        color="primary"
        [routerLink]="step.link.path"
        [queryParams]="step.link.query"
        >{{ step.action }}</a
      >
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        border: 1px solid var(--df-border);
        border-radius: var(--df-radius);
        background: var(--df-surface);
      }
      .address {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        min-height: 64px;
        padding: 8px 12px 8px 24px;
      }
      .type {
        margin-right: 16px;
        color: var(--df-text-2);
      }
      code {
        min-width: 0;
        font-size: var(--df-font-size-md);
        overflow-wrap: anywhere;
      }
      nav {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-left: auto;
      }
      .ports {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        margin: 0;
        padding: 0;
        overflow: hidden;
        list-style: none;
        border-top: 1px solid var(--df-border-2);
      }
      li {
        display: grid;
        margin: 0 -1px -1px 0;
        border: solid var(--df-border-2);
        border-width: 0 1px 1px 0;
      }
      .ports a {
        display: grid;
        grid-template-columns: auto 1fr;
        align-content: center;
        align-items: center;
        gap: 0 12px;
        padding: 16px 12px 16px 24px;
        text-decoration: none;
      }
      .ports a:hover {
        background: var(--df-hover);
      }
      .ports a:focus-visible {
        outline-offset: -2px;
      }
      df-port {
        grid-row: span 2;
      }
      .state {
        color: var(--df-text-2);
        font-size: var(--df-font-size-xs);
      }
      .next {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px 24px;
        padding: 12px 12px 12px 24px;
        border-top: 1px solid var(--df-border-2);
        font-size: var(--df-font-size-md);
      }
      @media (max-width: 720px) {
        .address {
          padding: 12px 16px;
        }
        .type {
          width: 100%;
        }
        nav {
          width: 100%;
          margin-left: -12px;
        }
        .ports {
          grid-template-columns: 1fr 1fr;
        }
        .ports a,
        .next {
          padding-left: 16px;
        }
      }
    `,
  ],
})
export class DfApiSummaryComponent {
  private setup = inject(DfSetupService);
  private text = inject(DfSetupTextService);
  private clipboard = inject(Clipboard);
  private api = signal<{ id: number; name: string } | null>(null);

  @Input({ required: true }) set service(value: { id: number; name: string }) {
    this.api.set(value);
  }
  @Input() typeLabel?: string;

  readonly copied = signal(false);
  readonly baseUrl = computed(
    () => `${window.location.origin}${BASE_URL}/${this.api()?.name ?? ''}`
  );

  private row = computed(() =>
    this.setup.state()?.rows.find(row => row.id === this.api()?.id)
  );
  readonly ports = computed(() => {
    const row = this.row();
    const items = this.setup.state()?.items ?? [];
    return API_PORTS.flatMap(id => {
      const item = items.find(i => i.id === id);
      const cell = row?.ports[id];
      if (!cell || !item || item.locked) return [];
      const name = this.text.name(id);
      return [{ ...cell, id, name, status: this.text.status(id, cell) }];
    });
  });
  readonly next = computed(() => {
    const port = this.ports().find(p => p.state === 'open');
    const row = this.row();
    if (!port || !row || this.setup.hidden()) return null;
    const item = { id: port.id, count: port.count, link: port.link };
    return {
      link: port.link,
      action: this.text.action(item),
      headline: this.text.headline({
        ...item,
        state: 'open',
        api: row.label || row.name,
        locked: false,
        dismissed: false,
      }),
    };
  });

  trackPort = (_: number, port: { id: ApiPort }) => port.id;

  copy(): void {
    this.clipboard.copy(this.baseUrl());
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }
}
