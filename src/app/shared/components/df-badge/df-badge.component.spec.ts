import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfBadgeComponent } from './df-badge.component';

describe('DfBadgeComponent', () => {
  let component: DfBadgeComponent;
  let fixture: ComponentFixture<DfBadgeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DfBadgeComponent],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(DfBadgeComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('maps the variant to a modifier class', () => {
    component.variant = 'success';
    expect(component.variantClass).toBe('df-badge--success');
  });

  const host = (): HTMLElement => fixture.nativeElement;
  const mark = () => host().querySelector('.df-square')?.className;

  it('marks a state behind its word and leaves a plain label plain', () => {
    fixture.componentRef.setInput('label', 'Broken');
    fixture.componentRef.setInput('variant', 'danger');
    fixture.detectChanges();
    expect(host().querySelector('.df-badge__label')?.textContent).toContain(
      'Broken'
    );
    expect(mark()).toBe('df-square no');
    fixture.componentRef.setInput('variant', 'warning');
    fixture.detectChanges();
    expect(mark()).toBe('df-square un');
    fixture.componentRef.setInput('variant', 'success');
    fixture.detectChanges();
    expect(mark()).toBe('df-square on');
    fixture.componentRef.setInput('variant', 'ai');
    fixture.detectChanges();
    expect(mark()).toBeUndefined();
    expect(host().querySelector('.port')).toBeNull();
  });

  it('shows the two lamps for a connection only', () => {
    fixture.componentRef.setInput('variant', 'danger');
    fixture.componentRef.setInput('connection', true);
    fixture.detectChanges();
    expect(host().querySelector('.port')?.getAttribute('data-st')).toBe('open');
    expect(mark()).toBeUndefined();
  });

  it('has no mark when dot is false', () => {
    fixture.componentRef.setInput('variant', 'danger');
    fixture.componentRef.setInput('dot', false);
    fixture.detectChanges();
    expect(mark()).toBeUndefined();
  });
});
