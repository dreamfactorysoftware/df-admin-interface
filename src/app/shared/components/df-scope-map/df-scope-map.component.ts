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
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import {
  DfScopeService,
  ReachEntry,
} from 'src/app/shared/services/df-scope.service';

interface ScopeMapGroup {
  serviceId: number | null;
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
  /** Fires once reach is resolved: how many services and grants it spans. */
  @Output() loaded = new EventEmitter<ScopeMapSummary>();

  groups: ScopeMapGroup[] = [];
  loading = false;
  resolved = true;

  private request?: Subscription;

  constructor(
    private scope: DfScopeService,
    private changeDetector: ChangeDetectorRef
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
    this.loading = false;
    const source = this.reachSource();
    if (!source) {
      this.resolved = false;
      return;
    }
    this.resolved = true;
    this.loading = true;
    this.request = source.subscribe(entries => {
      this.loading = false;
      this.changeDetector.markForCheck();
      this.groups = this.group(entries);
      this.loaded.emit({
        services: this.groups.length,
        entries: entries.length,
      });
    });
  }

  private reachSource(): Observable<ReachEntry[]> | null {
    if (this.roleId != null) {
      return this.scope.reachForRole(this.roleId);
    }
    if (this.agentId != null) {
      return this.scope.reachForAgent(this.agentId);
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
