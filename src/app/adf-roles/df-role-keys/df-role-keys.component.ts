import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { ROUTES } from 'src/app/shared/types/routes';
import {
  TranslatableText,
  formatRelativeTime,
} from 'src/app/shared/utilities/access-usage';

interface KeyLine {
  id: number;
  name: string;
  active: boolean;
  usage: TranslatableText | null;
}

/** The keys that call with a role, and the way to make another. */
@Component({
  selector: 'df-role-keys',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, MatButtonModule, RouterLink, TranslocoPipe],
  template: `
    <ul class="df-list" *ngIf="keys()?.length" data-testid="role-keys">
      <li *ngFor="let key of keys(); trackBy: trackById">
        <span
          class="port"
          aria-hidden="true"
          [attr.data-st]="key.active ? 'ok' : 'idle'"
          ><i class="lk"></i><i class="ac"></i
        ></span>
        <a [routerLink]="[link, key.id]">{{ key.name }}</a>
        <span class="usage">
          <ng-container *ngIf="!key.active">{{
            'roles.keys.stopped' | transloco
          }}</ng-container>
          <ng-container *ngIf="key.active && key.usage as usage">{{
            usage.key | transloco: usage.params
          }}</ng-container>
        </span>
      </li>
    </ul>
    <p *ngIf="keys()?.length === 0">{{ 'roles.keys.none' | transloco }}</p>
    <p *ngIf="failed()">{{ 'roles.keys.failed' | transloco }}</p>
    <a
      *ngIf="offer"
      mat-stroked-button
      data-testid="role-give-key"
      [routerLink]="[link, 'create']"
      [queryParams]="{ role: roleId }"
      >{{ 'roles.keys.give' | transloco }}</a
    >
  `,
  styles: [
    `
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 12px;
        min-height: 44px;
        padding: 4px 16px;
        box-sizing: border-box;
      }
      a:not(.mat-mdc-button-base) {
        flex: 0 1 220px;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .usage,
      p {
        color: var(--df-text-2);
      }
      p {
        margin: 0;
      }
      .mat-mdc-button-base {
        margin-top: 16px;
      }
    `,
  ],
})
export class DfRoleKeysComponent implements OnInit {
  @Input({ required: true }) roleId!: number;
  /** Off where the page already asks for the first key. */
  @Input() offer = true;

  readonly link = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`;
  /** Null until they are read. */
  readonly keys = signal<KeyLine[] | null>(null);
  readonly failed = signal(false);

  private callers = inject(DfCallersService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);

  trackById = (_: number, key: KeyLine) => key.id;

  ngOnInit(): void {
    this.callers
      .all()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: callers =>
          this.keys.set(
            callers
              .filter(caller => caller.roleId === this.roleId)
              .map(caller => ({
                id: caller.keyId,
                name: caller.name,
                active: caller.active,
                usage: this.usageOf(caller),
              }))
          ),
        error: () => this.failed.set(true),
      });
  }

  private usageOf(caller: Caller): TranslatableText | null {
    if (!caller.usageKnown) return null;
    if (!caller.lastUsedAt) return { key: 'roles.keys.waiting' };
    const ago = formatRelativeTime(
      caller.lastUsedAt,
      Date.now(),
      this.transloco.getActiveLang() || 'en'
    );
    return caller.calls === null
      ? { key: 'roles.keys.used', params: { ago } }
      : { key: 'roles.keys.calls', params: { ago, count: caller.calls } };
  }
}
