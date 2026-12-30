import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfAlertChannelsService } from 'src/app/adf-alerts/df-alert-channels.service';
import { DfMailServiceNoteComponent } from './df-mail-service-note.component';

describe('DfMailServiceNoteComponent', () => {
  const says = (found: unknown) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [
        DfMailServiceNoteComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        {
          provide: DfAlertChannelsService,
          useValue: { forKeys: () => of(found) },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfMailServiceNoteComponent);
    fixture.componentRef.setInput('serviceId', 8);
    fixture.detectChanges();
    return !!fixture.nativeElement.querySelector(
      '[data-testid="mail-service-alerts"]'
    );
  };

  it('speaks up only on the service that sends the alerts', () => {
    const channels = [{ type: 'email' }];
    expect(says({ channels, mail: { service_id: 8 } })).toBe(true);
    expect(says({ channels, mail: { service_id: 9 } })).toBe(false);
    // Nothing goes out by mail.
    expect(says({ channels: [], mail: { service_id: 8 } })).toBe(false);
    // An older server.
    expect(says(null)).toBe(false);
  });
});
