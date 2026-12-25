import { Component, Inject, computed } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import {
  MatDialogModule,
  MatDialogRef,
  MAT_DIALOG_DATA,
} from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { API_KEY_HEADER } from '../../constants/http-headers';
import { BASE_URL } from '../../constants/urls';
import { DfSetupService } from '../../setup/df-setup.service';
import { DfSetupTextService } from '../../setup/setup-text.service';
import { ApiPort, PortState, SetupLink } from '../../setup/setup.types';
import { DfSecretComponent } from '../df-secret/df-secret.component';

export interface CelebrationDialogData {
  serviceName: string;
  apiKey?: string;
  isFirstTime: boolean;
}

interface Step {
  id: ApiPort;
  state: PortState;
  label: string;
  action: string;
  link: SetupLink;
}

const PROTECTION: ApiPort[] = ['role', 'key', 'limit', 'mask'];

/** After the first database API: the call that works now, and what still
 *  protects it. */
@Component({
  selector: 'df-celebration-dialog',
  templateUrl: './df-celebration-dialog.component.html',
  styleUrls: ['./df-celebration-dialog.component.scss'],
  standalone: true,
  imports: [
    NgIf,
    NgFor,
    RouterLink,
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    DfSecretComponent,
  ],
})
export class DfCelebrationDialogComponent {
  readonly keyHeader = API_KEY_HEADER;
  readonly name = this.data.serviceName;
  readonly url = `${window.location.origin}${BASE_URL}/${this.name}/_table`;
  copied?: 'call' | 'key';

  /** Steps this licence has and that apply to the API. Follows the setup
   *  state, which picks up the new service a moment after it is saved. */
  readonly steps = computed<Step[]>(() => {
    const row = this.setup.state()?.rows.find(api => api.name === this.name);
    if (!row) return [];
    return PROTECTION.filter(id => row.ports[id].state !== 'idle').map(id => {
      const { state, count, link } = row.ports[id];
      return {
        id,
        state,
        link,
        label: this.text.name(id),
        action: this.text.action({ id, count, link }),
      };
    });
  });

  constructor(
    public dialogRef: MatDialogRef<DfCelebrationDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: CelebrationDialogData,
    private router: Router,
    private clipboard: Clipboard,
    private setup: DfSetupService,
    private text: DfSetupTextService
  ) {
    // Two ways on, both by button: closing would leave the filled form open
    // and the API could be created twice.
    dialogRef.disableClose = true;
  }

  goToApiDocs(): void {
    this.dialogRef.close();
    this.router.navigate(['/api-connections/api-docs', this.name]);
  }

  skipToHome(): void {
    this.dialogRef.close();
    this.router.navigate(['/home']);
  }

  copyCall(): void {
    this.copy(
      'call',
      `curl '${this.url}' \\\n  -H '${this.keyHeader}: ${this.data.apiKey}'`
    );
  }

  copyApiKey(): void {
    if (this.data.apiKey) this.copy('key', this.data.apiKey);
  }

  trackStep(_: number, step: Step): ApiPort {
    return step.id;
  }

  private copy(what: 'call' | 'key', value: string): void {
    this.clipboard.copy(value);
    this.copied = what;
    setTimeout(() => {
      if (this.copied === what) this.copied = undefined;
    }, 2000);
  }
}
