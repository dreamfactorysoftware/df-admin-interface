import { UserRow } from 'src/app/shared/types/user';

export const USER_COLUMNS = [
  {
    columnDef: 'active',
    cell: (row: UserRow) => row.active,
    header: 'active',
  },
  {
    columnDef: 'email',
    cell: (row: UserRow) => row.email,
    header: 'email',
  },
  {
    columnDef: 'displayName',
    cell: (row: UserRow) =>
      row.displayName ||
      [row.firstName, row.lastName].filter(Boolean).join(' '),
    header: 'name',
  },
  {
    columnDef: 'registration',
    cell: (row: UserRow) => row.registration,
    header: 'registration',
  },
  {
    columnDef: 'actions',
  },
];
