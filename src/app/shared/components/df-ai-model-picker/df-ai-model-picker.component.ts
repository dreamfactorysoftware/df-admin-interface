import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, Input, ViewChild, inject } from '@angular/core';
import { FormGroup } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { toastOff } from 'src/app/shared/utilities/http-contexts';

import {
  ProviderFailure,
  explainProviderFailure,
} from '../df-ai-test-connection/provider-failure';

interface ProviderModel {
  id?: string;
  name?: string;
  context_window?: number | null;
}

interface TestConnectionResponse {
  success: boolean;
  provider?: string;
  resource?: Array<ProviderModel | string>;
  error?: { message?: string };
}

interface NormalizedModel {
  id: string;
  label: string;
  context?: number | null;
}

@Component({
  selector: 'df-ai-model-picker',
  standalone: true,
  imports: [
    CommonModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic">
      <mat-label>{{ 'aiModels.label' | transloco }}</mat-label>
      <input
        matInput
        [value]="currentValue"
        [matAutocomplete]="list"
        (input)="onInput($event)" />
      <mat-autocomplete #list (optionSelected)="select($event.option.value)">
        <mat-option
          *ngFor="let m of matches; trackBy: trackModel"
          [value]="m.id">
          {{ m.label }}
          <small *ngIf="m.context">{{
            'aiModels.tokens' | transloco: { n: (m.context | number) }
          }}</small>
        </mat-option>
      </mat-autocomplete>
      <mat-hint *ngIf="!error">{{ hint }}</mat-hint>
    </mat-form-field>
    <button
      class="load"
      type="button"
      mat-stroked-button
      [disabled]="loading"
      (click)="fetch()">
      {{ (loading ? 'aiModels.loading' : 'aiModels.load') | transloco }}
    </button>
    <div class="ai-note bad" role="alert" *ngIf="error as e">
      {{ e.text }}
      <details *ngIf="e.detail">
        <summary>{{ 'errors.details' | transloco }}</summary>
        <code>{{ e.detail }}</code>
      </details>
    </div>
  `,
  styles: [
    `
      @use '../../../../styles/screens' as *;
      @use '../df-ai-section';

      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--df-gap-control) var(--df-inset);
        max-width: var(--df-measure);
      }
      mat-form-field {
        flex: 1 1 260px;
        width: auto;
      }
      :host .load {
        /* design: beside the field, below its label */
        margin-top: var(--df-label);

        @include phone {
          margin-top: 0;
        }
      }
      .ai-note {
        flex: 1 0 100%;
        overflow-wrap: anywhere;
      }
      small {
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfAiModelPickerComponent {
  /** Service form. Reads config.{provider, api_key, base_url, ...}, writes config.defaultModel. */
  @Input({ required: true }) form!: FormGroup;

  /** Service id when editing a saved AI Connection. Lets the backend fall
   *  back to the stored api_key when the form only holds the masked value,
   *  so "Fetch models" works after the connection has been saved. */
  @Input() serviceId: number | null = null;

  private http = inject(HttpClient);
  private transloco = inject(TranslocoService);
  private say = (key: string, params = {}): string =>
    this.transloco.translate(key, params);

  @ViewChild(MatAutocompleteTrigger) private trigger?: MatAutocompleteTrigger;

  loading = false;
  models: NormalizedModel[] = [];
  /** The models that match what is typed. */
  matches: NormalizedModel[] = [];
  error: ProviderFailure | null = null;
  lastFetched = false;

  get currentValue(): string {
    return this.form.get('config.defaultModel')?.value ?? '';
  }

  get hint(): string {
    if (this.models.length) {
      return this.say('aiModels.available', { n: this.models.length });
    }
    return this.say(this.lastFetched ? 'aiModels.none' : 'aiModels.type');
  }

  select(id: string): void {
    this.form.get('config.defaultModel')?.setValue(id);
    this.form.markAsDirty();
    this.matches = this.models;
  }

  onInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.form.get('config.defaultModel')?.setValue(value);
    this.form.markAsDirty();
    const typed = value.trim().toLowerCase();
    this.matches = this.models.filter(m =>
      `${m.id} ${m.label}`.toLowerCase().includes(typed)
    );
  }

  fetch(): void {
    const config = this.form.get('config')?.value ?? {};
    const provider = config.provider;
    if (!provider) {
      this.error = explainProviderFailure(
        this.say('aiProvider.pick'),
        this.say
      );
      return;
    }

    this.loading = true;
    this.error = null;

    // DF camel-cases /api/* response bodies, so saved connections may
    // have baseUrl/apiKey on the form rather than base_url/api_key.
    // Never forward the redisplayed protection mask as a real key — null
    // it and pass service_id so the backend uses the stored secret.
    const rawApiKey = config.api_key ?? config.apiKey ?? null;
    const body: Record<string, unknown> = {
      provider,
      api_key: rawApiKey === '**********' ? null : rawApiKey,
      base_url: config.base_url ?? config.baseUrl ?? null,
      organization_id: config.organization_id ?? config.organizationId ?? null,
      extra_headers: config.extra_headers ?? config.extraHeaders ?? null,
      timeout: config.timeout ?? null,
    };
    if (this.serviceId) {
      body['service_id'] = this.serviceId;
    }

    this.http
      .post<TestConnectionResponse>('/_internal/ai/test-connection', body, {
        // The error is shown here, next to the field.
        context: toastOff(),
      })
      .subscribe({
        next: res => {
          this.loading = false;
          this.lastFetched = true;
          if (!res.success) {
            this.error = explainProviderFailure(res.error?.message, this.say);
            return;
          }
          // The model already in the form stays, listed or not.
          this.models = (res.resource ?? []).map(this.normalize);
          this.matches = this.models;
          if (this.models.length) setTimeout(() => this.trigger?.openPanel());
        },
        error: err => {
          this.loading = false;
          this.lastFetched = true;
          this.error = explainProviderFailure(
            err?.error?.error?.message ??
              err?.error?.message ??
              err?.message ??
              this.say('aiProvider.noServer'),
            this.say
          );
        },
      });
  }

  private normalize(m: ProviderModel | string): NormalizedModel {
    if (typeof m === 'string') {
      return { id: m, label: m };
    }
    return {
      id: m.id ?? m.name ?? 'unknown',
      label: m.name ?? m.id ?? 'unknown',
      context: m.context_window ?? null,
    };
  }

  trackModel(_: number, m: NormalizedModel): string {
    return m.id;
  }
}
