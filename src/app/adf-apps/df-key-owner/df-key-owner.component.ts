import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Input,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, finalize, of, switchMap } from 'rxjs';
import { Contact, DfPeopleService } from 'src/app/shared/rules/people.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';

/** Somebody who is not in the list yet. */
const NEW = -1;

/**
 * Who runs a key, and who stands in: the one that is asked, told, and sent the
 * new key. Nothing here on a server that keeps no such people.
 */
@Component({
  selector: 'df-key-owner',
  standalone: true,
  imports: [
    FormsModule,
    NgFor,
    NgIf,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *ngIf="people.available() && known()">
      <p *ngIf="!editing()" data-testid="key-owner">
        <span role="status">{{
          (owner()
            ? owner()?.deputy
              ? 'stop.owner.both'
              : 'stop.owner.one'
            : 'stop.owner.none'
          ) | transloco: { name: owner()?.name, deputy: owner()?.deputy?.name }
        }}</span>
        <button
          mat-button
          type="button"
          data-testid="key-owner-edit"
          (click)="edit()">
          {{ (owner() ? 'stop.owner.change' : 'stop.owner.enter') | transloco }}
        </button>
      </p>
      <form
        *ngIf="editing()"
        class="df-form"
        data-testid="key-owner-form"
        (ngSubmit)="save()">
        <div class="df-form-row">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>{{ 'stop.owner.who' | transloco }}</mat-label>
            <mat-select
              name="who"
              data-testid="key-owner-who"
              [(ngModel)]="who"
              (ngModelChange)="chosen()">
              <mat-option [value]="0">{{
                'stop.owner.nobody' | transloco
              }}</mat-option>
              <mat-option
                *ngFor="let one of all(); trackBy: byId"
                [value]="one.id"
                >{{ one.name }}</mat-option
              >
              <mat-option [value]="new">{{
                'stop.owner.new' | transloco
              }}</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field
            *ngIf="who"
            appearance="outline"
            subscriptSizing="dynamic">
            <mat-label>{{ 'stop.owner.deputy' | transloco }}</mat-label>
            <mat-select
              name="deputy"
              data-testid="key-owner-deputy"
              [(ngModel)]="deputy">
              <mat-option [value]="0">{{
                'stop.owner.nobody' | transloco
              }}</mat-option>
              <mat-option
                *ngFor="let one of others(); trackBy: byId"
                [value]="one.id"
                >{{ one.name }}</mat-option
              >
            </mat-select>
          </mat-form-field>
        </div>
        <div *ngIf="who === new" class="df-form-row">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>{{ 'name' | transloco }}</mat-label>
            <input
              matInput
              name="name"
              autocomplete="off"
              data-testid="key-owner-name"
              required
              [(ngModel)]="name" />
          </mat-form-field>
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>{{ 'stop.owner.mail' | transloco }}</mat-label>
            <input
              matInput
              type="email"
              name="email"
              autocomplete="off"
              data-testid="key-owner-mail"
              [(ngModel)]="email" />
            <mat-hint>{{ 'stop.owner.mailHint' | transloco }}</mat-hint>
          </mat-form-field>
        </div>
        <p *ngIf="wrong()" class="wrong" role="alert">
          {{ wrong() | transloco }}
        </p>
        <div class="acts">
          <!-- The next press of the page is another one. -->
          <button
            mat-stroked-button
            type="submit"
            data-testid="key-owner-save"
            [attr.aria-disabled]="
              saving() || (who === new && !name.trim()) || null
            ">
            {{ 'save' | transloco }}
          </button>
          <button mat-button type="button" (click)="editing.set(false)">
            {{ 'cancel' | transloco }}
          </button>
        </div>
      </form>
    </ng-container>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      p {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 var(--df-gap-item);
        margin: 0;
      }
      form {
        margin: var(--df-gap-item) 0 0;
      }
      .wrong {
        color: var(--df-danger);
      }
      .acts {
        display: flex;
        flex-wrap: wrap;
        gap: var(--df-gap-control) var(--df-gap-item);
      }
    `,
  ],
})
export class DfKeyOwnerComponent implements OnInit {
  /** Number of the key. */
  @Input({ required: true }) keyId!: number;

  readonly people = inject(DfPeopleService);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly new = NEW;
  readonly known = signal(false);
  readonly all = signal<Contact[]>([]);
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly wrong = signal('');
  private chosenId = signal(0);
  readonly owner = computed(
    () => this.all().find(({ apps }) => apps.includes(this.keyId)) ?? null
  );
  readonly others = computed(() =>
    this.all().filter(({ id }) => id !== this.chosenId())
  );
  who = 0;
  deputy = 0;
  name = '';
  email = '';

  ngOnInit(): void {
    if (!this.people.available()) return;
    this.people.live$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(all => {
        if (!all) return;
        this.all.set(all);
        this.known.set(true);
      });
  }

  edit(): void {
    this.who = this.owner()?.id ?? 0;
    this.name = '';
    this.email = '';
    this.wrong.set('');
    this.chosen();
    this.editing.set(true);
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('[data-testid="key-owner-who"]')
        ?.focus()
    );
  }

  /** The deputy belongs to the person, whatever the key. */
  chosen(): void {
    this.chosenId.set(this.who);
    this.deputy = this.all().find(({ id }) => id === this.who)?.deputy?.id ?? 0;
  }

  save(): void {
    if (this.saving() || (this.who === NEW && !this.name.trim())) return;
    this.saving.set(true);
    this.wrong.set('');
    this.person()
      .pipe(
        switchMap(id =>
          id === (this.owner()?.id ?? null)
            ? of(null)
            : this.people.own(this.keyId, id)
        ),
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () => {
          this.editing.set(false);
          setTimeout(() =>
            this.host.nativeElement.querySelector('button')?.focus()
          );
        },
        error: error => this.wrong.set(normalizeError(error).message),
      });
  }

  /** The number of the person, who is made or changed first where needed. */
  private person(): Observable<number | null> {
    const deputyId = this.deputy || null;
    if (!this.who) return of(null);
    if (this.who === NEW) {
      return this.people
        .add({
          name: this.name.trim(),
          email: this.email.trim() || null,
          deputyId,
        })
        .pipe(
          switchMap(({ id }) => {
            // A second try after an error does not make a second person.
            this.who = id;
            return of(id);
          })
        );
    }
    const now = this.all().find(({ id }) => id === this.who);
    return (now?.deputy?.id ?? null) === deputyId
      ? of(this.who)
      : this.people
          .change(this.who, { deputyId })
          .pipe(switchMap(() => of(this.who)));
  }

  byId = (_: number, { id }: Contact) => id;
}
