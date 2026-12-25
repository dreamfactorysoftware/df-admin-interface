import { waitForServer } from './wait-for-server';

describe('waitForServer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML =
      '<div id="boot-wait" hidden><button id="boot-retry"></button></div>';
  });
  afterEach(() => jest.useRealTimers());

  it('says that it waits, and goes on after a few seconds', () => {
    const again = jest.fn();
    waitForServer(document).subscribe(again);
    expect(document.getElementById('boot-wait')?.hidden).toBe(false);
    expect(again).not.toHaveBeenCalled();
    jest.advanceTimersByTime(3000);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('goes on at once on Retry, and only once', () => {
    const again = jest.fn();
    waitForServer(document).subscribe(again);
    document.getElementById('boot-retry')?.click();
    jest.advanceTimersByTime(3000);
    expect(again).toHaveBeenCalledTimes(1);
  });
});
