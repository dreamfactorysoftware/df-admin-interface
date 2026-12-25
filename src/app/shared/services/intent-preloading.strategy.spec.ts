import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Routes, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, take } from 'rxjs';
import {
  IntentPreloadingStrategy,
  matchRoutes,
} from './intent-preloading.strategy';

const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'home' },
  {
    path: 'apis',
    children: [
      { path: '', children: [] },
      { path: 'create', children: [] },
      { path: ':id', children: [] },
    ],
  },
  { path: '**', children: [] },
];

describe('IntentPreloadingStrategy', () => {
  const paths = (url: string) =>
    matchRoutes(routes, url.split('/')).map(route => route.path);

  it('finds the routes a URL passes through', () => {
    expect(paths('apis')).toEqual(['apis', '']);
    expect(paths('apis/create')).toEqual(['apis', 'create']);
    expect(paths('apis/12')).toEqual(['apis', ':id']);
    expect(paths('nowhere')).toEqual([]);
  });

  it('loads a page once, and again after a failure', async () => {
    const strategy = TestBed.inject(IntentPreloadingStrategy);
    const loadComponent = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(class {});
    const router = { config: [{ path: 'keys', loadComponent }] };
    const intent = () => strategy.intent(router as unknown as Router, '/keys');
    intent();
    await new Promise(done => setTimeout(done));
    intent();
    intent();
    expect(loadComponent).toHaveBeenCalledTimes(2);
  });

  it('shows the page when its code arrives while the resolver runs', async () => {
    @Component({ standalone: true, template: 'the page' })
    class PageComponent {}
    let codeArrived!: (page: typeof PageComponent) => void;
    const code = new Promise<typeof PageComponent>(r => (codeArrived = r));
    const data = new Subject<string>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'page',
            loadComponent: () => code,
            resolve: { data: () => data.pipe(take(1)) },
          },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    TestBed.inject(IntentPreloadingStrategy).intent(
      TestBed.inject(Router),
      '/page'
    );
    const opened = harness.navigateByUrl('/page');
    codeArrived(PageComponent);
    await new Promise(done => setTimeout(done));
    data.next('ready');
    await opened;
    expect(harness.routeNativeElement?.textContent).toBe('the page');
  });
});
