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

  it.each<[AlertType, string, string]>([
    ['success', 'ok', 'status'],
    ['info', 'idle', 'status'],
    ['warning', 'warn', 'alert'],
    ['error', 'open', 'alert'],
  ])('%s sets the light and the role', (type, light, role) => {
    component.alertType = type;
    fixture.detectChanges();
    expect(el.querySelector('.port')?.getAttribute('data-st')).toBe(light);
    expect(el.querySelector('.alert-message')?.getAttribute('role')).toBe(role);
  });

  it('emits alertClosed when dismissed', () => {
    const spy = jest.spyOn(component.alertClosed, 'emit');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.dismiss-alert')?.click();
    expect(spy).toHaveBeenCalled();
  });
});
