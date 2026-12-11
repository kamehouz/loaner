import type { LoanCalc } from './calc';
import type { Loan } from './types';

export type SortKey = 'num' | 'client' | 'status' | 'closing' | 'first' | 'cost' | 'depositPct' | 'deposit' | 'financed' | 'pmt' | 'rate' | 'term';

export const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'num', label: 'Loan number' },
  { key: 'client', label: 'Client (A to Z)' },
  { key: 'status', label: 'Status' },
  { key: 'closing', label: 'Closing date' },
  { key: 'first', label: 'First payment date' },
  { key: 'cost', label: 'Equipment cost' },
  { key: 'depositPct', label: 'Deposit %' },
  { key: 'deposit', label: 'Deposit $' },
  { key: 'financed', label: 'Amount financed' },
  { key: 'pmt', label: 'Monthly payment' },
  { key: 'rate', label: 'Interest rate' },
  { key: 'term', label: 'Term' },
];

export interface SortRow { l: Loan; c: LoanCalc | null; financed: number | null; deposit: number | null; depositPct: number | null }

const STATUS_ORDER = { Pipeline: 0, Closed: 1, Dead: 2 } as const;

/** The value a loan is sorted by. Null means the loan doesn't have it yet. */
function value(r: SortRow, key: SortKey): string | number | null {
  const { l } = r;
  switch (key) {
    case 'num': return l.num;
    case 'client': return l.client.toLowerCase();
    case 'status': return STATUS_ORDER[l.status];
    case 'closing': return l.closingDate;
    case 'first': return l.firstPaymentDate;
    case 'cost': return l.cost;
    case 'deposit': return r.deposit;
    case 'depositPct': return r.depositPct;
    case 'financed': return r.financed;
    case 'pmt': return r.c?.pmt ?? null;
    case 'rate': return l.rate;
    case 'term': return l.term;
  }
}

/**
 * Sort loan rows. Loans missing the value always go to the bottom, whichever way
 * the list is sorted. Ties fall back to client name so the order never jumps around.
 */
export function sortRows<T extends SortRow>(rows: T[], key: SortKey, dir: 'asc' | 'desc'): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((x, y) => {
    const a = value(x, key), b = value(y, key);
    if (a == null || b == null) return a == null && b == null ? x.l.client.localeCompare(y.l.client) : a == null ? 1 : -1;
    const cmp = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en', { numeric: true });
    return cmp * sign || x.l.client.localeCompare(y.l.client);
  });
}

/** The direction a column starts in when first clicked: text and dates A to Z / oldest first, amounts largest first. */
export const defaultDir = (k: SortKey): 'asc' | 'desc' => (k === 'client' || k === 'status' || k === 'closing' || k === 'first' ? 'asc' : 'desc');
