import { DatePipe, NgIf } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { AppUpdateService } from 'src/app/shared/services/app-update.service';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { CACHE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfCacheTableComponent } from './df-cache-table.component';

@Component({
  selector: 'df-cache',
  templateUrl: './df-cache.component.html',
  styleUrls: ['./df-cache.component.scss'],
  standalone: true,
  imports: [
    DatePipe,
    DfCacheTableComponent,
    MatButtonModule,
    NgIf,
    TranslocoPipe,
  ],
  providers: [DfBaseCrudService],
})
export class DfCacheComponent {
  clearedAt: Date | null = null;
  reloading = false;

  constructor(
    @Inject(CACHE_SERVICE_TOKEN)
    private cacheService: DfBaseCrudService,
    private appUpdate: AppUpdateService
  ) {}

  flushSystemCache() {
    this.clearedAt = null;
    this.cacheService.delete('').subscribe(() => (this.clearedAt = new Date()));
  }

  clearBrowser() {
    this.reloading = true;
    void this.appUpdate.clearAndReload();
  }
}
