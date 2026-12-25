/** Says that an agent can read personal data, where, and what to do about it. */
import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ROUTES } from 'src/app/shared/types/routes';
import { PersonalTable } from './mcp-context.service';

@Component({
  selector: 'df-mcp-personal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink],
  template: `
    <p class="mcp-state" *ngIf="text" data-testid="mcp-personal">
      <span
        class="port"
        [attr.data-st]="maskingOn ? 'ok' : 'warn'"
        aria-hidden="true"
        ><i class="lk"></i><i class="ac"></i
      ></span>
      <span>
        {{ text }}
        <a *ngIf="!maskingOn" [routerLink]="masking">Mask personal data</a>
      </span>
    </p>
  `,
  styles: [
    `
      p {
        display: flex;
        align-items: baseline;
        gap: 8px;
        margin: 0;
      }
    `,
  ],
})
export class DfMcpPersonalComponent implements OnChanges {
  /** Tables with personal data that are open for reading. */
  @Input() tables: PersonalTable[] = [];
  /** Null when it is not known; then nothing is claimed about it. */
  @Input() maskingOn: boolean | null = null;
  /** More than one API: the table alone does not say where. */
  @Input() withApi = false;

  readonly masking = ['/', ROUTES.API_SECURITY, ROUTES.DATA_MASKING];
  text = '';

  ngOnChanges(): void {
    this.text = personalText(this.tables, this.maskingOn, this.withApi);
  }
}

export function personalText(
  tables: PersonalTable[],
  maskingOn: boolean | null,
  withApi: boolean
): string {
  if (!tables.length) return '';
  const names = tables.map(t => (withApi ? `${t.api}.${t.table}` : t.table));
  const where =
    names.length <= 3
      ? names.join(', ').replace(/, ([^,]*)$/, ' and $1')
      : `${names.length} tables`;
  const has = names.length === 1 ? 'holds' : 'hold';
  if (maskingOn) return `Personal data in ${where} is masked for agents.`;
  if (maskingOn === null) return `${where} ${has} personal data.`;
  const [only] = tables;
  const columns =
    tables.length === 1 && only.columns.length && only.columns.length <= 3
      ? ` (${only.columns.join(', ')})`
      : '';
  return `${where} ${has} personal data${columns}, readable in full.`;
}
