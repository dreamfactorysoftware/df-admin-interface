/**
 * "Sample claims": two related tables of a health insurer. Every person is
 * invented, the addresses are on example.com, and real Social Security numbers
 * never start with 9.
 */
export const SAMPLE_LABEL = 'Sample claims';
export { SAMPLE_NAME } from './sample-name';

type Member = [
  id: number,
  fullName: string,
  dateOfBirth: string,
  ssn: string,
  email: string,
  plan: string,
  state: string,
];
type Claim = [
  id: number,
  memberId: number,
  treatment: string,
  servedOn: string,
  amount: number,
  status: string,
];

// prettier-ignore
const MEMBERS: Member[] = [
  [1, 'Maya Lindqvist', '1984-03-12', '911-12-3307', 'maya.lindqvist@example.com', 'Gold', 'OH'],
  [2, 'Jonah Okoye', '1991-07-30', '916-14-3368', 'jonah.okoye@example.com', 'Silver', 'OK'],
  [3, 'Paula Raman', '1978-11-05', '921-16-3429', 'paula.raman@example.com', 'Gold', 'WI'],
  [4, 'Luis Ortega', '1966-02-18', '926-18-3490', 'luis.ortega@example.com', 'Bronze', 'NV'],
  [5, 'Hannah Weiss', '1989-09-23', '931-20-3551', 'hannah.weiss@example.com', 'Silver', 'NY'],
  [6, 'Omar Haddad', '1972-06-01', '936-22-3612', 'omar.haddad@example.com', 'Gold', 'OH'],
  [7, 'Grace Kim', '1995-12-14', '941-24-3673', 'grace.kim@example.com', 'Bronze', 'OK'],
  [8, 'Tomas Novak', '1959-04-27', '946-26-3734', 'tomas.novak@example.com', 'Gold', 'WI'],
  [9, 'Ivy Chen', '2001-08-09', '951-28-3795', 'ivy.chen@example.com', 'Silver', 'NV'],
  [10, 'Caleb Brooks', '1983-01-31', '956-30-3856', 'caleb.brooks@example.com', 'Bronze', 'NY'],
  [11, 'Nadia Petrova', '1970-10-20', '961-32-3917', 'nadia.petrova@example.com', 'Gold', 'OH'],
  [12, 'Peter Lang', '1962-05-16', '966-34-3978', 'peter.lang@example.com', 'Silver', 'OK'],
  [13, 'Rosa Delgado', '1987-03-03', '971-36-4039', 'rosa.delgado@example.com', 'Gold', 'WI'],
  [14, 'Dylan Frost', '1998-11-26', '976-38-4100', 'dylan.frost@example.com', 'Bronze', 'NV'],
  [15, 'Mei Tanaka', '1975-07-08', '981-40-4161', 'mei.tanaka@example.com', 'Silver', 'NY'],
];

// prettier-ignore
const CLAIMS: Claim[] = [
  [1, 1, 'Office visit', '2026-01-01', 165, 'paid'],
  [2, 5, 'Vaccination', '2026-06-08', 65.5, 'in review'],
  [3, 9, 'Blood panel', '2026-11-15', 96.4, 'submitted'],
  [4, 13, 'Dental cleaning', '2026-05-22', 101, 'paid'],
  [5, 2, 'X-ray, wrist', '2026-10-02', 268, 'paid'],
  [6, 6, 'Emergency visit', '2026-04-09', 1880.75, 'paid'],
  [7, 10, 'Physical therapy', '2026-09-16', 132, 'denied'],
  [8, 14, 'Eye exam', '2026-03-23', 84, 'paid'],
  [9, 3, 'MRI, knee', '2026-08-03', 1266, 'in review'],
  [10, 7, 'Office visit', '2026-02-10', 198, 'submitted'],
  [11, 11, 'Vaccination', '2026-07-17', 48.5, 'paid'],
  [12, 15, 'Blood panel', '2026-01-24', 79.4, 'paid'],
  [13, 4, 'Dental cleaning', '2026-06-04', 134, 'paid'],
  [14, 8, 'X-ray, wrist', '2026-11-11', 251, 'denied'],
  [15, 12, 'Emergency visit', '2026-05-18', 1863.75, 'paid'],
  [16, 1, 'Physical therapy', '2026-10-25', 115, 'in review'],
  [17, 8, 'Eye exam', '2026-04-05', 117, 'submitted'],
  [18, 15, 'MRI, knee', '2026-09-12', 1249, 'paid'],
  [19, 7, 'Office visit', '2026-03-19', 181, 'paid'],
  [20, 14, 'Vaccination', '2026-08-26', 31.5, 'paid'],
  [21, 6, 'Blood panel', '2026-02-06', 112.4, 'denied'],
  [22, 13, 'Dental cleaning', '2026-07-13', 117, 'paid'],
  [23, 5, 'X-ray, wrist', '2026-01-20', 234, 'in review'],
  [24, 12, 'Emergency visit', '2026-06-27', 1846.75, 'submitted'],
  [25, 4, 'Physical therapy', '2026-11-07', 148, 'paid'],
];

const text = (name: string, label: string, length: number) => ({
  name,
  type: 'string',
  length,
  label,
});
const date = (name: string, label: string) => ({ name, type: 'date', label });

export const SAMPLE_TABLES = [
  {
    name: 'members',
    label: 'Members',
    plural: 'Members',
    description: 'People with a health plan.',
    field: [
      { name: 'id', type: 'id', label: 'Member ID' },
      text('full_name', 'Full name', 80),
      date('date_of_birth', 'Date of birth'),
      text('ssn', 'SSN', 11),
      text('email', 'Email', 120),
      text('plan', 'Plan', 20),
      text('state', 'State', 2),
    ],
  },
  {
    name: 'claims',
    label: 'Claims',
    plural: 'Claims',
    description: 'One row for each treatment billed to the plan.',
    field: [
      { name: 'id', type: 'id', label: 'Claim ID' },
      {
        name: 'member_id',
        type: 'integer',
        label: 'Member',
        // The "reference" type makes the server skip this table without an
        // error, so the relation is written out.
        sql: 'integer NOT NULL REFERENCES members(id) ON DELETE CASCADE',
      },
      text('treatment', 'Treatment', 80),
      date('served_on', 'Date of service'),
      {
        name: 'amount',
        type: 'decimal',
        precision: 10,
        scale: 2,
        label: 'Amount',
      },
      text('status', 'Status', 20),
    ],
  },
];

const records = (table: number, rows: Array<Array<string | number>>) =>
  rows.map(row =>
    Object.fromEntries(
      SAMPLE_TABLES[table].field.map(({ name }, i) => [name, row[i]])
    )
  );

export const SAMPLE_MEMBERS = records(0, MEMBERS);
export const SAMPLE_CLAIMS = records(1, CLAIMS);
