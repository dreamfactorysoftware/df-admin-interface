import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import type { Waiting } from './waiting';

/** So many lines before the table; the rest opens on press. */
const FEW = 3;

/** What waits for the person who is looking: a line each, with the one button
 *  that deals with it. */
@Component({
  selector: 'df-rules-news',
  standalone: true,
  imports: [NgFor, NgIf, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2>
      {{
        'rules.wait.title.' + (items.length === 1 ? 'one' : 'other')
          | transloco: { n: items.length }
      }}
    </h2>
    <ul data-testid="rules-waiting" [class.one]="items.length === 1">
      <li *ngFor="let item of shown; trackBy: byId" tabindex="-1">
        <span class="text"
          >{{ item.text
          }}<small *ngIf="item.detail"> {{ item.detail }}</small></span
        >
        <span class="do">
          <a
            *ngIf="item.door as door"
            class="act"
            [routerLink]="door.path"
            [queryParams]="door.query"
            [attr.aria-label]="item.action + ': ' + item.text"
            >{{ item.action }}</a
          >
          <button
            *ngIf="item.apply"
            type="button"
            class="act"
            [attr.aria-label]="item.action + ': ' + item.text"
            [attr.aria-disabled]="busy === item.id || null"
            (click)="busy !== item.id && apply.emit(item)">
            {{ item.action }}
          </button>
          <button
            *ngIf="item.news"
            type="button"
            class="act quiet"
            data-testid="rules-done"
            [attr.aria-label]="('home.tick' | transloco) + ': ' + item.text"
            (click)="putAway(item)">
            {{ 'home.tick' | transloco }}
          </button>
        </span>
      </li>
    </ul>
    <button
      *ngIf="items.length > shown.length"
      type="button"
      class="act more"
      (click)="showAll()">
      {{ 'rules.more' | transloco: { n: items.length - shown.length } }}
    </button>
  `,
  styleUrls: ['./df-rules-news.component.scss'],
})
export class DfRulesNewsComponent {
  private host: HTMLElement = inject(ElementRef).nativeElement;

  @Input({ required: true }) items: Waiting[] = [];
  /** The line whose answer is being put live. */
  @Input() busy = '';
  @Output() apply = new EventEmitter<Waiting>();
  @Output() done = new EventEmitter<Waiting>();

  private all = false;
  get shown(): Waiting[] {
    // One line more is as short as the button that opens it.
    return this.all || this.items.length <= FEW + 1
      ? this.items
      : this.items.slice(0, FEW);
  }

  byId = (_: number, { id }: Waiting) => id;

  /** The keyboard goes on with the first line that came. */
  showAll(): void {
    const at = this.shown.length;
    this.all = true;
    this.focusLine(at);
  }

  putAway(item: Waiting): void {
    const at = this.shown.indexOf(item);
    this.done.emit(item);
    this.focusLine(at);
  }

  private focusLine(at: number): void {
    setTimeout(() => {
      const lines = this.host.querySelectorAll<HTMLElement>('li');
      lines[Math.min(at, lines.length - 1)]?.focus();
    });
  }
}
