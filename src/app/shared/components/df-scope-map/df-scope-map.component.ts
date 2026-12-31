import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from '@angular/core';
import { TranslocoModule } from '@ngneat/transloco';
import { Observable, Subscription } from 'rxjs';
import { unseenText } from 'src/app/shared/access/access-words';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import {
  DfScopeService,
  ReachEntry,
} from 'src/app/shared/services/df-scope.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { whoIs } from 'src/app/shared/shell/who';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';

interface ScopeMapGroup {
  serviceId: number | null;
  /** Empty for every API. */
  serviceName: string;
  entries: ReachEntry[];
}

export interface ScopeMapSummary {
  services: number;
  entries: number;
}

/**
 * What an identity can reach: every service, path and verb its role grants.
 * Takes a role, or a key or agent that resolves to one.
 */
@Component({
  selector: 'df-scope-map',
  standalone: true,
  templateUrl: './df-scope-map.component.html',
  styleUrls: ['./df-scope-map.component.scss'],
  imports: [NgFor, NgIf, TranslocoModule, DfSkeletonComponent],
})
export class DfScopeMapComponent implements OnChanges, OnDestroy {
  /** Resolve reach directly from a role. */
  @Input() roleId?: number | null;
  /** Resolve reach from an AI agent's attached role. */
  @Input() agentId?: number | null;
  /** Another number reads the role again. */
  @Input() version = 0;
  /** Fires once reach is resolved: how many services and grants it spans.
   *  Null where that is not known. */
  @Output() loaded = new EventEmitter<ScopeMapSummary | null>();

  groups: ScopeMapGroup[] = [];
  /** How many APIs it reaches that this account does not see. */
  unseen: TranslatableText | null = null;
  loading = false;
  failed = false;
  resolved = true;

  private request?: Subscription;

  constructor(
    private scope: DfScopeService,
    private changeDetector: ChangeDetectorRef,
    private users: DfUserDataService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if ('roleId' in changes || 'agentId' in changes || 'version' in changes) {
      this.load();
    }
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  trackByGroup(_: number, group: ScopeMapGroup): string {
    return `${group.serviceId}:${group.serviceName}`;
  }

  trackByEntry(_: number, entry: ReachEntry): string {
    return `${entry.serviceId}:${entry.component}`;
  }

  private load(): void {
    this.request?.unsubscribe();
    this.groups = [];
    this.unseen = null;
    this.loading = false;
    this.failed = false;
    const source = this.reachSource();
    if (!source) {
      this.resolved = false;
      return;
    }
    this.resolved = true;
    this.loading = true;
    this.request = source.subscribe({
      next: entries => {
        this.loading = false;
        this.changeDetector.markForCheck();
        const all = this.group(entries);
        this.unseen = unseenText(
          all.map(({ serviceName }) => ({ service: serviceName }))
        );
        this.groups = all.filter(
          ({ serviceName }) => !unseenText([{ service: serviceName }])
        );
        this.loaded.emit(
          all.some(({ serviceId }) => serviceId === null)
            ? null
            : { services: all.length, entries: entries.length }
        );
      },
      error: () => {
        this.loading = false;
        this.failed = true;
        this.changeDetector.markForCheck();
        this.loaded.emit(null);
      },
    });
  }

  private reachSource(): Observable<ReachEntry[]> | null {
    // What is allowed for every API stands at each of them, but only whoever
    // sees them all can be shown that list.
    const asOne = whoIs(this.users.userData) !== 'admin';
    if (this.roleId != null) {
      return this.scope.reachForRole(this.roleId, asOne);
    }
    if (this.agentId != null) {
      return this.scope.reachForAgent(this.agentId, asOne);
    }
    return null;
  }

  private group(entries: ReachEntry[]): ScopeMapGroup[] {
    const byService = new Map<string, ScopeMapGroup>();
    for (const entry of entries) {
      const key = `${entry.serviceId}:${entry.serviceName}`;
      let group = byService.get(key);
      if (!group) {
        group = {
          serviceId: entry.serviceId,
          serviceName: entry.serviceName,
          entries: [],
        };
        byService.set(key, group);
      }
      group.entries.push(entry);
    }
    return Array.from(byService.values());
  }
}
