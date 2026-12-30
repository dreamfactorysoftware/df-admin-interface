import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AlertType, DfAlertComponent } from './df-alert.component';
import { createTestBedConfig } from '../../utilities/testbed-config';

describe('DfAlertComponent', () => {
  let component: DfAlertComponent;
  let fixture: ComponentFixture<DfAlertComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(DfAlertComponent, [], {})
    );
    fixture = TestBed.createComponent(DfAlertComponent);
    component = fixture.componentInstance;
    component.showAlert = true;
    el = fixture.nativeElement;
  });

  it('shows nothing until showAlert is set', () => {
    component.showAlert = false;
    fixture.detectChanges();
    expect(el.querySelector('.alert-container')).toBeNull();
  });

  it.each<[AlertType, string | undefined, string]>([
    ['success', undefined, 'status'],
    ['info', undefined, 'status'],
    ['warning', 'df-square un', 'alert'],
    ['error', 'df-square no', 'alert'],
  ])('%s sets the mark and the role', (type, mark, role) => {
    component.alertType = type;
    fixture.detectChanges();
    expect(el.querySelector('.df-square')?.className).toBe(mark);
    expect(el.querySelector('.alert-message')?.getAttribute('role')).toBe(role);
  });

  it('emits alertClosed when dismissed', () => {
    const spy = jest.spyOn(component.alertClosed, 'emit');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.dismiss-alert')?.click();
    expect(spy).toHaveBeenCalled();
  });
});
