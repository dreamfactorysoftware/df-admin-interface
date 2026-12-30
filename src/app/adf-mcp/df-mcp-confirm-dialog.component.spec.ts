import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { KeyRef } from 'src/app/adf-services/delete-question/keys-left.service';
import { DfMcpConfirmDialogComponent } from './df-mcp-confirm-dialog.component';

describe('DfMcpConfirmDialogComponent', () => {
  const stopped: KeyRef = { id: 1, name: 'Portal' };
  const gone: KeyRef = { id: 2, name: 'Reader', gone: {} };

  function said(chosen: KeyRef[], starting = false): string {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            action: starting ? 'Start' : 'Delete server',
            ...(starting ? { starting: of(chosen) } : {}),
          },
        },
        { provide: MatDialogRef, useValue: { close: jest.fn() } },
      ],
    });
    TestBed.overrideTemplate(DfMcpConfirmDialogComponent, '');
    const dialog = TestBed.createComponent(
      DfMcpConfirmDialogComponent
    ).componentInstance;
    chosen.forEach(key => dialog.choose(key, true));
    return dialog.actionText;
  }

  it('says on the button everything it does', () => {
    expect(said([])).toBe('Delete server');
    expect(said([stopped])).toBe('Delete server and stop 1 key');
    expect(said([gone])).toBe('Delete server and 1 key');
    expect(said([gone, stopped])).toBe(
      'Delete server and 1 key and stop 1 key'
    );
    expect(said([stopped], true)).toBe('Start and 1 key');
  });

  it('has the keys ticked that were stopped with the server', () => {
    const together = { id: 1, name: 'Portal', together: true };
    const before = { id: 2, name: 'Reader', together: false };
    TestBed.configureTestingModule({
      imports: [NoopAnimationsModule],
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            title: 'Start?',
            action: 'Start agent',
            starting: of([together, before]),
          },
        },
        { provide: MatDialogRef, useValue: { close: jest.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(DfMcpConfirmDialogComponent);
    fixture.detectChanges();
    const ticked = (id: number) =>
      fixture.nativeElement.querySelector(
        `[data-testid="mcp-start-key-${id}"] input`
      ).checked;
    expect([ticked(1), ticked(2)]).toEqual([true, false]);
    expect(fixture.componentInstance.chosen).toEqual([together]);
    expect(fixture.componentInstance.actionText).toBe('Start agent and 1 key');
  });
});
