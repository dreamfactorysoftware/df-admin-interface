import { layOut } from './print-paper';

describe('A sheet of paper', () => {
  it('prints a copy with what was typed, and goes again', () => {
    document.body.classList.add('dark-theme');
    const title = document.title;
    const part = document.createElement('article');
    part.innerHTML = `
      <p data-if-filled>For<input value=""></p>
      <p data-if-filled>On<input value="2027-01-11" data-print="January 11"></p>
      <button>Press</button><p class="screen-only">Screen</p><h1>Rules</h1>`;
    document.body.append(part);
    const undo = layOut(part, 'Rules of today');
    const copy = document.querySelector<HTMLElement>('.df-paper-copy');
    expect(copy?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'On January 11 Rules'
    );
    expect(document.body.classList.contains('dark-theme')).toBe(false);
    expect(document.title).toBe('Rules of today');
    undo();
    expect(document.querySelector('.df-paper-copy')).toBeNull();
    expect(document.body.classList.contains('dark-theme')).toBe(true);
    expect(document.title).toBe(title);
    expect(part.querySelectorAll('input')).toHaveLength(2);
    part.remove();
    document.body.classList.remove('dark-theme');
  });
});
