/** Says which personal data a client gets, how, and what to do about it. */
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
      <span>
        {{ masked === false ? text.slice(0, -1) : text
        }}<span
          *ngIf="masked === false"
          class="df-square un"
          aria-hidden="true"></span
        >&ngsp;
        <a *ngIf="link && !masked" [routerLink]="masking"
          >Cover personal data</a
        >
      </span>
    </p>
  `,
  styles: [
    `
      p {
        display: flex;
        align-items: baseline;
        gap: var(--df-gap-control);
        margin: 0;
      }
    `,
  ],
})
export class DfMcpPersonalComponent implements OnChanges {
  /** Tables with personal data that are open for reading. */
  @Input() tables: PersonalTable[] = [];
  /** Null when it is not known; then nothing is claimed about it. */
  @Input() masked: boolean | null = null;
  /** Beside it stands which columns come as stored until somebody decides. */
  @Input() undecided = false;
  /** The client, as the sentence above calls it. */
  @Input() client = 'The client';
  /** Off where a switch stands beside it. */
  @Input() link = true;
  /** More than one API: the table alone does not say where. */
  @Input() withApi = false;

  readonly masking = ['/', ROUTES.API_SECURITY, ROUTES.DATA_MASKING];
  text = '';

  ngOnChanges(): void {
    this.text = personalText(
      this.tables,
      this.masked,
      this.withApi,
      this.client
    );
  }
}

export function personalText(
  tables: PersonalTable[],
  masked: boolean | null,
  withApi: boolean,
  client = 'The client'
): string {
  if (!tables.length) return '';
  const names = tables.map(t => (withApi ? `${t.api}.${t.table}` : t.table));
  const where =
    names.length <= 3
      ? names.join(', ').replace(/, ([^,]*)$/, ' and $1')
      : `${names.length} tables`;
  const has = names.length === 1 ? 'holds' : 'hold';
  if (masked) return `${client} gets the personal data in ${where} covered.`;
  if (masked === null) return `${where} ${has} personal data.`;
  const [only] = tables;
  const columns =
    tables.length === 1 && only.columns.length && only.columns.length <= 3
      ? ` (${only.columns.join(', ')})`
      : '';
  return `${where} ${has} personal data${columns}. ${client} gets the real values.`;
}
