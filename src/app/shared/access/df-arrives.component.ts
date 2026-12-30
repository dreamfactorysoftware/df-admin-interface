import { NgIf, NgSwitch, NgSwitchCase, NgSwitchDefault } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfCoveredComponent } from '../rules/df-covered.component';
import { DfMarkComponent } from '../rules/df-mark.component';
import type { Arrives } from './what-arrives';

/**
 * One value as somebody gets it, the same on every page: as it is stored,
 * covered, or nothing.
 *
 *   <df-arrives [value]="arrivedAs(row.email, got)"></df-arrives>
 */
@Component({
  selector: 'df-arrives',
  standalone: true,
  imports: [
    NgIf,
    NgSwitch,
    NgSwitchCase,
    NgSwitchDefault,
    TranslocoPipe,
    DfCoveredComponent,
    DfMarkComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container [ngSwitch]="value.as"
      ><ng-container *ngSwitchCase="'text'">{{ text }}</ng-container
      ><span *ngSwitchCase="'empty'" class="note">{{
        text || ('arrives.empty' | transloco)
      }}</span
      ><ng-container *ngSwitchCase="'part'"
        >{{ text
        }}<span *ngIf="format" class="note">
          {{ 'arrives.part.' + format | transloco }}</span
        ></ng-container
      ><ng-container *ngSwitchCase="'covered'"
        ><df-covered
          [chars]="chars"
          [word]="'arrives.covered' | transloco"></df-covered
        ><span *ngIf="say" class="note" aria-hidden="true">
          {{ 'arrives.covered' | transloco }}</span
        ><span *ngIf="examples && example" class="note">
          {{ 'arrives.like' | transloco: { example } }}</span
        ></ng-container
      ><df-covered
        *ngSwitchCase="'hidden'"
        kind="hidden"
        [chars]="chars"
        [word]="'arrives.hidden' | transloco"></df-covered
      ><ng-container *ngSwitchCase="'none'"></ng-container
      ><span *ngSwitchDefault class="note"
        >{{ 'arrives.' + value.as | transloco
        }}<ng-container *ngIf="examples && text">
          {{ 'arrives.instead' | transloco: { text } }}</ng-container
        ></span
      ></ng-container
    ><df-mark
      *ngIf="value.waits"
      tone="un"
      [word]="'arrives.undecided' | transloco"
      [quiet]="!say"></df-mark>`,
  styles: [
    `
      :host {
        overflow-wrap: anywhere;
      }
      df-mark {
        margin-left: var(--df-gap-word);
      }
      .note {
        color: var(--df-text-2);
        font: var(--df-type-note);
      }
    `,
  ],
})
export class DfArrivesComponent {
  @Input({ required: true }) value!: Arrives;
  /** Says in words what the mark or the bar is. */
  @Input() say = false;
  /** With what a program sees in its place. */
  @Input() examples = false;
  @Input() chars = 9;

  get text(): string {
    return 'text' in this.value ? (this.value.text ?? '') : '';
  }
  get format(): string {
    return (this.value.as === 'part' && this.value.format) || '';
  }
  get example(): string {
    return (this.value.as === 'covered' && this.value.example) || '';
  }
}
