import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPortComponent } from './df-port.component';
import { DfSetupService } from './df-setup.service';
import { SETUP_NAV } from './setup.logic';
import { DfSetupTextService } from './setup-text.service';
import { API_PORTS, ApiPort, ApiRow } from './setup.types';

const PAGE = 12;

/** Every API against everything that should be connected to it. */
@Component({
  selector: 'df-patch-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    TranslocoPipe,
    DfPortComponent,
  ],
  templateUrl: './df-patch-panel.component.html',
  styleUrls: ['./df-patch-panel.component.scss'],
})
export class DfPatchPanelComponent {
  readonly setup = inject(DfSetupService);
  readonly text = inject(DfSetupTextService);
  readonly nav = SETUP_NAV;

  readonly openOnly = signal(false);
  readonly showAll = signal(false);
  private readonly rows = computed(() => this.setup.state()?.rows ?? []);
  readonly openRows = computed(() => this.rows().filter(row => row.open));
  readonly matching = computed(() =>
    this.openOnly() ? this.openRows() : this.rows()
  );
  readonly visible = computed(() =>
    this.showAll() ? this.matching() : this.matching().slice(0, PAGE)
  );
  /** Columns whose facts could be read; a locked one stays, with a lock. */
  readonly columns = computed(() => {
    const items = this.setup.state()?.items ?? [];
    return API_PORTS.flatMap(port => {
      const item = items.find(i => i.id === port);
      return item ? [{ port, locked: item.locked }] : [];
    });
  });

  trackRow = (_: number, row: ApiRow) => row.id;
  trackColumn = (_: number, column: { port: ApiPort }) => column.port;

  dismiss(row: ApiRow, port: ApiPort, value: boolean): void {
    this.setup.setDismissed(port, value, row.name);
  }
}
