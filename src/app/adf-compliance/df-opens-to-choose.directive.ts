import {
  ContentChild,
  Directive,
  ElementRef,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import { MatSelect } from '@angular/material/select';

const SCROLLS = ['PageUp', 'PageDown', 'Home', 'End'];
const CHOOSES = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

/**
 * A select whose value changes the whole page: while its list is closed no key
 * changes the value. The keys that scroll do scroll, the arrows and letters
 * open the list.
 */
@Directive({ selector: 'mat-form-field[dfOpensToChoose]', standalone: true })
export class DfOpensToChooseDirective implements OnInit, OnDestroy {
  @ContentChild(MatSelect) select?: MatSelect;
  private host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  // On its way in, before the select sees it.
  ngOnInit(): void {
    this.host.addEventListener('keydown', this.onKey, true);
  }

  ngOnDestroy(): void {
    this.host.removeEventListener('keydown', this.onKey, true);
  }

  private onKey = (event: KeyboardEvent): void => {
    const { select } = this;
    const { key, ctrlKey, metaKey, altKey } = event;
    if (!select || select.panelOpen || ctrlKey || metaKey || altKey) return;
    if (SCROLLS.includes(key)) return event.stopPropagation();
    if (!CHOOSES.includes(key) && !/^[^\s]$/u.test(key)) return;
    event.stopPropagation();
    event.preventDefault();
    select.open();
  };
}
