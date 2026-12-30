import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DfServerSettingsService } from '../services/df-server-settings.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { answersOf } from './answers';

/** Which status codes this server answers refused calls with. */
@Injectable({ providedIn: 'root' })
export class DfStatusCodesService {
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$
  );
  private canOpen = toSignal(inject(DfServerSettingsService).canOpen$, {
    initialValue: false,
  });

  private readonly said = computed(
    () => this.environment()?.platform?.accessStatusCodes
  );
  /** Older servers do not say, and have only the classic ones. */
  readonly active = computed(() => this.said() ?? 'classic');
  readonly answers = computed(() => answersOf(this.active()));
  /** This person may choose other ones. */
  readonly canChange = computed(() => !!this.said() && this.canOpen());
}
