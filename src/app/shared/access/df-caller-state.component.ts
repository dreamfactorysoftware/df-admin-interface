import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfRealValuesService } from './df-real-values.service';
import { Who, callerOf } from './real-values';
import { stateLink, stateOf } from './values-state';

/** What one caller gets of personal data, in the words of every page. Leads to
 *  exactly the columns it speaks of. Says nothing where nothing is known. */
@Component({
  selector: 'df-caller-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink, TranslocoPipe],
  template: `
    <ng-container *ngIf="said() as said">
      <a
        *ngIf="said.link as link; else plain"
        data-testid="caller-state"
        [attr.data-state]="said.state"
        [routerLink]="link.path"
        [queryParams]="link.query"
        >{{ said.key | transloco: said }}</a
      >
      <ng-template #plain>
        <span data-testid="caller-state" [attr.data-state]="said.state">{{
          said.key | transloco
        }}</span>
      </ng-template>
    </ng-container>
  `,
})
export class DfCallerStateComponent {
  @Input({ required: true }) set who(who: Who) {
    this.asked.set(who);
  }
  /** Only of this API. */
  @Input() set service(service: string | undefined) {
    this.api.set(service);
  }

  private readonly asked = signal<Who | null>(null);
  private readonly api = signal<string | undefined>(undefined);
  private readonly values = toSignal(inject(DfRealValuesService).live$);

  readonly said = computed(() => {
    const values = this.values();
    const who = this.asked();
    const caller = values?.present && who ? callerOf(values, who) : null;
    if (!caller) return null;
    const { state, check, masked } = stateOf(caller, this.api());
    return {
      state,
      n: check.length,
      key: `valuesState.${state === 'check' && !masked.length ? 'onlyCheck' : state}`,
      link:
        state === 'real' || state === 'check'
          ? stateLink(state, this.api(), caller)
          : null,
    };
  });
}
