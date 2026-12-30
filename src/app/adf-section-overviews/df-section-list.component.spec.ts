import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { DfSectionListComponent } from './df-section-list.component';

describe('DfSectionListComponent', () => {
  let fixture: ComponentFixture<DfSectionListComponent>;

  const show = (title?: string, meta?: string) => {
    fixture.componentRef.setInput('groups', [
      { title, cards: [{ title: 'Database', route: '/database', meta }] },
    ]);
    fixture.detectChanges();
  };
  const row = () => fixture.nativeElement.querySelector('.section-card');

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DfSectionListComponent, RouterTestingModule],
    });
    fixture = TestBed.createComponent(DfSectionListComponent);
  });

  it('keeps a row in place when the title and the count arrive', () => {
    show();
    const first = row();
    show('By type', '4');

    expect(row()).toBe(first);
    expect(first.textContent).toContain('4');
    expect(fixture.nativeElement.querySelector('h2').textContent).toBe(
      'By type'
    );
  });
});
