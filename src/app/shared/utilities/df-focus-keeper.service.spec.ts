import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MatDialog, MatDialogState } from '@angular/material/dialog';
import { DfFocusKeeperService } from './df-focus-keeper.service';

describe('DfFocusKeeperService', () => {
  const openDialogs: Array<{ id: string; getState: () => MatDialogState }> = [];
  const q = (id: string) => document.getElementById(id) as HTMLElement;

  beforeEach(() => {
    openDialogs.length = 0;
    document.body.innerHTML = `
      <main>
        <button id="menu"></button>
        <ul>
          <li id="row1"><button id="one"></button></li>
          <li id="row2"><button id="two"></button></li>
        </ul>
      </main>
      <div class="cdk-overlay-container">
        <mat-dialog-container id="dialog" tabindex="-1">
          <button id="inside"></button>
        </mat-dialog-container>
      </div>`;
    TestBed.configureTestingModule({
      providers: [{ provide: MatDialog, useValue: { openDialogs } }],
    });
    TestBed.inject(DfFocusKeeperService).start();
  });
  afterEach(() => (document.body.innerHTML = ''));

  it('gives the focus back to a dialog that a closing menu took it from', () => {
    let state = MatDialogState.OPEN;
    openDialogs.push({ id: 'dialog', getState: () => state });
    q('inside').focus();
    q('menu').focus();
    expect(document.activeElement).toBe(q('inside'));
    state = MatDialogState.CLOSING;
    q('menu').focus();
    expect(document.activeElement).toBe(q('menu'));
  });

  it('leaves the focus to the field that a copy goes through', () => {
    openDialogs.push({ id: 'dialog', getState: () => MatDialogState.OPEN });
    q('inside').focus();
    const field = document.createElement('textarea');
    field.setAttribute('aria-hidden', 'true');
    document.body.append(field);
    field.focus();
    expect(document.activeElement).toBe(field);
  });

  it('moves on to the neighbour of what goes away when it is pressed', fakeAsync(() => {
    q('one').focus();
    q('one').click();
    q('row1').remove();
    tick(7000);
    expect(document.activeElement).toBe(q('two'));
  }));

  it('does so where the row stays without its button', fakeAsync(() => {
    q('one').focus();
    q('one').click();
    q('one').remove();
    tick(7000);
    expect(document.activeElement).toBe(q('two'));
  }));

  it('goes on beside what opened a dialog, once both are gone', fakeAsync(() => {
    const overlay = document.querySelector('.cdk-overlay-container')!;
    q('one').focus();
    q('one').click();
    q('inside').focus();
    q('inside').click();
    // A toast is no place to go on.
    overlay.innerHTML = '<div><button id="toast"></button></div>';
    q('one').remove();
    tick(7000);
    expect(document.activeElement).toBe(q('two'));
  }));
});
