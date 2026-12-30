import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfSemanticGapsComponent } from './df-semantic-gaps.component';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

const TABLES: Record<string, object | null> = {
  loan: {
    fields: ['id', 'status', 'rate'],
    related: [],
    descriptions: { rate: 'Yearly' },
  },
  branch: { fields: ['code'], related: [], descriptions: { code: 'Number' } },
  audit: null,
};

describe('DfSemanticGapsComponent', () => {
  let fixture: ComponentFixture<DfSemanticGapsComponent>;
  let api: { tables: jest.Mock; table: jest.Mock };

  const create = (names: string[] | null) => {
    api = {
      tables: jest.fn(() => of(names)),
      table: jest.fn((_: string, name: string) => of(TABLES[name] ?? null)),
    };
    TestBed.configureTestingModule({
      imports: [
        DfSemanticGapsComponent,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [{ provide: SemanticCatalogApiService, useValue: api }],
    });
    fixture = TestBed.createComponent(DfSemanticGapsComponent);
    fixture.componentRef.setInput('service', 'lending');
    fixture.componentRef.setInput('entries', []);
    fixture.detectChanges();
  };
  const toggle = () => {
    fixture.nativeElement.querySelector('.disclosure__header').click();
    fixture.detectChanges();
  };
  const buttons = (): HTMLButtonElement[] => [
    ...fixture.nativeElement.querySelectorAll('dd button'),
  ];
  const columns = () => buttons().map(b => b.textContent?.trim());

  it('reads nothing before it is opened', () => {
    create(['loan']);
    expect(api.tables).not.toHaveBeenCalled();
  });

  it('is open from the start where nothing waits to be confirmed', () => {
    create(['loan']);
    fixture.componentRef.setInput('startOpen', true);
    fixture.detectChanges();
    expect(columns()).toEqual(['id', 'status']);
    toggle();
    fixture.componentRef.setInput('entries', []);
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBe(false);
  });

  it('lists columns without a description, and says what it could not read', () => {
    create(['loan', 'branch', 'audit']);
    toggle();
    expect(columns()).toEqual(['id', 'status']);
    expect(fixture.nativeElement.textContent).toContain('audit');
    const add = jest.fn();
    fixture.componentInstance.add.subscribe(add);
    buttons()[1].click();
    expect(add).toHaveBeenCalledWith({ table: 'loan', field: 'status' });
  });

  it('drops a column once an entry is about it', () => {
    create(['loan']);
    toggle();
    fixture.componentRef.setInput('entries', [
      {
        kind: 'term',
        status: 'draft',
        definition: { maps_to: { table: 'loan', field: 'status' } },
      },
    ]);
    fixture.detectChanges();
    expect(columns()).toEqual(['id']);
  });

  it('asks again after the list of tables failed', () => {
    create(null);
    toggle();
    expect(fixture.nativeElement.querySelector('[role=alert]')).not.toBeNull();
    toggle();
    toggle();
    expect(api.tables).toHaveBeenCalledTimes(2);
  });
});
