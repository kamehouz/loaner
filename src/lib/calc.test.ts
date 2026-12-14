import { describe, expect, it } from 'vitest';
import { calcLoan, dealSplit, depositPercent, referralSchedule } from './calc';
import { billingItems, billingSummary, breakdownText } from './billing';
import { parseDate, fmtDate, fmtDateTime, addMonths, isEmail, money, ymOf } from './format';
import { authorName, latestNoteByLoan } from './notes';
import { SAMPLE_LOANS } from './sample';
import { DEFAULT_SETTINGS, missingInfo, type Loan, type Note } from './types';

const clientA = SAMPLE_LOANS.find((l) => l.client === 'Client A')!;

describe('referral fee (Client A: $38,127.43 over 60 months at 0.5%)', () => {
  const fees = referralSchedule(38127.43, 60, 0.5);

  it('payment 1 referral fee is $15.89', () => {
    expect(fees[0]).toBe(15.89);
  });

  it('lifetime referral fee across all 60 payments is $486.52', () => {
    expect(fees).toHaveLength(60);
    const total = Math.round(fees.reduce((t, f) => t + f, 0) * 100) / 100;
    expect(total).toBe(486.52);
  });

  it('payment 2 referral fee is $15.62', () => {
    expect(fees[1]).toBe(15.62);
  });

  it('uses the referral rate from settings', () => {
    const doubled = referralSchedule(38127.43, 60, 1.0);
    expect(doubled[0]).toBe(31.77);
  });

  it('handles a 0% referral rate', () => {
    expect(referralSchedule(1000, 12, 0).every((f) => f === 0)).toBe(true);
  });
});

describe('loan calculation', () => {
  it('matches Client A from the brief', () => {
    const c = calcLoan(clientA, DEFAULT_SETTINGS)!;
    expect(c.financed).toBe(38127.43);
    expect(c.pmt).toBe(791.28);
    expect(c.orig).toBe(381.27);
    expect(c.legal).toBe(381.27);
    expect(c.refTotal).toBe(486.52);
    expect(c.rows[0].referral).toBe(15.89);
    expect(c.rows[59].balance).toBe(0);
  });

  it('works for any whole-number term', () => {
    for (const term of [1, 12, 50]) {
      const c = calcLoan({ ...clientA, term }, DEFAULT_SETTINGS)!;
      expect(c.rows).toHaveLength(term);
      expect(c.rows[term - 1].balance).toBe(0);
    }
  });

  it('applies deposit before financing', () => {
    const b = SAMPLE_LOANS.find((l) => l.client === 'Client B')!;
    const c = calcLoan(b, DEFAULT_SETTINGS)!;
    expect(c.deposit).toBe(5800);
    expect(c.financed).toBe(52200);
    expect(c.orig).toBe(580);
  });
});

describe('billing', () => {
  it('October 2026 matches the brief: total $1,175.62', () => {
    const items = billingItems(SAMPLE_LOANS, ymOf('2026-10-01'), DEFAULT_SETTINGS);
    const a = items.filter((i) => i.loan.client === 'Client A');
    expect(a).toHaveLength(1);
    expect(a[0].kind).toBe('ref');
    expect(a[0].pmtN).toBe(2);
    expect(a[0].amount).toBe(15.62);
    const b = items.filter((i) => i.loan.client === 'Client B');
    expect(b.map((i) => [i.kind, i.amount])).toEqual([['orig', 580], ['legal', 580]]);
    expect(billingSummary(items, {}).total).toBe(1175.62);
    expect(breakdownText(items, ymOf('2026-10-01'))).toContain('Total to bill: $1,175.62');
  });

  it('skips dead loans and only bills referral fees for closed loans', () => {
    const items = billingItems(SAMPLE_LOANS, ymOf('2026-07-01'), DEFAULT_SETTINGS);
    expect(items).toHaveLength(0);
  });

  it('counts billed amounts', () => {
    const items = billingItems(SAMPLE_LOANS, ymOf('2026-10-01'), DEFAULT_SETTINGS);
    const orig = items.find((i) => i.kind === 'orig')!;
    const s = billingSummary(items, { [orig.key]: { loanId: orig.loan.id, kind: 'orig', period: orig.period, billed: true, dateBilled: null, invoice: '' } });
    expect(s.billed).toBe(580);
    expect(s.remaining).toBe(595.62);
  });
});

