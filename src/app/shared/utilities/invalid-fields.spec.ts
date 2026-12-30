import { focusFirstInvalid, focusInvalidOnSubmit } from './invalid-fields';

/** jsdom lays nothing out, so only what is marked hidden has no box. */
function page(html: string): HTMLElement {
  document.body.innerHTML = html;
  document.querySelectorAll<HTMLElement>('*').forEach(el => {
    el.getClientRects = () =>
      (el.closest('[hidden]') ? [] : [{}]) as unknown as DOMRectList;
  });
  return document.body;
}

describe('focusFirstInvalid', () => {
  it('goes to the field, not to the group or the form field around it', () => {
    focusFirstInvalid(
      page(`<form class="ng-invalid">
        <input id="ok" class="ng-valid" />
        <div class="ng-invalid"><button></button>
          <input id="name" class="ng-invalid" /></div>
        <input id="later" class="ng-invalid" /></form>`)
    );
    expect(document.activeElement?.id).toBe('name');
  });

  it('skips what is not on screen and accepts aria-invalid', () => {
    focusFirstInvalid(
      page(`<div hidden><input class="ng-invalid" /></div>
        <div role="combobox" id="pick" tabindex="0" aria-invalid="true"></div>`)
    );
    expect(document.activeElement?.id).toBe('pick');
  });

  it('goes to the first control of a group that is invalid as a whole', () => {
    focusFirstInvalid(
      page(`<div class="ng-invalid"><input type="radio" id="first" />
        <input type="radio" /></div>`)
    );
    expect(document.activeElement?.id).toBe('first');
  });

  it('prefers a wrong field to a group whose first control is fine', () => {
    focusFirstInvalid(
      page(`<div class="ng-invalid"><input id="service" class="ng-valid" /></div>
        <div class="ng-invalid"><input id="field" class="ng-invalid" /></div>`)
    );
    expect(document.activeElement?.id).toBe('field');
  });

  it('keeps the field while a form button is pressed', () => {
    focusInvalidOnSubmit(document);
    const body = page(`<form><button id="save"><i></i></button>
      <button id="more" type="button"></button></form>`);
    const press = (selector: string) =>
      body
        .querySelector(selector)
        ?.dispatchEvent(
          new MouseEvent('mousedown', { bubbles: true, cancelable: true })
        );
    // false: the browser does not move the focus.
    expect(press('#save i')).toBe(false);
    expect(press('#more')).toBe(true);
  });

  it('runs after a submit, and leaves a valid form alone', () => {
    jest.useFakeTimers();
    focusInvalidOnSubmit(document);
    const body = page(`<form><input id="name" class="ng-invalid" /></form>`);
    const submit = () => {
      body
        .querySelector('form')
        ?.dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true })
        );
      jest.runAllTimers();
    };
    submit();
    expect(document.activeElement?.id).toBe('name');

    const name = document.getElementById('name') as HTMLElement;
    name.blur();
    name.className = 'ng-valid';
    submit();
    expect(document.activeElement).toBe(document.body);
    jest.useRealTimers();
  });
});
