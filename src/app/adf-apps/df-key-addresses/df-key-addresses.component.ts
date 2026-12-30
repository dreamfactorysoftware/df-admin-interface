import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnChanges,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@ngneat/transloco';
import { Subscription, catchError, forkJoin, map, of } from 'rxjs';
import { recordedSince } from 'src/app/shared/calls/call-words';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { daysAgo } from 'src/app/shared/calls/df-call-counts.service';
import { inText, shortTime } from 'src/app/shared/calls/when';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { KEY_CALL_DAYS, sinceKey } from '../df-manage-apps/key-calls.service';
import {
  AddressReply,
  AddressRow,
  DfKeyAddressesService,
  MOST_ADDRESSES,
} from './key-addresses.service';

export interface AddressLine {
  address: string;
  first: string;
  last: string;
  calls: string;
  refused: string;
  isNew: boolean;
}

/** After the last call that has none, every address is known. */
export function knownFrom(
  reply: AddressReply,
  recorded: Date | null
): Date | null {
  const last = parseDfDate(reply.meta?.withoutAddress?.lastAt);
  return last && (!recorded || last > recorded) ? last : recorded;
}

/** Only a log that is older than today can tell that an address is new. */
export function addressLines(
  { resource = [] }: AddressReply,
  known: Date | null,
  /** The same of 7 days, for the numbers. */
  week: AddressReply,
  now = new Date()
): AddressLine[] {
  const today = new Date(now).setHours(0, 0, 0, 0);
  return resource
    .filter(
      // Without a first call there were only tests from these pages.
      (row): row is AddressRow & { address: string } =>
        !!row.address && !!row.firstAt
    )
    .map(row => {
      const first = parseDfDate(row.firstAt);
      const { calls = 0, refused = 0 } =
        week.resource?.find(({ address }) => address === row.address) ?? {};
      return {
        address: row.address,
        first: shortTime(first, now),
        last: shortTime(parseDfDate(row.lastAt), now),
        calls: calls.toLocaleString('en-US'),
        refused: refused ? refused.toLocaleString('en-US') : '',
        isNew:
          !!first &&
          !!known &&
          known.getTime() < today &&
          first.getTime() >= today,
      };
    });
}

/** Where the calls with a key came from. Draws nothing where the server does
 *  not keep addresses, or there was no call. */
@Component({
  selector: 'df-key-addresses',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, TranslocoPipe],
  templateUrl: './df-key-addresses.component.html',
  styleUrls: ['./df-key-addresses.component.scss'],
})
export class DfKeyAddressesComponent implements OnChanges {
  @Input({ required: true }) appId!: number;
  /** Calls from before belong to another key that had this number. */
  @Input() created: string | null = null;
  /** Another number reads again. */
  @Input() version = 0;

  private addresses = inject(DfKeyAddressesService);
  private log = inject(DfCallsService);
  private destroyRef = inject(DestroyRef);
  private reading = new Subscription();
  readonly most = MOST_ADDRESSES;
  readonly shown = signal<{
    lines: AddressLine[];
    /** Empty where that is since calls are recorded, as the page says. */
    since: string;
    more: boolean;
  } | null>(null);

  ngOnChanges(): void {
    const { appId } = this;
    const created = parseDfDate(this.created);
    const isOwn = ({ lastAt }: { lastAt: string | null }) =>
      !created || (parseDfDate(lastAt) ?? created) >= created;
    this.reading.unsubscribe();
    this.reading = forkJoin({
      reply: this.addresses.read(appId, created ?? undefined),
      week: this.addresses.read(
        appId,
        sinceKey(daysAgo(KEY_CALL_DAYS), created)
      ),
      // Calls from before the log was complete have no address.
      log: this.log.calls({ appId, limit: 1 }),
    })
      .pipe(
        map(({ reply, week, log }) => {
          if (!reply || !week) return null;
          const recorded = log && recordedSince(log);
          const since = knownFrom(reply, recorded);
          const lines = addressLines(
            { resource: reply.resource?.filter(isOwn) },
            // For a key that is new, every address is.
            since && sinceKey(since, created),
            week
          );
          return lines.length
            ? {
                lines,
                since:
                  since && since.getTime() !== recorded?.getTime()
                    ? inText(since)
                    : '',
                more: !!reply.meta?.truncated,
              }
            : null;
        }),
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(shown => this.shown.set(shown));
  }

  trackLine = (_: number, { address }: AddressLine) => address;
}
