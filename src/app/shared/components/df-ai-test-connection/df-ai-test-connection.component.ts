import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, Input, inject } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { toastOff } from 'src/app/shared/utilities/http-contexts';

import { ProviderFailure, explainProviderFailure } from './provider-failure';

interface TestConnectionResponse {
  success: boolean;
  provider?: string;
  resource?: Array<{ id?: string; name?: string } | string>;
  error?: { message?: string };
}

@Component({
  selector: 'df-ai-test-connection',
  standalone: true,
  imports: [CommonModule, MatButtonModule, TranslocoPipe],
  template: `
    <button
      type="button"
      mat-stroked-button
      [disabled]="loading"
      (click)="run()">
      {{ (loading ? 'aiTest.testing' : 'aiTest.test') | transloco }}
    </button>
    <p role="status" *ngIf="result">
      <span
        class="port"
        [attr.data-st]="result.success ? 'ok' : 'open'"
        aria-hidden="true"
        ><i class="lk"></i><i class="ac"></i
      ></span>
      <ng-container *ngIf="result.success; else failed">
        <ng-container *ngIf="modelCount === 0">
          {{ 'aiTest.noModels' | transloco }}
        </ng-container>
        <ng-container *ngIf="modelCount > 0">
          {{
            (modelCount === 1 ? 'aiTest.model' : 'aiTest.models')
              | transloco: { n: modelCount }
          }}
          <code *ngIf="firstModelLabel">{{ firstModelLabel }}</code>
        </ng-container>
      </ng-container>
      <ng-template #failed>
        {{ failure?.text }}
        <details *ngIf="failure?.detail">
          <summary>{{ 'errors.details' | transloco }}</summary>
          <code>{{ failure?.detail }}</code>
        </details>
      </ng-template>
    </p>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control) var(--df-gap-item);
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .port {
        margin-right: var(--df-gap-word);
      }
    `,
  ],
})
export class DfAiTestConnectionComponent {
  /** Service form. Reads config.provider, config.api_key, config.base_url etc. */
  @Input({ required: true }) form!: FormGroup;

  /** Service id when editing an existing AI Connection. The backend uses
   *  this to fall back to the saved config for any field the form left
   *  blank — so admins can click Test without re-entering saved secrets. */
  @Input() serviceId: number | null = null;

  private http = inject(HttpClient);
  private transloco = inject(TranslocoService);
  private say = (key: string, params = {}): string =>
    this.transloco.translate(key, params);

  loading = false;
  failure: ProviderFailure | null = null;
  private outcome: TestConnectionResponse | null = null;

  get result(): TestConnectionResponse | null {
    return this.outcome;
  }
  set result(value: TestConnectionResponse | null) {
    this.outcome = value;
    this.failure =
      value && !value.success
        ? explainProviderFailure(value.error?.message, this.say)
        : null;
  }

  get modelCount(): number {
    return this.result?.resource?.length ?? 0;
  }

  get firstModelLabel(): string | null {
    const m = this.result?.resource?.[0];
    if (!m) {
      return null;
    }
    if (typeof m === 'string') {
      return m;
    }
    return m.name || m.id || null;
  }

  run(): void {
    const config = this.form.get('config')?.value ?? {};
    // DF's case interceptor camel-cases /api/* response bodies, so an
    // edited connection's form has baseUrl/apiKey not base_url/api_key.
    // Read both — picks whichever the form actually carries.
    const provider = config.provider;
    // The edit form redisplays a saved key as the protection mask. Never
    // send the mask as a real key — null it so the backend falls back to
    // the stored secret via service_id.
    const rawApiKey = config.api_key ?? config.apiKey ?? null;
    const apiKey = rawApiKey === '**********' ? null : rawApiKey;
    const baseUrl = config.base_url ?? config.baseUrl ?? null;
    const orgId = config.organization_id ?? config.organizationId ?? null;
    const extraHeaders = config.extra_headers ?? config.extraHeaders ?? null;
    const timeout = config.timeout ?? null;

    if (!provider) {
      this.result = {
        success: false,
        error: { message: this.say('aiProvider.pick') },
      };
      return;
    }

    // Provider-level field validation, so the user gets a useful message
    // instead of "No host part in the URL" or "invalid x-api-key".
    // ollama has a default base_url; only openai_compatible truly requires one.
    const needsKey = provider !== 'ollama' && provider !== 'openai_compatible';
    const needsUrl = provider === 'openai_compatible';

    // When editing an existing connection, the backend will fall back to
    // the saved config for any field this form left blank — so we don't
    // require the user to re-type a previously-saved api_key just to test.
    const hasSavedConfig = this.serviceId != null;

    if (needsKey && !apiKey && !hasSavedConfig) {
      this.result = {
        success: false,
        error: {
          message: this.say('aiProvider.needsKey', { provider }),
        },
      };
      return;
    }
    if (needsUrl && !baseUrl && !hasSavedConfig) {
      this.result = {
        success: false,
        error: {
          message: this.say('aiProvider.needsUrl', { provider }),
        },
      };
      return;
    }

    this.loading = true;
    this.result = null;

    const body: Record<string, unknown> = {
      provider,
      api_key: apiKey,
      base_url: baseUrl,
      organization_id: orgId,
      extra_headers: extraHeaders,
      timeout,
    };
    if (this.serviceId) {
      // Backend uses this to fall back to the saved api_key / base_url /
      // org_id / extra_headers for any field this form sent blank. Lets
      // the user click Test without re-typing the (already-saved) secret.
      body['service_id'] = this.serviceId;
    }

    this.http
      .post<TestConnectionResponse>('/_internal/ai/test-connection', body, {
        // The result is shown here, next to the button.
        context: toastOff(),
      })
      .subscribe({
        next: res => {
          this.result = res;
          this.loading = false;
        },
        error: err => {
          this.result = {
            success: false,
            error: {
              message:
                err?.error?.error?.message ??
                err?.error?.message ??
                err?.message ??
                this.say('aiProvider.noServer'),
            },
          };
          this.loading = false;
        },
      });
  }
}
