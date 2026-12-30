interface DefaultAction<T> {
  label: string;
  function: (row: T) => void;
  disabled?: (row: T) => boolean;
}

export interface Column<T> {
  columnDef: string;
  cell?: (element: T) => unknown;
  header?: string;
}

export type AdditonalAction<T> = DefaultAction<T>;

export interface Actions<T> {
  default: DefaultAction<T> | null;
  additional: Array<AdditonalAction<T>> | null;
}
