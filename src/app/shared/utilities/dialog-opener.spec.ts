import { dialogOpener } from './dialog-opener';

describe('dialogOpener', () => {
  afterEach(() => (document.body.innerHTML = ''));

  it('is the button of the menu that is open', () => {
    document.body.innerHTML = `
      <button aria-haspopup="menu" aria-expanded="false"></button>
      <button aria-haspopup="menu" aria-expanded="true" id="open"></button>`;
    expect(dialogOpener()).toBe(document.getElementById('open'));
  });

  it('is whatever had the focus when no menu is open', () => {
    expect(dialogOpener()).toBe(true);
  });
});