describe('pipeline loans with details still missing', () => {
  const waiting: Loan = { id: 'x', num: null, client: 'Waiting on bank', status: 'Pipeline', closingDate: null, firstPaymentDate: null, cost: null, depositPct: 0, depositAmount: null, rate: null, term: null, rimcoName: null, rimcoEmail: null, tucoopName: null, tucoopEmail: null };

  it('lists what the bank still has to confirm', () => {
    expect(missingInfo(waiting)).toEqual(['loan number', 'closing date', 'first payment date', 'equipment cost', 'interest rate', 'term']);
    expect(missingInfo(clientA)).toEqual([]);
  });

  it('has no schedule until the rate, term and dates are known', () => {
    expect(calcLoan(waiting, DEFAULT_SETTINGS)).toBeNull();
    expect(calcLoan({ ...waiting, cost: 10000 }, DEFAULT_SETTINGS)).toBeNull();
  });

  it('does not break billing, and leaves October 2026 unchanged', () => {
    const items = billingItems([...SAMPLE_LOANS, waiting], ymOf('2026-10-01'), DEFAULT_SETTINGS);
    expect(billingSummary(items, {}).total).toBe(1175.62);
  });

  it('bills the upfront fees once the cost and closing date are known, even before the rate is', () => {
    const partial: Loan = { ...waiting, cost: 20000, closingDate: '2026-10-28' };
    const items = billingItems([partial], ymOf('2026-10-01'), DEFAULT_SETTINGS);
    expect(items.map((i) => [i.kind, i.amount])).toEqual([['orig', 200], ['legal', 200]]);
    expect(breakdownText(items, ymOf('2026-10-01'))).toContain('Waiting on bank\n');
  });
});

describe('formatting', () => {
  it('formats money with a dollar sign and commas', () => {
    expect(money(38127.43)).toBe('$38,127.43');
  });
  it('shows dates with the month spelled out', () => {
    expect(parseDate('20/10/2026')).toBe('2026-10-20');
    expect(fmtDate('2026-10-20')).toBe('Oct 20, 2026');
    expect(fmtDate('2026-09-05')).toBe('Sep 5, 2026');
    expect(parseDate('31/02/2026')).toBeNull();
  });
  it('accepts a normal email and rejects obvious typos', () => {
    expect(isEmail('alex.morgan@example.com')).toBe(true);
    expect(isEmail(' alex@example.com ')).toBe(true);
    for (const bad of ['alex', 'alex@', 'alex@example', 'alex @example.com', '@example.com']) expect(isEmail(bad)).toBe(false);
  });
  it('adds months clamping to the end of the month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  });
});

describe('notes', () => {
  const note = (id: string, loanId: string, createdAt: string): Note => ({ id, loanId, body: id, author: 'cfavot@pirillolaw.com', createdAt });

  it('finds the newest note for each loan', () => {
    const latest = latestNoteByLoan([note('old', 'a', '2026-10-01T10:00:00Z'), note('new', 'a', '2026-10-28T10:00:00Z'), note('other', 'b', '2026-10-05T10:00:00Z')]);
    expect(latest.a.id).toBe('new');
    expect(latest.b.id).toBe('other');
    expect(latest.c).toBeUndefined();
  });

  it('shows who wrote a note by the start of their email', () => {
    expect(authorName('cfavot@pirillolaw.com')).toBe('cfavot');
  });

  it('writes the date with the month spelled out, then the time', () => {
    expect(fmtDateTime('2026-10-28T12:00:00')).toBe('Oct 28, 2026, 12:00 PM');
    expect(fmtDateTime('not a date')).toBe('');
  });
});

describe('deposit as a fixed amount', () => {
  const clientB = SAMPLE_LOANS.find((l) => l.client === 'Client B')!;

  it('uses the fixed amount instead of a percent', () => {
    expect(dealSplit(58000, 10, null)).toEqual({ deposit: 5800, financed: 52200 });
    expect(dealSplit(58000, 10, 8000)).toEqual({ deposit: 8000, financed: 50000 });
    expect(dealSplit(58000, 0, 0)).toEqual({ deposit: 0, financed: 58000 });
  });

  it('never lets the deposit be more than the equipment cost', () => {
    expect(dealSplit(5000, 0, 9000)).toEqual({ deposit: 5000, financed: 0 });
  });

  it('works out the percent for a fixed deposit', () => {
    expect(depositPercent(58000, 10, null)).toBe(10);
    expect(depositPercent(40000, 0, 8000)).toBe(20);
    expect(depositPercent(0, 0, 8000)).toBe(0);
  });

  it('flows through to the payment and fees', () => {
    const fixed = calcLoan({ ...clientB, depositPct: 0, depositAmount: 8000 }, DEFAULT_SETTINGS)!;
    expect(fixed.deposit).toBe(8000);
    expect(fixed.financed).toBe(50000);
    expect(fixed.pmt).toBeLessThan(calcLoan({ ...clientB, depositAmount: null }, DEFAULT_SETTINGS)!.pmt);
    // Fees are on the full equipment cost, so a bigger deposit doesn't change them.
    expect(fixed.orig).toBe(580);
  });
});
