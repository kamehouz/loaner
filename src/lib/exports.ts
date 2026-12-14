import { calcLoan, dealSplit, depositPercent } from './calc';
import type { Loan, Settings } from './types';
import type { Cell, Sheet } from './xlsx';

const date = (iso: string | null): Cell => (iso ? { date: iso } : null);
const m = (n: number | null | undefined): Cell => (n == null ? null : { money: n });

/** Every loan, one row each, with the worked out amounts and fees. */
export function loansSheet(loans: Loan[], settings: Settings): Sheet {
  const rows: Cell[][] = [[
    'Loan #', 'Client or company', 'Status', 'Closing date', 'First payment', 'Equipment cost', 'Deposit %', 'Deposit $', 'Financed',
    'Interest', 'Term (months)', 'Monthly payment', 'Origination fee', 'Closing fee', 'Referral fee, life of loan', 'Total fees',
    'Rimco contact', 'Rimco email', 'Tu Coop contact', 'Tu Coop email',
  ]];
  const sorted = [...loans].sort((x, y) => (x.num ?? '').localeCompare(y.num ?? '') || x.client.localeCompare(y.client));
  for (const l of sorted) {
    const c = calcLoan(l, settings);
    const split = l.cost != null ? dealSplit(l.cost, l.depositPct, l.depositAmount) : null;
    rows.push([
      l.num, l.client, l.status, date(l.closingDate), date(l.firstPaymentDate), m(l.cost),
      l.cost != null ? { pct: depositPercent(l.cost, l.depositPct, l.depositAmount) } : null, m(split?.deposit), m(split?.financed),
      l.rate != null ? { pct: l.rate } : null, l.term, m(c?.pmt), m(c?.orig), m(c?.legal), m(c?.refTotal), m(c?.totalFees),
      l.rimcoName, l.rimcoEmail, l.tucoopName, l.tucoopEmail,
    ]);
  }
  return { name: 'Loans', rows, widths: [14, 28, 10, 14, 14, 15, 10, 13, 14, 9, 13, 15, 15, 13, 22, 13, 20, 26, 20, 26] };
}

/** One loan's summary and full payment schedule. Null while the loan is missing details. */
export function projectionSheets(loan: Loan, settings: Settings): Sheet[] | null {
  const c = calcLoan(loan, settings);
  if (!c) return null;
  const summary: Sheet = {
    name: 'Summary',
    widths: [26, 20],
    rows: [
      ['Loan', ''],
      ['Client', loan.client],
      ['Loan #', loan.num],
      ['Status', loan.status],
      ['Equipment cost', m(loan.cost)],
      ['Deposit', m(c.deposit)],
      ['Financed amount', m(c.financed)],
      ['Interest', loan.rate != null ? { pct: loan.rate } : null],
      ['Term (months)', loan.term],
      ['Monthly payment', m(c.pmt)],
      ['First payment', date(loan.firstPaymentDate)],
      ['Final payment', date(c.lastDate)],
      [null, null],
      [{ bold: 'Fees' }, null],
      ['Origination fee', m(c.orig)],
      ['Closing fee', m(c.legal)],
      ['Referral fee, life of loan', m(c.refTotal)],
      [{ bold: 'Total fees' }, m(c.totalFees)],
    ],
  };
  const schedule: Sheet = {
    name: 'Payment schedule',
    widths: [8, 14, 14, 14, 14, 14, 14],
    rows: [
      ['Pmt #', 'Pmt date', 'Principal', 'Interest', 'P&I payment', 'Balance', 'Referral fee'],
      ...c.rows.map((r): Cell[] => [r.n, { date: r.date }, m(r.principal), m(r.interest), m(r.payment), m(r.balance), m(r.referral)]),
      [{ bold: 'Total' }, null, m(c.totals.principal), m(c.totals.interest), m(c.totals.payment), null, m(c.totals.referral)],
    ],
  };
  return [summary, schedule];
}

/** A file name that is safe on every computer, e.g. "Client A projection.xlsx". */
export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() + '.xlsx';
