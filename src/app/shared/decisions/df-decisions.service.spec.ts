import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DfUserDataService } from '../services/df-user-data.service';
import { DfDecisionsService } from './df-decisions.service';

describe('DfDecisionsService', () => {
  let http: HttpTestingController;
  let decisions: DfDecisionsService;
  const custom = (method: string) =>
    http.expectOne(
      r => r.url.endsWith('/system/custom') && r.method === method
    );

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        {
          provide: DfUserDataService,
          useValue: { userData: { id: 1, name: 'Dora' } },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    decisions = TestBed.inject(DfDecisionsService);
  });
  afterEach(() => localStorage.clear());

  it('puts a decision on top of what others decided meanwhile', () => {
    decisions.noteUnlimited({ id: 7, name: 'App' }, true);
    expect(decisions.decided().unlimited).toHaveLength(1);
    const theirs = { who: 'key:8', name: 'Web', by: 2, byName: 'Paula' };
    custom('GET').flush({
      resource: [
        { name: 'ui_decisions', value: { opened: [], unlimited: [theirs] } },
      ],
    });
    const { body } = custom('PUT').request;
    expect(body.resource[0].name).toBe('ui_decisions');
    expect(
      body.resource[0].value.unlimited.map((u: { who: string }) => u.who).sort()
    ).toEqual(['key:7', 'key:8']);
  });

  it('writes nothing where nothing is decided anew', () => {
    decisions.noteUnlimited({ id: 7, name: 'App' }, false);
    http.expectNone(r => r.url.endsWith('/system/custom'));
  });

  it('reads an empty list that comes back as text', () => {
    decisions.load();
    custom('GET').flush({
      resource: [
        { name: 'ui_decisions', value: { opened: '', unlimited: '' } },
      ],
    });
    expect(decisions.decided()).toEqual({ opened: [], unlimited: [] });
  });
});
