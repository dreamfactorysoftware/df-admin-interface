import { NgFor, NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';

/** Not visible, and in nobody's name. */
const EDGE = '\u2063';

/** A text with names in it, where each name keeps its own letters: inside a
 *  button in capitals, `Stop lending_portal` stays the name that a program
 *  needs. The texts around the names come from the translation. */
@Component({
  selector: 'df-named',
  standalone: true,
  imports: [NgFor, NgIf, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container
    *ngFor="
      let part of split(key | transloco: marked);
      index as i;
      trackBy: byPlace
    "
    ><span *ngIf="i % 2; else words" class="df-name">{{ part }}</span
    ><ng-template #words>{{ part }}</ng-template></ng-container
  >`,
})
export class DfNamedComponent {
  @Input({ required: true }) key!: string;
  /** What stands in the text as a name. */
  @Input({ required: true }) set names(names: Record<string, unknown>) {
    this.marked = Object.fromEntries(
      Object.entries(names).map(([key, name]) => [
        key,
        `${EDGE}${name ?? ''}${EDGE}`,
      ])
    );
  }
  marked: Record<string, string> = {};

  split = (text: string): string[] => text.split(EDGE);
  byPlace = (index: number) => index;
}
