import { Component, OnInit } from '@angular/core';
import { DFStorageService } from 'src/app/shared/services/df-storage.service';
import { DfDashboardComponent } from '../df-dashboard/df-dashboard.component';

/** The home route: the dashboard, plus the first-visit flag. */
@Component({
  selector: 'df-welcome-page',
  template: '<df-dashboard></df-dashboard>',
  styles: [':host { display: block; }'],
  standalone: true,
  imports: [DfDashboardComponent],
})
export class DfWelcomePageComponent implements OnInit {
  constructor(private storageService: DFStorageService) {}

  ngOnInit(): void {
    this.storageService.setIsFirstUser();
  }
}
