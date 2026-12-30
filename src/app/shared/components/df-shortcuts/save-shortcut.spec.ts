import { saveFormInView } from './save-shortcut';

const button = (id: string, type = 'submit') =>
  `<button id="${id}" type="${type}" class="mat-mdc-unelevated-button"></button>`;
const form = (id: string, state: string, rest = '') =>
  `<form class="${state}"><input id="in-${id}">${rest}
   <div class="df-actions">${button(id)}<button id="cancel-${id}"></button></div></form>`;

describe('saveFormInView', () => {
  let pressed: string[];
  const show = (html: string) => {
    document.body.innerHTML = html;
    pressed = [];
    document.body.querySelectorAll('button').forEach(each =>
      each.addEventListener('click', event => {
        event.preventDefault();
        pressed.push(each.id);
      })
    );
  };
  afterEach(() => (document.body.innerHTML = ''));

  it('presses save of the form that changed', () => {
    show(`<main>${form('a', 'ng-pristine')}${form('b', 'ng-dirty')}</main>`);
    expect(saveFormInView()).toBe('saved');
    expect(pressed).toEqual(['b']);
  });

  it('prefers the form being typed in', () => {
    show(`<main>${form('a', 'ng-dirty')}${form('b', 'ng-dirty')}</main>`);
    document.getElementById('in-b')?.focus();
    saveFormInView();
    expect(pressed).toEqual(['b']);
  });

  it('saves nothing when nothing changed', () => {
    show(`<main>${form('a', 'ng-pristine')}</main>`);
    expect(saveFormInView()).toBe('unchanged');
    expect(pressed).toEqual([]);
  });

  it('presses a save bar without a form', () => {
    show(`<main><div class="df-actions">${button('a', 'button')}</div></main>`);
    expect(saveFormInView()).toBe('saved');
  });

  it('leaves pages without a form to the browser', () => {
    show('<main><button class="mat-mdc-unelevated-button">x</button></main>');
    expect(saveFormInView()).toBe('none');
  });

  it('never answers the question of a dialog, nor saves behind it', () => {
    show(
      `<main>${form('a', 'ng-dirty')}</main>
       <mat-dialog-container>${button('delete', 'button')}</mat-dialog-container>`
    );
    expect(saveFormInView()).toBe('none');
    expect(pressed).toEqual([]);
  });

  it('does not send a trial request', () => {
    show(
      `<main><df-try-it><form class="ng-dirty">${button('send')}</form></df-try-it></main>`
    );
    expect(saveFormInView()).toBe('none');
  });
});
