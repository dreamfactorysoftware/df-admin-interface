import { Clipboard } from '@angular/cdk/clipboard';
import { NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfServerAddressService, originIn } from './df-server-address.service';

/**
 * Asks for the address other computers use, before a text is copied that has
 * one that only works here. Once it is saved, the settings page is where it is.
 */
@Component({
  selector: 'df-server-address',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <div *ngIf="proposes()" class="known" data-testid="server-address-proposal">
      <span
        [attr.role]="state() ? 'status' : null"
        [class.bad]="state() === 'failed'"
        >{{
          (state() === 'failed'
            ? 'serverAddress.failed'
            : 'serverAddress.proposal'
          ) | transloco: { page }
        }}</span
      >
      <button
        mat-stroked-button
        type="button"
        data-testid="server-address-confirm"
        [attr.aria-disabled]="state() === 'saving' || null"
        (click)="save(page)">
        {{ 'serverAddress.confirm' | transloco }}
      </button>
      <button
        mat-button
        type="button"
        data-testid="server-address-other"
        (click)="other.set(true)">
        {{ 'serverAddress.other' | transloco }}
      </button>
      <ng-container [ngTemplateOutlet]="leave"></ng-container>
    </div>
    <p *ngIf="line(); else field" class="known" data-testid="server-address">
      {{ 'serverAddress.here' | transloco: { page } }}
      <button
        *ngIf="canLeave"
        mat-button
        type="button"
        data-testid="server-address-enter"
        (click)="service.left.set(false)">
        {{ 'serverAddress.enter' | transloco }}
      </button>
    </p>
    <p
      *ngIf="!settings && state() === 'saved'"
      class="known"
      role="status"
      data-testid="server-address-saved">
      {{ 'serverAddress.saved' | transloco }}
    </p>
    <ng-template #field>
      <div *ngIf="asks()" class="df-field-row">
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>{{ 'serverAddress.label' | transloco }}</mat-label>
          <input
            #typed
            matInput
            type="url"
            autocomplete="off"
            placeholder="https://api.example.com"
            data-testid="server-address-input"
            [value]="service.address() ?? service.proposal() ?? ''"
            [attr.aria-invalid]="state() === 'wrong' || null"
            (input)="state.set(null)"
            (keydown.enter)="$event.preventDefault(); save(typed.value)" />
          <mat-hint
            [attr.role]="state() ? 'status' : null"
            [class.bad]="state() === 'wrong' || state() === 'failed'"
            >{{ 'serverAddress.' + hint() | transloco: { page } }}</mat-hint
          >
        </mat-form-field>
        <button
          mat-stroked-button
          type="button"
          data-testid="server-address-save"
          [attr.aria-disabled]="state() === 'saving' || null"
          (click)="save(typed.value)">
          {{ 'save' | transloco }}
        </button>
        <button
          *ngIf="!service.address() && !service.proposal()"
          mat-button
          type="button"
          data-testid="server-address-ask"
          [attr.aria-expanded]="asking()"
          (click)="asking.set(!asking())">
          {{ 'serverAddress.askOther' | transloco }}
        </button>
        <ng-container [ngTemplateOutlet]="leave"></ng-container>
      </div>
      <div *ngIf="asks() && asking()" class="question">
        <blockquote data-testid="server-address-question">
          {{ question() }}
        </blockquote>
        <button mat-stroked-button type="button" (click)="copyQuestion()">
          {{
            (copied() === 'yes'
              ? 'giveAccess.copied'
              : 'serverAddress.copyQuestion'
            ) | transloco
          }}
        </button>
        <span *ngIf="copied() === 'failed'" role="alert">{{
          'giveAccess.texts.failed' | transloco
        }}</span>
      </div>
    </ng-template>
    <ng-template #leave>
      <button
        *ngIf="canLeave"
        mat-button
        type="button"
        data-testid="server-address-leave"
        (click)="service.left.set(true)">
        {{ 'serverAddress.leave' | transloco }}
      </button>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      :host:empty {
        display: none;
      }
      .known {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control) var(--df-gap-item);
        margin: 0;
        color: var(--df-text-2);
      }
      .bad {
        color: var(--df-danger);
      }
      .question {
        display: grid;
        justify-items: start;
        gap: var(--df-gap-control);
        margin-top: var(--df-gap-item);
      }
      blockquote {
        margin: 0;
        padding-left: var(--df-inset);
        border-left: 1px solid var(--df-border);
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfServerAddressComponent implements OnInit {
  /** The text goes to somebody else, who cannot open an address that only works
   *  here. Whoever uses it on this computer has nothing to do. */
  @Input() forOthers = false;
  /** What has to answer there for a program on the internet: "/mcp/claims". */
  @Input() endpoint = '';
  /** On the settings page the field always shows. */
  @Input() settings = false;
  /** What it is asked for can go on without: one press puts the question off
   *  on every page, and it leaves a line that brings it back. */
  @Input() canLeave = false;
  /** Opens with the question for somebody else. */
  @Input() set asksOther(asks: boolean) {
    this.asking.set(asks);
  }
  /** Somebody else is asked, so what needs the address waits. */
  @Output() waits = new EventEmitter<void>();

  readonly service = inject(DfServerAddressService);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);

  readonly page = window.location.origin;
  readonly asking = signal(false);
  /** Not the proposed one. */
  readonly other = signal(false);
  readonly copied = signal<'yes' | 'failed' | null>(null);
  readonly state = signal<'saving' | 'saved' | 'wrong' | 'failed' | null>(null);

  readonly hint = computed(
    () => this.state() ?? (this.service.localPage ? 'local' : 'instead')
  );

  ngOnInit(): void {
    this.service.load().subscribe();
  }

  /** Nothing is said about a page that others can open as it is. */
  line(): boolean {
    return !this.asks() && this.service.onlyHere();
  }

  private leftOut(): boolean {
    return this.canLeave && this.service.left();
  }

  asks(): boolean {
    return (
      this.settings ||
      (this.forOthers &&
        !this.leftOut() &&
        (this.service.onlyHere() || this.other()))
    );
  }

  /** The address of this page, for others to be confirmed with one press. */
  proposes(): boolean {
    return (
      this.forOthers &&
      !this.settings &&
      !this.leftOut() &&
      !this.other() &&
      !!this.service.proposal()
    );
  }

  save(text: string): void {
    if (this.state() === 'saving') return;
    const origin = originIn(text);
    // An empty field takes a saved address back.
    if (!origin && (text.trim() || !this.service.address())) {
      this.state.set('wrong');
      return;
    }
    this.state.set('saving');
    this.service.save(origin).subscribe({
      next: () => {
        this.state.set('saved');
        this.asking.set(false);
        this.other.set(false);
      },
      error: () => this.state.set('failed'),
    });
  }

  question(): string {
    return this.transloco.translate(
      `serverAddress.question${this.endpoint ? 'Internet' : ''}`,
      { page: this.page, endpoint: this.endpoint }
    );
  }

  copyQuestion(): void {
    this.copied.set(this.clipboard.copy(this.question()) ? 'yes' : 'failed');
    this.waits.emit();
  }
}
