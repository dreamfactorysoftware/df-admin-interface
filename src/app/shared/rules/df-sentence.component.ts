import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { DfMarkComponent } from './df-mark.component';
import type { Slot, Word } from './say';
import type { Mark } from './sentence';

interface Part {
  text: string;
  /** Set on what is a button; `tail` is the stop or comma behind it. */
  press?: Slot;
  tail?: string;
}

function partsOf(words: readonly Word[], press: readonly Slot[]): Part[] {
  const parts: Part[] = [];
  for (const { text, slot } of words) {
    const last = parts[parts.length - 1];
    const [, tail, rest] = /^(\u2060?[,.;:]?)([\s\S]*)$/.exec(text) ?? [
      '',
      '',
      text,
    ];
    if (slot && press.includes(slot)) parts.push({ text, press: slot });
    else if (last?.press && tail) {
      last.tail = tail;
      parts.push({ text: rest });
    } else parts.push({ text });
  }
  return parts;
}

/**
 * A sentence from `sentenceOf()`, ending in its mark. Slots named in `press`
 * are buttons; the page decides what they open.
 *
 *   <df-sentence [words]="words" [mark]="mark" [press]="['what']"
 *     (pressed)="choose($event)"></df-sentence>
 */
@Component({
  selector: 'df-sentence',
  standalone: true,
  imports: [NgFor, NgIf, DfMarkComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngFor="let word of parts(); trackBy: byPlace"
      ><span *ngIf="word.press as slot; else plain" class="keep"
        ><button type="button" (click)="pressed.emit(slot)">
          {{ word.text }}</button
        >{{ word.tail }}</span
      ><ng-template #plain>{{ word.text }}</ng-template></ng-container
    ><df-mark
      *ngIf="mark"
      [tone]="mark.tone"
      [word]="mark.word"
      [quiet]="quiet"></df-mark>`,
  styles: [
    `
      /* A comma never begins a line. */
      .keep {
        white-space: nowrap;
      }
      button {
        display: inline;
        white-space: normal;
        padding: 0;
        border: 0;
        border-bottom: 2px solid var(--df-border-strong);
        background: none;
        color: inherit;
        font: inherit;
        letter-spacing: inherit;
        text-align: left;
        cursor: pointer;
      }
      button:hover {
        border-color: var(--df-text);
      }
      button:focus-visible {
        outline: 2px solid var(--df-text);
        outline-offset: 2px;
      }
    `,
  ],
})
export class DfSentenceComponent {
  @Input({ required: true }) words: Word[] = [];
  @Input() mark: Mark | null = null;
  /** The page says what the mark means elsewhere. */
  @Input() quiet = false;
  @Input() press: Slot[] = [];
  @Output() pressed = new EventEmitter<Slot>();

  parts(): Part[] {
    const { words, press } = this;
    if (this.made?.words !== words || this.made.press !== press) {
      this.made = { words, press, parts: partsOf(words, press) };
    }
    return this.made.parts;
  }
  private made?: { words: Word[]; press: Slot[]; parts: Part[] };

  byPlace = (index: number) => index;
}
