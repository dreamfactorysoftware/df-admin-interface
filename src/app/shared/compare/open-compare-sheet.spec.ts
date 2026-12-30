import { MatDialog } from '@angular/material/dialog';
import { CompareSheetData } from './df-compare-sheet.component';
import { openCompareSheet } from './open-compare-sheet';

describe('openCompareSheet', () => {
  it('gives the page the keyboard, whether its texts are there or not', async () => {
    const open = jest.fn();
    await openCompareSheet(
      { open } as unknown as MatDialog,
      {} as CompareSheetData,
      true as never
    );
    expect(open.mock.calls[0][1]).toEqual(
      expect.objectContaining({ autoFocus: 'dialog', restoreFocus: true })
    );
  });
});
