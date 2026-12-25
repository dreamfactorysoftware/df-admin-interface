import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { ServiceType } from 'src/app/shared/types/service';
import { DfServiceTypePickerComponent } from './df-service-type-picker.component';

const type = (name: string, label: string) =>
  ({ name, label, group: 'Database' }) as ServiceType;

describe('DfServiceTypePickerComponent', () => {
  let fixture: ComponentFixture<DfServiceTypePickerComponent>;
  let picked: string[];
  let locked: string[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfServiceTypePickerComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
    });
    fixture = TestBed.createComponent(DfServiceTypePickerComponent);
    const picker = fixture.componentInstance;
    picker.types = [
      type('cassandra', 'Cassandra'),
      type('pgsql', 'PostgreSQL'),
      type('alloydb', 'AlloyDB'),
      type('mysql', 'MySQL'),
    ];
    picker.lockedTypes = [type('snowflake', 'Snowflake')];
    picked = [];
    locked = [];
    picker.picked.subscribe(t => picked.push(t.name));
    picker.lockedPicked.subscribe(t => locked.push(t.name));
    fixture.detectChanges();
  });

  const buttons = () =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('li button')
    ) as HTMLButtonElement[];
  const labels = () =>
    buttons().map(b => b.querySelector('span')?.textContent?.trim());
  const search = (term: string) => {
    const input = fixture.nativeElement.querySelector('input');
    input.value = term;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    return input as HTMLInputElement;
  };

  it('lists the common types first, then the others by name', () => {
    expect(labels()).toEqual([
      'MySQL',
      'PostgreSQL',
      'Snowflake',
      'AlloyDB',
      'Cassandra',
    ]);
  });

  it('narrows by label or type name, and Enter takes the first match', () => {
    const input = search('pgsql');
    expect(labels()).toEqual(['PostgreSQL']);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(picked).toEqual(['pgsql']);
  });

  it('reports a type the licence lacks separately', () => {
    search('snow');
    buttons()[0].click();
    expect(picked).toEqual([]);
    expect(locked).toEqual(['snowflake']);
  });
});
