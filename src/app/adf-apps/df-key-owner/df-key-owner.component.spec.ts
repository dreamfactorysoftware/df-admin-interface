import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { Contact, DfPeopleService } from 'src/app/shared/rules/people.service';
import { DfKeyOwnerComponent } from './df-key-owner.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const stop = require('../../../assets/i18n/stop/en.json');

const person = (id: number, extra: Partial<Contact> = {}): Contact => ({
  id,
  name: `Person ${id}`,
  email: null,
  note: null,
  userId: null,
  deputy: null,
  apps: [],
  ...extra,
});

describe('DfKeyOwnerComponent', () => {
  const people = {
    available: signal(true),
    live$: new BehaviorSubject<Contact[] | null>([]),
    add: jest.fn(),
    change: jest.fn(),
    own: jest.fn(),
  };

  function create(all: Contact[] | null) {
    people.live$.next(all);
    TestBed.configureTestingModule({
      imports: [
        DfKeyOwnerComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { stop } },
          preloadLangs: true,
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [{ provide: DfPeopleService, useValue: people }],
    });
    const fixture = TestBed.createComponent(DfKeyOwnerComponent);
    fixture.componentRef.setInput('keyId', 4);
    fixture.detectChanges();
    return {
      page: fixture.componentInstance,
      text: () => fixture.nativeElement.textContent.replace(/\s+/g, ' ').trim(),
    };
  }

  beforeEach(() => {
    people.available.set(true);
    people.add.mockReset().mockReturnValue(of({ id: 9 }));
    people.change.mockReset().mockReturnValue(of({}));
    people.own.mockReset().mockReturnValue(of({}));
  });

  it('says who runs the key and who stands in', () => {
    const { text } = create([
      person(1, { apps: [4], deputy: { id: 2, name: 'Person 2' } }),
      person(2),
    ]);
    expect(text()).toContain('Person 1 runs it, Person 2 stands in.');
  });

  it('says that nobody is entered, but not while that is unknown', () => {
    expect(create([]).text()).toContain('Nobody is entered who runs it.');
    TestBed.resetTestingModule();
    expect(create(null).text()).toBe('');
  });

  it('is not there on a server that keeps no such people', () => {
    people.available.set(false);
    expect(create([]).text()).toBe('');
  });

  it('enters somebody new with a deputy, and once only after an error', () => {
    const { page } = create([person(2)]);
    page.edit();
    page.who = page.new;
    page.chosen();
    page.save();
    expect(people.add).not.toHaveBeenCalled();
    page.name = ' Maya Ortiz ';
    page.deputy = 2;
    people.own.mockReturnValueOnce(throwError(() => new Error('no')));
    page.save();
    expect(people.add).toHaveBeenCalledWith({
      name: 'Maya Ortiz',
      email: null,
      deputyId: 2,
    });
    expect(page.editing()).toBe(true);
    expect(page.wrong()).not.toBe('');
    people.live$.next([
      person(2),
      person(9, { deputy: { id: 2, name: 'Person 2' } }),
    ]);
    page.save();
    expect(people.add).toHaveBeenCalledTimes(1);
    expect(people.own).toHaveBeenLastCalledWith(4, 9);
    expect(page.editing()).toBe(false);
  });

  it('changes only what was changed', () => {
    const { page } = create([person(1, { apps: [4] }), person(2)]);
    page.edit();
    page.deputy = 2;
    page.save();
    expect(people.change).toHaveBeenCalledWith(1, { deputyId: 2 });
    expect(people.own).not.toHaveBeenCalled();
    page.edit();
    page.who = 0;
    page.save();
    expect(people.own).toHaveBeenCalledWith(4, null);
  });
});
