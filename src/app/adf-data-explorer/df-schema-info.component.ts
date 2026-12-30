import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule } from '@ngneat/transloco';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { AppError } from 'src/app/shared/utilities/app-error';
import { TableSchemaResponse } from './services/data-explorer.service';

/** The columns and relationships of the open table. */
@Component({
  selector: 'df-schema-info',
  standalone: true,
  imports: [
    NgIf,
    NgFor,
    MatButtonModule,
    MatIconModule,
    TranslocoModule,
    DfErrorDetailComponent,
  ],
  styleUrls: ['./df-side-panel.scss'],
  template: `
    <ng-container *transloco="let t; scope: 'dataExplorer'">
      <div class="panel-head">
        <h3>{{ t('dataExplorer.schema') }}</h3>
        <button
          mat-icon-button
          type="button"
          [attr.aria-label]="t('dataExplorer.close')"
          (click)="closeClicked.emit()">
          <mat-icon svgIcon="close"></mat-icon>
        </button>
      </div>

      <div *ngIf="error && !schema" role="alert">
        <p>{{ error.message | transloco }}</p>
        <df-error-detail [error]="error"></df-error-detail>
      </div>

      <ng-container *ngIf="schema">
        <dl>
          <ng-container
            *ngFor="let field of schema.field; trackBy: trackByName">
            <dt>
              <span class="df-name">{{ field.name }}</span>
              <small>{{ field.dbType }}</small>
            </dt>
            <dd>
              <span *ngIf="field.isPrimaryKey">{{
                t('dataExplorer.primaryKey')
              }}</span>
              <span *ngIf="field.isUnique && !field.isPrimaryKey">{{
                t('dataExplorer.unique')
              }}</span>
              <span *ngIf="!field.allowNull && !field.isPrimaryKey">{{
                t('dataExplorer.required')
              }}</span>
              <span *ngIf="field.autoIncrement">{{
                t('dataExplorer.autoIncrement')
              }}</span>
              <button
                *ngIf="field.isForeignKey && field.refTable as table"
                type="button"
                class="df-link df-name"
                (click)="navigateToTable.emit(table)">
                {{ table }}.{{ field.refField }}
              </button>
            </dd>
          </ng-container>
        </dl>

        <ng-container *ngIf="schema.related?.length">
          <h3>{{ t('dataExplorer.relationships') }}</h3>
          <dl>
            <ng-container
              *ngFor="let rel of schema.related; trackBy: trackByName">
              <dt>
                <span class="df-name">{{ rel.name }}</span>
                <small>{{ rel.type }}</small>
              </dt>
              <dd>
                <button
                  type="button"
                  class="df-link df-name"
                  (click)="navigateToTable.emit(rel.refTable)">
                  {{ rel.refTable }}.{{ rel.refField }}
                </button>
              </dd>
            </ng-container>
          </dl>
        </ng-container>
      </ng-container>
    </ng-container>
  `,
})
export class DfSchemaInfoComponent {
  @Input() schema: TableSchemaResponse | null = null;
  @Input() error: AppError | null = null;
  @Output() closeClicked = new EventEmitter<void>();
  @Output() navigateToTable = new EventEmitter<string>();

  trackByName = (_index: number, item: { name: string }): string => item.name;
}
