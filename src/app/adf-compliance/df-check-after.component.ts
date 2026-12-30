import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { NgIf } from '@angular/common';
import { TranslocoPipe } from '@ngneat/transloco';
import { inRow } from 'src/app/shared/access/real-values';

/** What a change does to the checks, and who gets real values all the same. */
export interface CheckAfter {
  /** The checks that pass then, by title. Null: not known. */
  passes: string[] | null;
  /** By name. Null: not known. */
  left: string[] | null;
  /** Keys made from then on get them too. */
  newKeys?: boolean;
}

/** Said in every dialog that puts a check right, before the press. */
@Component({
  selector: 'df-check-after',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, TranslocoPipe],
  template: `
    <span *ngIf="after?.passes as passes" data-testid="cp-after-passes">
      {{
        'compliance.after.' +
          (passes.length
            ? passes.length > 1
              ? 'passesMany'
              : 'passes'
            : 'passesNone') | transloco: { checks: passes.join('; ') }
      }}
    </span>
    <span *ngIf="after?.left as left" data-testid="cp-after-left">
      {{
        'compliance.after.' +
          (left.length || after?.newKeys ? 'left' : 'nobody')
          | transloco
            : {
                names: rowOf(
                  after?.newKeys
                    ? left.concat('dataMasking.callers.newKeys' | transloco)
                    : left
                ),
              }
      }}
    </span>
  `,
})
export class DfCheckAfterComponent {
  @Input() after: CheckAfter | null = null;
  readonly rowOf = inRow;
}
