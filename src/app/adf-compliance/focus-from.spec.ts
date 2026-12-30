import { focusFrom } from './focus-from';

describe('focusFrom', () => {
  const add = (html: string) => {
    document.body.innerHTML = html;
    return document.querySelector<HTMLElement>('[tabindex]') as HTMLElement;
  };

  it('takes a focus that nothing else has', async () => {
    const heading = add('<h2 tabindex="-1">A</h2>');
    focusFrom(heading);
    await Promise.resolve();
    expect(document.activeElement).toBe(heading);
  });

  it('takes it over from the line that waits', async () => {
    add('<p role="status" tabindex="-1">C</p><h2 tabindex="-1">A</h2>').focus();
    const heading = document.querySelector('h2') as HTMLElement;
    focusFrom(heading);
    await Promise.resolve();
    expect(document.activeElement).toBe(heading);
  });

  it('leaves it with a control that somebody went to', async () => {
    const heading = add('<button>B</button><h2 tabindex="-1">A</h2>');
    const button = document.querySelector('button') as HTMLButtonElement;
    button.focus();
    focusFrom(heading);
    await Promise.resolve();
    expect(document.activeElement).toBe(button);
  });
});
