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
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { forkJoin, Subscription } from 'rxjs';
import { RoleAccess } from 'src/app/shared/components/df-scope-map/df-access-words.component';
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
import { shareOrigin } from 'src/app/shared/utilities/local-address';
import { maskSecretsIn } from 'src/app/shared/utilities/mask';
import { developerText } from './developer-text';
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
  /** Another number reads the role again. */
  @Input() version = 0;
  @Input() name = '';
  /** What the role allows, for the text to hand over. */
  @Input() access: RoleAccess | null = null;
  @Input() replaceable = true;
  @Output() replace = new EventEmitter<void>();
  /** Asks for a call with the key to this path below /api/v2. */
  @Output() test = new EventEmitter<string>();
  /** The GET that shows what the key can do, once it is known. */
  @Output() sample = new EventEmitter<string | null>();

  command = '';
  maskedCommand = '';
  /** The role reads nothing, once that is known. */
  noCommand = false;

  call: string | null = null;
  private request?: Subscription;

  constructor(
    @Inject(ROLE_SERVICE_TOKEN) private roleService: DfBaseCrudService,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    private clipboard: Clipboard,
    private snackbar: DfSnackbarService,
    private transloco: TranslocoService,
    public presentation: DfPresentationService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if ('roleId' in changes || 'version' in changes) this.loadSample();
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

  /** Everything a developer needs to call with this key, as one text. */
  copyForDeveloper(): void {
    this.copy(
      developerText(
        {
          name: this.name,
          apiKey: this.apiKey,
          baseUrl: `${shareOrigin()}${BASE_URL}`,
          access: this.access,
          command: this.command,
        },
        (key, params) => this.transloco.translate(key, params)
      ),
      'apps.key.developerCopied'
    );
  }

  private loadSample(): void {
    this.request?.unsubscribe();
    if (this.roleId === null) this.call = null;
    this.noCommand = false;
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
        this.noCommand = !this.call;
        this.sample.emit(this.call);
        this.write();
      },
      // The key is what matters here; a sample that cannot be built is left out.
      error: () => undefined,
    });
  }

  private write(): void {
    this.command = this.call
      ? `curl "${shareOrigin()}${BASE_URL}/${this.call}" \\\n` +
        `  -H "X-DreamFactory-API-Key: ${this.apiKey}"`
      : '';
    this.maskedCommand = maskSecretsIn(this.command, [this.apiKey]);
  }
}
