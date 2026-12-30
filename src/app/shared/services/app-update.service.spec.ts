import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { AppUpdateService, bundleId } from './app-update.service';

const page = (hash: string) =>
  `<link href="styles.${hash}.css"><script src="main.${hash}.js"></script>`;

describe('AppUpdateService', () => {
  let events: Subject<unknown>;
  const dialog = { openDialogs: [] as unknown[] };
  let service: AppUpdateService;
  let reload: jest.SpyInstance;
  let now: number;

  beforeEach(() => {
    now = 1_000_000;
    sessionStorage.clear();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(page('aaa111')),
    });
    events = new Subject();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    document.head.innerHTML = page('aaa111');
    configure();
  });
  const configure = () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { events } },
        { provide: MatDialog, useValue: dialog },
      ],
    });
    service = TestBed.inject(AppUpdateService);
    reload = jest
      .spyOn(service as unknown as { reload(): void }, 'reload')
      .mockImplementation(() => undefined);
  };
  const settled = () => new Promise(resolve => setTimeout(resolve));
  const start = async () => {
    service.start();
    await settled();
  };
  afterEach(() => {
    jest.restoreAllMocks();
    document.head.innerHTML = '';
    dialog.openDialogs = [];
  });

  const installed = (html: string) => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, text: () => Promise.resolve(html) });
  };
  const navigate = () => events.next(new NavigationEnd(1, '/a', '/a'));

  it('reads the bundle names from a page', () => {
    expect(bundleId(page('aaa111'))).toBe('main.aaa111.js,styles.aaa111.css');
    expect(bundleId('<script src="main.js"></script>')).toBe('');
  });

  it('replaces a page the browser opened from its cache, once', async () => {
    installed(page('bbb222'));
    await start();
    expect(reload).toHaveBeenCalledTimes(1);
    TestBed.resetTestingModule();
    configure();
    await start();
    expect(reload).not.toHaveBeenCalled();
  });

  it('loads a newer interface on the next page change', async () => {
    await start();
    installed(page('bbb222'));
    now += 10 * 60 * 1000;
    await service.check();
    expect(reload).not.toHaveBeenCalled();
    dialog.openDialogs = [{}];
    navigate();
    expect(reload).not.toHaveBeenCalled();
    dialog.openDialogs = [];
    navigate();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('stays put when the interface is unchanged or the server is away', async () => {
    await start();
    installed(page('aaa111'));
    now += 10 * 60 * 1000;
    await service.check();
    navigate();
    global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    now += 10 * 60 * 1000;
    await service.check();
    navigate();
    expect(reload).not.toHaveBeenCalled();
  });
});
