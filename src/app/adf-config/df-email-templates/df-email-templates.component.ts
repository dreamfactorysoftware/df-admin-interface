import { Component } from '@angular/core';
import { DfEmailTemplatesTableComponent } from './df-email-templates-table.component';

@Component({
  selector: 'df-email-templates',
  templateUrl: './df-email-templates.component.html',
  standalone: true,
  imports: [DfEmailTemplatesTableComponent],
})
export class DfEmailTemplatesComponent {}
