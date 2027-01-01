# The design system: how to use it

For everybody who writes or reviews a page. It says where things are and what to take. The values themselves stand in the code, so this page cannot fall behind them.

Two ideas carry it:

1. **A page is a ledger, not a stack of cards.** Entries are parted by lines. A frame stands only around something one can press, type into or take away.
2. **One look, one meaning.** A sign that was learned on one page means the same on every other.

## Where it is

| File                                 | Holds                                                                                                                                                    |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/styles/_tokens.scss`            | every value: distances, lines, heights, widths, letters, colours                                                                                         |
| `src/styles/_screens.scss`           | the screens as mixins: `phone`, `narrow`, `touch`, `beside`, `small-window`, `roomy`, and `phone-part`, `narrow-part` for a part that asks its container |
| `src/styles/_base.scss`              | the classes a page uses                                                                                                                                  |
| `src/styles/_material-shape.scss`    | how Angular Material looks here; a page never styles Material itself                                                                                     |
| `src/styles/_drawings.scss`          | the small arrows                                                                                                                                         |
| `src/app/shared/constants/dialog.ts` | `DF_DIALOG.small`, `.middle`, `.large`, `DF_SHEET`, `DF_FULL`                                                                                            |
| `src/app/shared/components/`         | parts: table, fold, copy, confirm, badge, field info, header                                                                                             |

## Take away first

Before you add a line, a word or a button: does somebody do something wrong without it? If not, leave it out. No fact twice on one screen.

## Distances

Ask what the space stands between, not how large it should be.

| Token              | Between                                              |
| ------------------ | ---------------------------------------------------- |
| `--df-gap-word`    | label and field, name and note                       |
| `--df-gap-control` | framed controls side by side                         |
| `--df-inset`       | text and the edge of its control                     |
| `--df-gap-item`    | columns, fields, words to press, heading and content |
| `--df-gap-block`   | title and page, form and its buttons                 |
| `--df-gap-section` | sections                                             |
| `--df-page-edge`   | window and page                                      |

The space inside a group is at most half of the space around it.

## Which part

| You need                                           | Take                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------ |
| the next press, one per view                       | `<button mat-flat-button color="primary">`                                     |
| another press for the page                         | `<button mat-stroked-button>`                                                  |
| a press in a row or a sentence                     | `<button class="act">`                                                         |
| a name that opens its page                         | `<a class="df-link">`                                                          |
| more than two presses in a line                    | the three-dot menu, delete last with `.df-menu-last`                           |
| a form                                             | `.df-form`, two fields beside each other in `.df-form-row`, then `.df-actions` |
| a field with its button beside it                  | `.df-field-row`                                                                |
| a field without Material                           | `<label class="df-field">`, or `.df-input` alone                               |
| a search field, a select in a toolbar              | `.df-search`, `mat-select.df-select`                                           |
| rows, a plain table                                | `.df-list`, `.df-table`; lists of records use `df-manage-table`                |
| something that opens in its place                  | `df-disclosure`                                                                |
| a sentence on the state of the page, an empty page | `.df-lead`                                                                     |
| a name of a table, column, role or file            | `.df-name`: letters that cannot be mistaken for each other                     |
| a request, a path, code                            | `.df-code`                                                                     |
| to copy                                            | `df-copy`                                                                      |
| to ask before something ends                       | `DfConfirmDialogComponent`                                                     |

A switch counts at once. What waits for Save is a checkbox.

## States

A state is its word with a square behind it: `<i class="df-square on" aria-hidden="true"></i>`.

- `on`, green: it was really tried and works.
- `no`, orange: broken or refused.
- `un`, empty: still to do.

What is as it should be has no mark. The two lamps, `.port`, show a real connection and nothing else.

## Words and drawings

A button is a verb and a thing: "Create role". The same act has the same word on every page, and the keys for it are in `src/assets/i18n/en.json`: `edit`, `delete`, `copy`, `readAgain`, `errors.tryAgain`, `cancel`, `keepIt`. No "OK", no "Confirm".

There are six drawings: search, close, check, expand_more, chevron_right, more_vert. Everything else is a word. A drawing that is pressed has an `aria-label` that names the thing: "Delete Claims analyst".

The mark of a product is not a drawing. `<df-product-mark>` stands only beside the name of a database, while it is chosen or connected: in one colour, hidden from screen readers, and never pressed by itself. Where the marks come from: [product-marks.md](product-marks.md).

A button that is not ready stays pressable (`aria-disabled`, not `disabled`). Pressed, it says what is missing and puts the focus there.

## The check

```
npm run lint:design
```

It runs with `npm run lint` and in the workflow, and refuses a written distance, line, corner, height, letter size, screen width, an unknown `--df-` token and a seventh drawing. It says which file, which line and what to take instead.

Where a value is right although it is no token, say why on the line or directly above it, in three words or more:

```scss
/* design: the arrow is a drawing */
width: 7px;
```

`node scripts/design/check.mjs --exceptions` lists them all. Before you write one: if a second page needs the same, a token or a class is missing. Add it to `src/styles/` and to this page.

The check does not see whether you took the right token. For that, look at the page.

## Before you call it done

Look at the page, do not only read the code:

- light and dark; 1440, 930 and 390 px wide
- empty, filled, with a field wrong, with its dialog open
- with the keyboard alone: every press can be reached, and its name says what it does to what
- cover the pointer: can you still point at everything that can be pressed?
