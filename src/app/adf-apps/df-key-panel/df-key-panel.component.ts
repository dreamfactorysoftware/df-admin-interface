import { Clipboard } from '@angular/cdk/clipboard';
import { AsyncPipe, NgIf } from '@angular/common';
import {
  Component,
  EventEmitter,
  Inject,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { forkJoin, Subscription } from 'rxjs';
import { DfSecretComponent } from 'src/app/shared/components/df-secret/df-secret.component';
import {
  ROLE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfPresentationService } from 'src/app/shared/services/df-presentation.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { maskSecretsIn } from 'src/app/shared/utilities/mask';
import { sampleCall, SampleGrant, SampleService } from './sample-call';

/** An API key, ready to use: the key itself and a call its role allows. */
@Component({
  selector: 'df-key-panel',
  standalone: true,
  imports: [
    AsyncPipe,
    NgIf,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    DfSecretComponent,
  ],
  templateUrl: './df-key-panel.component.html',
  styleUrls: ['./df-key-panel.component.scss'],
})
export class DfKeyPanelComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) apiKey = '';
  /** The saved role, which is the one the server applies. */
  @Input() roleId: number | null = null;
  @Input() replaceable = true;
  @Output() replace = new EventEmitter<void>();

  command = '';
  maskedCommand = '';
  /** Why there is no command, once that is known. */
  noCommand: 'noRole' | 'noRead' | null = null;

  private call: string | null = null;
  private request?: Subscription;

  constructor(
    @Inject(ROLE_SERVICE_TOKEN) private roleService: DfBaseCrudService,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    private clipboard: Clipboard,
    private snackbar: DfSnackbarService,
    public presentation: DfPresentationService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if ('roleId' in changes) this.loadSample();
    this.write();
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  copy(text: string, message: string): void {
    if (this.clipboard.copy(text)) {
      this.snackbar.openSnackBar(message, 'success');
    }
  }

  private loadSample(): void {
    this.request?.unsubscribe();
    this.call = null;
    this.noCommand = this.roleId === null ? 'noRole' : null;
    if (this.roleId === null) return;
    const background = {
      showSpinner: false,
      errorHandling: 'silent' as const,
    };
    this.request = forkJoin({
      role: this.roleService.get<{
        roleServiceAccessByRoleId?: SampleGrant[];
      }>(this.roleId, {
        related: 'role_service_access_by_role_id',
        ...background,
      }),
      services: this.servicesService.getAll<GenericListResponse<SampleService>>(
        { fields: 'id,name,type,is_active', sort: 'name', ...background }
      ),
    }).subscribe({
      next: ({ role, services }) => {
        this.call = sampleCall(
          role.roleServiceAccessByRoleId ?? [],
          services.resource ?? []
        );
        this.noCommand = this.call ? null : 'noRead';
        this.write();
      },
      // The key is what matters here; a sample that cannot be built is left out.
      error: () => undefined,
    });
  }

  private write(): void {
    this.command = this.call
      ? `curl "${window.location.origin}${BASE_URL}/${this.call}" \\\n` +
        `  -H "X-DreamFactory-API-Key: ${this.apiKey}"`
      : '';
    this.maskedCommand = maskSecretsIn(this.command, [this.apiKey]);
  }
}
