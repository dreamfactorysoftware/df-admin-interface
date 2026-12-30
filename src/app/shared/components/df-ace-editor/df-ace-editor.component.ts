import * as ace from 'ace-builds';
import { FocusMonitor } from '@angular/cdk/a11y';
import { NgIf } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  forwardRef,
  inject,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { AceEditorMode } from '../../types/scripts';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';

@Component({
  selector: 'df-ace-editor',
  templateUrl: './df-ace-editor.component.html',
  styleUrls: ['./df-ace-editor.component.scss'],
  standalone: true,
  imports: [NgIf, TranslocoPipe],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DfAceEditorComponent),
      multi: true,
    },
  ],
})
export class DfAceEditorComponent
  implements AfterViewInit, OnChanges, OnDestroy, ControlValueAccessor
{
  @Input() mode: AceEditorMode = AceEditorMode.TEXT;
  @Input() readonly = false;
  /** Break long lines instead of scrolling sideways. */
  @Input() wrap = false;
  @Input() value: string;
  @Output() valueChange = new EventEmitter<string>();

  @ViewChild('editor') elementRef: ElementRef<HTMLElement>;

  private editor: ace.Ace.Editor;
  private suppressChange = false;
  /** Escape was the last key, so Tab goes to the next control. */
  private leaving = false;

  onChange: (value: string) => void;
  onTouched: () => void;
  private transloco = inject(TranslocoService);
  private focusMonitor = inject(FocusMonitor);

  ngAfterViewInit(): void {
    this.init(this.elementRef, this.mode);
    this.letTabOut(this.elementRef.nativeElement);
  }

  /** Tab indents, so Escape gives it back to the page for the next press. It
   *  listens ahead of Ace, which takes every Tab it sees. */
  private letTabOut(element: HTMLElement): void {
    element.addEventListener(
      'keydown',
      event => {
        if (event.key === 'Tab' && this.leaving) event.stopPropagation();
        else if (event.key !== 'Shift') this.leaving = event.key === 'Escape';
      },
      true
    );
    for (const type of ['mousedown', 'focusout']) {
      element.addEventListener(type, () => (this.leaving = false));
    }
    // Marks the element while the keyboard has brought the focus here.
    this.focusMonitor.monitor(element, true);
  }

  writeValue(value: string): void {
    this.value = value;
    if (this.editor) {
      // Suppress onChange during programmatic setValue to prevent feedback
      // loops with reactive forms. Use -1 to move cursor to start without
      // selecting all text.
      this.suppressChange = true;
      this.editor.setValue(value, -1);
      this.suppressChange = false;
    }
  }

  init(
    elementRef: ElementRef<HTMLElement>,
    mode: AceEditorMode = AceEditorMode.TEXT
  ): void {
    // Resolve relative to the document base href so it works regardless of
    // where the app is mounted (e.g. /dreamfactory/dist/ in production).
    const base = document.querySelector('base')?.getAttribute('href') || '/';
    ace.config.set('basePath', `${base}assets/ace-builds`);
    this.suppressChange = true;
    this.editor = ace.edit(elementRef.nativeElement, {
      mode: `ace/mode/${this.getMode(mode)}`,
      value: this.value,
      fontSize: 12,
      showPrintMargin: false,
      showGutter: true,
      highlightActiveLine: true,
      tabSize: 2,
      readOnly: this.readonly,
      wrap: this.wrap,
      maxLines: 50,
      textInputAriaLabel: this.label(),
    });
    this.suppressChange = false;
    // Without this the name is only there after the cursor has moved.
    this.editor.textInput.setAriaOptions({ setLabel: true });
    // The browser would stop at a bar that scrolls; the arrow keys do it here.
    elementRef.nativeElement
      .querySelectorAll<HTMLElement>('.ace_scrollbar')
      .forEach(bar => (bar.tabIndex = -1));
    this.editor.renderer.attachToShadowRoot();
    this.editor.addEventListener('change', () => {
      if (this.suppressChange) return;
      this.valueChange.emit(this.editor.getValue());
      if (this.onChange) {
        this.onChange(this.editor.getValue());
      }
      if (this.onTouched) {
        this.onTouched();
      }
    });
  }

  /** A read-only editor lets Tab pass, so there is nothing to explain. */
  private label(): string {
    return ['codeEditor', ...(this.readonly ? [] : ['codeEditorLeave'])]
      .map(key => this.transloco.translate(key))
      .join('. ');
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.editor) return;
    if (changes['mode']) {
      this.editor.session.setMode(
        `ace/mode/${this.getMode(changes['mode'].currentValue)}`
      );
    }
    if (changes['value']) {
      this.setValue(changes['value'].currentValue);
    }
    if (changes['readonly']) {
      this.editor.setReadOnly(this.readonly);
    }
    if (changes['wrap']) {
      this.editor.session.setUseWrapMode(this.wrap);
    }
  }

  setValue(value: string): void {
    // -1 keeps the cursor at the start instead of select-all on programmatic
    // updates (live-updating views re-set value on a timer).
    this.suppressChange = true;
    this.editor.setValue(value, -1);
    this.suppressChange = false;
  }

  /** Scroll the view to the last line (tail -f behavior for log views). */
  scrollToBottom(): void {
    if (!this.editor) return;
    const lastLine = this.editor.session.getLength();
    this.editor.scrollToLine(lastLine, false, false, () => undefined);
  }

  /** Insert text at the current cursor position */
  insertAtCursor(text: string): void {
    if (this.editor) {
      this.editor.insert(text);
      this.editor.focus();
    }
  }

  ngOnDestroy(): void {
    this.focusMonitor.stopMonitoring(this.elementRef);
    if (this.editor) this.editor.destroy();
  }

  getMode(mode: string) {
    if (mode === 'nodejs') {
      return AceEditorMode.JAVASCRIPT;
    }
    // Python3 now has its own mode, so we don't need to map it to Python anymore
    return mode;
  }
}
