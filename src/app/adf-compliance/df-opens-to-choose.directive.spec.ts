import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { DfOpensToChooseDirective } from './df-opens-to-choose.directive';

@Component({
  standalone: true,
  imports: [MatSelectModule, DfOpensToChooseDirective],
  template: `<mat-form-field dfOpensToChoose>
    <mat-select [value]="value" (valueChange)="value = $event">
      <mat-option value="a">A</mat-option>
      <mat-option value="b">B</mat-option>
      <mat-option value="c">C</mat-option>
    </mat-select>
  </mat-form-field>`,
})
class HostComponent {
  value = 'a';
}

describe('DfOpensToChooseDirective', () => {
  function create() {
    TestBed.configureTestingModule({
      imports: [HostComponent, NoopAnimationsModule],
    });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const found = fixture.debugElement.query(By.directive(MatSelect));
    const press = (key: string, keyCode: number) => {
      const event = new KeyboardEvent('keydown', {
        key,
        keyCode,
        bubbles: true,
        cancelable: true,
      } as KeyboardEventInit);
      found.nativeElement.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    return {
      host: fixture.componentInstance,
      select: found.componentInstance as MatSelect,
      press,
    };
  }

  it('leaves the keys that scroll to the page', () => {
    const { host, select, press } = create();
    for (const [key, code] of [
      ['PageDown', 34],
      ['PageUp', 33],
      ['End', 35],
      ['Home', 36],
    ] as const) {
      expect(press(key, code).defaultPrevented).toBe(false);
      expect(select.panelOpen).toBe(false);
      expect(host.value).toBe('a');
    }
  });

  it('opens the list for an arrow or a letter, and changes nothing yet', () => {
    const { host, select, press } = create();
    press('ArrowDown', 40);
    expect(select.panelOpen).toBe(true);
    expect(host.value).toBe('a');
    select.close();
    press('c', 67);
    expect(select.panelOpen).toBe(true);
    expect(host.value).toBe('a');
  });
});
