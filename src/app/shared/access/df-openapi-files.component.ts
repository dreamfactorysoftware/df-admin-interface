import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  DfOpenApiFileService,
  NO_COLUMNS,
  OpenApiFile,
} from 'src/app/adf-api-docs/df-api-docs/df-openapi-file.service';
import { DfErrorDetailComponent } from '../components/df-error-detail/df-error-detail.component';
import { AppError, normalizeError } from '../utilities/app-error';

export interface NamedFile extends OpenApiFile {
  /** What people call the API. */
  label: string;
}

/** Saves the OpenAPI file of an API, with only what one key may use. */
@Component({
  selector: 'df-openapi-files',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    TranslocoPipe,
    DfErrorDetailComponent,
  ],
  template: `
    <button
      *ngFor="let file of files; trackBy: trackFile"
      mat-stroked-button
      type="button"
      data-testid="openapi-file"
      [attr.aria-disabled]="busy() || null"
      (click)="save(file)">
      {{
        (files.length > 1 ? 'giveAccess.texts.fileOf' : 'giveAccess.texts.file')
          | transloco: { api: file.label }
      }}
    </button>
    <span role="status" [class.cdk-visually-hidden]="!busy() && !saved()">
      <ng-container *ngIf="busy()">{{
        'giveAccess.texts.fileReads' | transloco
      }}</ng-container>
      <ng-container *ngIf="saved() as name">
        {{ 'giveAccess.texts.fileSaved' | transloco: { name } }}
        <ng-container *ngIf="onlyHere()">{{
          'giveAccess.texts.fileLocal' | transloco
        }}</ng-container>
      </ng-container>
    </span>
    <div *ngIf="error() as problem" role="alert" data-testid="openapi-failed">
      <ng-container *ngIf="lacksColumns(); else failed">
        <span
          >{{ problem.message | transloco
          }}<i class="df-square no" aria-hidden="true"></i
        ></span>
        <button mat-stroked-button type="button" (click)="save(problem.file)">
          {{ 'giveAccess.texts.lacks.again' | transloco }}
        </button>
        <button
          mat-button
          type="button"
          data-testid="openapi-without-columns"
          (click)="save(problem.file, true)">
          {{ 'giveAccess.texts.fileWithout' | transloco }}
        </button>
      </ng-container>
      <ng-template #failed>
        {{ 'giveAccess.texts.fileFailed' | transloco }}
        <df-error-detail [error]="problem"></df-error-detail>
      </ng-template>
    </div>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      span {
        color: var(--df-text-2);
        overflow-wrap: anywhere;
      }
      div {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control) var(--df-gap-item);
        flex-basis: 100%;

        > span {
          color: inherit;
        }
      }
    `,
  ],
})
export class DfOpenApiFilesComponent {
  @Input({ required: true }) files: NamedFile[] = [];

  private service = inject(DfOpenApiFileService);
  readonly onlyHere = this.service.onlyHere;
  readonly busy = signal(false);
  readonly saved = signal('');
  readonly error = signal<(AppError & { file: NamedFile }) | null>(null);
  readonly lacksColumns = signal(false);

  /** Without columns only when somebody has seen that they are missing. */
  save(file: NamedFile, withoutColumns = false): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.saved.set('');
    this.error.set(null);
    this.service.save(file, undefined, withoutColumns).subscribe({
      next: name => this.saved.set(name),
      error: (error: unknown) => {
        this.lacksColumns.set((error as Error)?.message === NO_COLUMNS);
        this.error.set({ ...normalizeError(error), file });
        this.busy.set(false);
      },
      complete: () => this.busy.set(false),
    });
  }

  trackFile = (_: number, { service }: NamedFile): string => service;
}
