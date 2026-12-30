import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';
import { FormGroup } from '@angular/forms';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import {
  Observable,
  Subject,
  catchError,
  debounceTime,
  map,
  merge,
  of,
  startWith,
  switchMap,
  take,
} from 'rxjs';
import { DfRehearsalService } from 'src/app/shared/rehearsal/df-rehearsal.service';
import { Program, programsOf } from 'src/app/shared/rehearsal/rehearsal.logic';
import type {
  Rehearsal,
  RehearsalRequest,
} from 'src/app/shared/rehearsal/rehearsal.types';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import {
  Admins,
  Effect,
  Rights,
  effectOf,
  effectWords,
  letThrough,
  touches,
} from '../role-effect';
import {
  DfRoleEffectDialogComponent,
  RoleEffectData,
} from './df-role-effect-dialog.component';
import { DfRoleRehearsalDialogComponent } from './df-role-rehearsal-dialog.component';
import { DfRoleCallsService } from './df-role-calls.service';

/** What the change does, by the server or, where that cannot say, by the calls
 *  on record. */
type Found =
  | { answer: Rehearsal; change: RehearsalRequest; programs: Program[] }
  | { effect: Effect; saved: Rights; next: Rights; admins: Admins };

/** That an agent is recorded with its key says nothing about this change. */
const matters = ({ caller, state }: Program): boolean =>
  state === 'stops' ||
  state === 'other' ||
  (state === 'unknown' &&
    caller.notKnown.some(({ code }) => code !== 'not_told_apart'));

/**
 * One line while a role is being changed: how the program that is hit hardest
 * goes on. Nothing where no program is affected or none are recorded.
 */
@UntilDestroy()
@Component({
  selector: 'df-role-effect',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, MatDialogModule, TranslocoPipe],
  providers: [provideTranslocoScope('rehearsal')],
  template: `
    <div role="status">
      <button
        *ngIf="words() as parts"
        type="button"
        class="df-link"
        data-testid="role-effect"
        aria-haspopup="dialog"
        (click)="show()">
        <ng-container *ngFor="let part of parts"
          >{{ part.key | transloco: part.params }}
        </ng-container>
      </button>
    </div>
  `,
  styles: [
    `
      :host {
        flex: 1 0 100%;
        min-width: 0;
      }
      button {
        min-height: var(--df-control-word);
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfRoleEffectComponent implements OnInit, OnChanges {
  @Input({ required: true }) form!: FormGroup;
  @Input({ required: true }) saved!: Rights;
  /** Reads the form; it has more in it than its values say. */
  @Input({ required: true }) rights!: () => Rights;
  /** Its rows as the server takes them. */
  @Input({ required: true }) access!: () => unknown[];
  /** What the server said of the change as it is in the form now. */
  @Output() rehearsed = new EventEmitter<Rehearsal | null>();

  readonly words = signal<TranslatableText[] | null>(null);

  private calls = inject(DfRoleCallsService);
  private dialog = inject(MatDialog);
  private again = new Subject<void>();
  private rehearsal = inject(DfRehearsalService);
  private transloco = inject(TranslocoService);
  private found: Found | null = null;

  ngOnChanges(): void {
    this.again.next();
  }

  ngOnInit(): void {
    merge(
      this.again,
      this.form.valueChanges.pipe(debounceTime(250)),
      this.calls.load(this.form.getRawValue().id)
    )
      .pipe(
        switchMap(() => this.look()),
        untilDestroyed(this)
      )
      .subscribe(found => {
        this.found = found;
        this.rehearsed.emit(found && 'answer' in found ? found.answer : null);
        this.words.set(found && this.wordsOf(found));
      });
  }

  private wordsOf(found: Found): TranslatableText[] | null {
    if ('effect' in found) return effectWords(found.effect);
    const [first, ...more] = found.programs.filter(matters);
    if (!first) return null;
    const { name, verdict } = first;
    return [
      {
        key: `roles.effect.program${/notKnown$/.test(verdict.key) ? 'Unknown' : ''}`,
        params: {
          name,
          verdict: this.transloco.translate(
            `rehearsal.${verdict.key}`,
            verdict.params
          ),
        },
      },
      ...(more.length
        ? [
            {
              key: `roles.effect.programs${more.length === 1 ? 'One' : ''}`,
              params: { n: more.length },
            },
          ]
        : []),
    ];
  }

  private look(): Observable<Found | null> {
    const next = this.rights();
    const { id } = this.form.getRawValue();
    if (same(this.saved, next)) return of(null);
    // A role that is switched off lets nothing through.
    const change = { role: { id, access: next.active ? this.access() : [] } };
    return this.transloco.selectTranslate('same', {}, 'rehearsal').pipe(
      take(1),
      switchMap(() => this.rehearsal.rehearse(change)),
      catchError(() => of(null)),
      switchMap(
        (answer): Observable<Found | null> =>
          answer
            ? of({ answer, change, programs: programsOf(answer) })
            : this.lookBack(next)
      ),
      // What the last tick did says nothing about this one.
      startWith<Found | null>(null)
    );
  }

  /** Without a rehearsal: which calls on record it would have refused. */
  private lookBack(next: Rights): Observable<Found | null> {
    const { saved } = this;
    const touched = (this.calls.summary()?.rows ?? []).filter(
      used =>
        letThrough(used) > 0 && touches(saved, next, used.service, used.verb)
    );
    if (!touched.length) return of(null);
    return this.calls.callsBehind(touched).pipe(
      map(({ calls, partial, admins }) => {
        const effect = effectOf(calls, partial, saved, next, admins);
        return effect && { effect, saved, next, admins };
      })
    );
  }

  show(): void {
    const { found } = this;
    if (!found) return;
    if ('answer' in found) {
      this.dialog.open<DfRoleRehearsalDialogComponent, RehearsalRequest>(
        DfRoleRehearsalDialogComponent,
        { ...DF_DIALOG.middle, data: found.change }
      );
      return;
    }
    this.dialog.open<DfRoleEffectDialogComponent, RoleEffectData>(
      DfRoleEffectDialogComponent,
      {
        ...DF_DIALOG.large,
        data: { ...found, filter: this.calls.filter() },
      }
    );
  }
}

const same = (a: Rights, b: Rights): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
