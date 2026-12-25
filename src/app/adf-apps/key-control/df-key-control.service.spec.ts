import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NEVER, of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { APP_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { ownCalls } from 'src/app/shared/live/own-calls';
import { DfKeyControlService } from './df-key-control.service';

const key = { id: 4, name: 'Dashboard', apiKey: 'abc' };

describe('DfKeyControlService', () => {
  const patch = jest.fn();
  const open = jest.fn();
  const all = jest.fn();
  let service: DfKeyControlService;

  beforeEach(() => {
    [patch, open, all].forEach(mock => mock.mockReset());
    patch.mockReturnValue(of({ id: 4 }));
    all.mockReturnValue(of([{ keyId: 4, calls: 7 }]));
    TestBed.configureTestingModule({
      providers: [
        { provide: APP_SERVICE_TOKEN, useValue: { patch } },
        { provide: MatDialog, useValue: { open } },
        { provide: DfCallersService, useValue: { all } },
      ],
    });
    service = TestBed.inject(DfKeyControlService);
  });
  const answer = (yes?: true) =>
    open.mockReturnValue({ afterClosed: () => of(yes) });

  it('stops after a yes, with the calls of the key in the question', () => {
    answer(true);
    const done = jest.fn();
    service.stop(key).subscribe(done);
    expect(open.mock.calls[0][1].data).toMatchObject({
      name: 'Dashboard',
      ownKey: false,
      caller: { calls: 7 },
    });
    expect(patch).toHaveBeenCalledWith(
      4,
      { isActive: false },
      { snackbarSuccess: 'apps.stop.stopped' }
    );
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('does nothing after a no', () => {
    answer();
    service.stop(key).subscribe();
    expect(patch).not.toHaveBeenCalled();
  });

  it('asks without the calls when they take too long', () => {
    jest.useFakeTimers();
    all.mockReturnValue(NEVER);
    answer();
    service.stop(key).subscribe();
    jest.advanceTimersByTime(2000);
    expect(open.mock.calls[0][1].data.caller).toBeUndefined();
    jest.useRealTimers();
  });

  it('starts without a question', () => {
    service.start(key).subscribe();
    expect(open).not.toHaveBeenCalled();
    expect(patch.mock.calls[0][1]).toEqual({ isActive: true });
  });

  it('calls with the key alone and notes it as a call of its own', async () => {
    const fetched = jest.fn().mockResolvedValue({ status: 403 });
    const before = globalThis.fetch;
    globalThis.fetch = fetched;
    expect(await service.call(key, null)).toBe(403);
    expect(fetched).toHaveBeenCalledWith(
      '/api/v2/api_docs',
      expect.objectContaining({
        headers: { 'X-DreamFactory-API-Key': 'abc' },
        credentials: 'omit',
      })
    );
    expect(ownCalls(4).refusedAt).not.toBeNull();
    fetched.mockRejectedValue(new Error('offline'));
    expect(await service.call(key, null)).toBeNull();
    globalThis.fetch = before;
  });
});
