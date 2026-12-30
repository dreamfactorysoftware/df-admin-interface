import { Injector } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { ApiRow } from 'src/app/shared/setup/setup.types';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';

/** Asks for one record as each caller and opens the page for a meeting.
 *  False when no table has anything to show. */
export async function openMeetingPage(
  injector: Injector,
  apis: ApiRow[]
): Promise<boolean> {
  const opener = dialogOpener();
  const [{ DfCompareService }, { openCompareSheet }, { SAMPLE_NAME }] =
    await Promise.all([
      import('src/app/shared/compare/df-compare.service'),
      import('src/app/shared/compare/open-compare-sheet'),
      import('src/app/shared/sample/sample-data'),
    ]);
  const compare = injector.get(DfCompareService);
  const best = await firstValueFrom(compare.suggest());
  if (!best) return false;
  const subject = await firstValueFrom(compare.read(best.service, best.table));
  const compared = await firstValueFrom(compare.forMeeting(subject));
  const user = injector.get(DfUserDataService).userData;
  await openCompareSheet(
    injector.get(MatDialog),
    {
      service: best.service,
      api:
        apis.find(({ name }) => name === best.service)?.label ?? best.service,
      person: user?.name || user?.email || '',
      subject,
      compared,
      sample: best.service.startsWith(SAMPLE_NAME),
    },
    opener
  );
  return true;
}
