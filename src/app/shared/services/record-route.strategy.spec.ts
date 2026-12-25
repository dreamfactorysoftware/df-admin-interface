import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouteReuseStrategy, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { RecordRouteStrategy } from './record-route.strategy';

let opened = 0;
@Component({ standalone: true, template: '' })
class PageComponent {
  constructor() {
    opened++;
  }
}

describe('RecordRouteStrategy', () => {
  let harness: RouterTestingHarness;
  beforeEach(async () => {
    opened = 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'roles/:id', component: PageComponent },
          {
            path: 'chat/:id',
            component: PageComponent,
            data: { followsAddress: true },
          },
        ]),
        { provide: RouteReuseStrategy, useClass: RecordRouteStrategy },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it('opens a new page for another record', async () => {
    await harness.navigateByUrl('/roles/1');
    await harness.navigateByUrl('/roles/2');
    expect(opened).toBe(2);
  });

  it('keeps the page when only the query changes', async () => {
    await harness.navigateByUrl('/roles/1');
    await harness.navigateByUrl('/roles/1?tab=access');
    expect(opened).toBe(1);
  });

  it('keeps a page that follows its address', async () => {
    await harness.navigateByUrl('/chat/1');
    await harness.navigateByUrl('/chat/2');
    expect(opened).toBe(1);
  });
});
