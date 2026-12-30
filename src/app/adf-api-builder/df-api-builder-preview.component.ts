import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { DfBadgeComponent } from '../shared/components/df-badge/df-badge.component';
import { DfCodeTextDirective } from '../shared/components/df-try-it/df-code-text.directive';

export interface ApiBuilderPreviewTrace {
  key: string;
  type?: string;
  service?: string;
  resource?: string;
  method?: string;
  ok?: boolean;
  preview?: string;
  error?: string;
  ms?: number;
}

/** What the endpoint being edited returns, before it is saved. */
@Component({
  selector: 'df-api-builder-preview',
  standalone: true,
  imports: [
    NgIf,
    NgFor,
    MatButtonModule,
    DfBadgeComponent,
    DfCodeTextDirective,
  ],
  template: `
    <div class="preview-heading">
      <code *ngIf="canPreview; else notYet">{{ routeLabel }}</code>
      <ng-template #notYet
        ><span>{{ routeLabel }}</span></ng-template
      >
      <button
        mat-stroked-button
        type="button"
        [disabled]="!canPreview || previewing"
        (click)="previewRequested.emit()">
        {{ previewResult ? 'Preview again' : 'Preview' }}
      </button>
    </div>

    <ng-container *ngIf="previewResult">
      <p *ngIf="previewStale">The endpoint changed since this result.</p>
      <pre
        class="df-code"
        [class.stale]="
          previewStale
        "><code [dfCodeText]="previewResult"></code></pre>
      <ul *ngIf="trace.length" aria-label="Steps">
        <li *ngFor="let step of trace; trackBy: trackByIndex">
          <df-badge
            [variant]="step.ok === false ? 'danger' : 'success'"
            [label]="step.key"></df-badge>
          <span *ngIf="step.ms !== undefined" class="df-numeric"
            >{{ step.ms }} ms</span
          >
          <code>{{ step.method }} {{ step.service }}/{{ step.resource }}</code>
          <p *ngIf="step.ok === false">{{ step.error }}</p>
        </li>
      </ul>
    </ng-container>
  `,
  styles: [
    `
      @use '../../styles/screens' as *;

      :host {
        position: sticky;
        top: var(--df-gap-item);
        display: grid;
        gap: var(--df-gap-item);
        align-self: start;
        min-width: 0;
      }
      .preview-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--df-gap-item);
      }
      code {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      pre {
        max-height: var(--df-scroll);
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-word) var(--df-gap-item);
        padding-block: var(--df-gap-word);
        color: var(--df-text-2);
      }
      li p {
        flex-basis: 100%;
      }
      @include beside {
        :host {
          position: static;
        }
      }
    `,
  ],
})
export class DfApiBuilderPreviewComponent {
  @Input() routeLabel = '';
  @Input() previewResult = '';
  @Input() previewStale = false;
  @Input() previewing = false;
  @Input() canPreview = false;
  @Input() trace: ApiBuilderPreviewTrace[] = [];
  @Output() previewRequested = new EventEmitter<void>();

  trackByIndex = (index: number): number => index;
}
