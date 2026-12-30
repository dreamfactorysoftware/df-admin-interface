import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';

/** As much as the server keeps of a reason. */
export const MOST_REASON = 200;

/** Undo, and why. The reason stands in the history beside it, and may stay
 *  empty. Emits what was typed. */
@Component({
  selector: 'df-undo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, TranslocoPipe],
  template: `
    <button
      #start
      *ngIf="!asking(); else ask"
      type="button"
      class="act"
      [attr.data-testid]="name"
      [attr.aria-label]="
        of ? ('giveAccess.columns.undo' | transloco) + ': ' + of : null
      "
      (click)="open()">
      {{ 'giveAccess.columns.undo' | transloco }}
    </button>
    <ng-template #ask>
      <form (submit)="send($event, why.value)">
        <label class="df-field">
          {{ 'undoWhy.label' | transloco }}
          <input
            #why
            type="text"
            autocomplete="off"
            [maxLength]="most"
            (keydown.escape)="close()"
            [attr.data-testid]="name + '-why'" />
        </label>
        <button type="submit" class="act" [attr.data-testid]="name + '-send'">
          {{ 'giveAccess.columns.undo' | transloco }}
        </button>
        <button type="button" class="act" (click)="close()">
          {{ 'undoWhy.cancel' | transloco }}
        </button>
      </form>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: inline-block;
        max-width: 100%;
      }
      form {
        align-items: end;
        display: flex;
        flex-wrap: wrap;
        gap: var(--df-gap-control) var(--df-gap-item);
      }
    `,
  ],
})
export class DfUndoComponent {
  /** What it takes back, for whoever cannot see the line. */
  @Input() of = '';
  @Input() name = 'undo';
  @Output() undo = new EventEmitter<string>();

  @ViewChild('why') private why?: ElementRef<HTMLInputElement>;
  @ViewChild('start') private start?: ElementRef<HTMLButtonElement>;
  readonly most = MOST_REASON;
  readonly asking = signal(false);

  open(): void {
    this.asking.set(true);
    setTimeout(() => this.why?.nativeElement.focus());
  }

  close(): void {
    this.asking.set(false);
    setTimeout(() => this.start?.nativeElement.focus());
  }

  send(event: Event, reason: string): void {
    event.preventDefault();
    this.asking.set(false);
    this.undo.emit(reason.trim());
  }
}
