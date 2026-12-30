import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { DfApiBuilderPreviewComponent } from './df-api-builder-preview.component';

describe('DfApiBuilderPreviewComponent', () => {
  let fixture: ComponentFixture<DfApiBuilderPreviewComponent>;
  let component: DfApiBuilderPreviewComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DfApiBuilderPreviewComponent, NoopAnimationsModule],
    });
    fixture = TestBed.createComponent(DfApiBuilderPreviewComponent);
    component = fixture.componentInstance;
  });

  it('shows the route, the result and the steps behind it', () => {
    component.routeLabel = 'GET /people';
    component.canPreview = true;
    component.previewResult = '{ "full_name": "Ada" }';
    component.previewStale = true;
    component.trace = [
      { key: 'people', method: 'GET', ok: false, error: 'No such table' },
    ];
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('GET /people');
    expect(fixture.nativeElement.querySelector('pre').textContent).toBe(
      '{ "full_name": "Ada" }'
    );
    expect(text).toContain('The endpoint changed since this result.');
    expect(text).toContain('No such table');
  });

  it('emits a preview request from the primary preview action', () => {
    const requested = jest.fn();
    component.canPreview = true;
    component.previewRequested.subscribe(requested);
    fixture.detectChanges();

    fixture.debugElement
      .query(By.css('.preview-heading button'))
      .nativeElement.click();

    expect(requested).toHaveBeenCalledTimes(1);
  });
});
