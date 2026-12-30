import { HttpClient } from '@angular/common/http';
import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfCallerValuesComponent } from 'src/app/shared/access/df-caller-values.component';
import { Who } from 'src/app/shared/access/real-values';
import { ROUTES } from 'src/app/shared/types/routes';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { PersonReach, ReachLine, reachLines } from './person-reach';

/** What a person can read and with which key. Absent where the server does not
 *  say. */
@Component({
  selector: 'df-person-reach',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, RouterLink, TranslocoPipe, DfCallerValuesComponent],
  template: `
    <section *ngIf="reach() as person" data-testid="person-reach">
      <p data-testid="person-signed-in">
        <ng-container *ngIf="!person.isActive">{{
          'userManagement.reach.inactive' | transloco
        }}</ng-container
        >&ngsp;<ng-container *ngIf="person.fullAccess">{{
          'userManagement.reach.admin' | transloco
        }}</ng-container>
        <ng-container *ngIf="!person.fullAccess && !lines().length">{{
          'userManagement.reach.none' | transloco
        }}</ng-container>
        {{
          (signedIn()
            ? 'userManagement.reach.signedIn'
            : 'userManagement.reach.never'
          ) | transloco: { when: signedIn() }
        }}
      </p>
      <ul *ngIf="lines().length" class="df-list">
        <li *ngFor="let line of lines(); trackBy: trackById">
          <a class="df-link" [routerLink]="[keysRoute, line.id]"
            ><ng-container *ngFor="let text of line.says"
              >{{ 'userManagement.' + text.key | transloco: text.params }}
            </ng-container></a
          >
          <df-caller-values
            *ngIf="line.works && who(person, line) as who"
            [who]="who"></df-caller-values>
        </li>
      </ul>
    </section>
  `,
  styles: [
    `
      section {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-inset);
        max-width: var(--df-measure);
        margin-bottom: var(--df-gap-block);
      }
      p {
        margin: 0;
      }
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control) var(--df-inset);
        padding: var(--df-inset) 0;
      }
      a {
        flex: 1 1 240px;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfPersonReachComponent {
  private http = inject(HttpClient);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);

  readonly keysRoute = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`;
  readonly reach = signal<PersonReach | null>(null);
  readonly lines = computed(() => {
    const reach = this.reach();
    return reach && !reach.fullAccess ? reachLines(reach) : [];
  });
  readonly signedIn = computed(
    () =>
      parseDfDate(this.reach()?.lastSignIn)?.toLocaleString(
        this.transloco.getActiveLang() || 'en',
        { dateStyle: 'medium', timeStyle: 'short' }
      ) ?? ''
  );

  /** The record of the person: system/user/4 or system/admin/1. */
  @Input({ required: true }) set of(url: string) {
    this.http
      .get<PersonReach>(`${url}/reach`, { context: silent() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: reach => this.reach.set(reach?.keys ? reach : null),
        // An older server has no answer; then the page is as it was.
        error: () => undefined,
      });
  }

  private asked = new Map<string, Who>();
  /** One object for each, so that nothing is read again. */
  who({ id }: PersonReach, { roleId }: ReachLine): Who | null {
    if (roleId === null) return null;
    const key = `${id}:${roleId}`;
    const who = this.asked.get(key) ?? { person: id, role: roleId };
    this.asked.set(key, who);
    return who;
  }

  trackById = (_: number, { id }: ReachLine) => id;
}
