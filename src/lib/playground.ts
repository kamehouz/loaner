import { calc, calcLoan, dealSplit } from './calc';
import { r2, ymOf, ymToIso, type YM } from './format';
import type { Loan, Settings } from './types';

/** One group of identical loans. `count` can be fractional (for example "60% likely to close"). */
export interface LoanSpec {
  label: string;
  count: number;
  cost: number;
  depositPct: number;
  depositAmount: number | null;
  /** Yearly interest rate the client pays, in percent */
  rate: number;
  term: number;
  /** Month the loan closes (origination and closing fees are earned then) */
  closeYm: YM;
  /** Month of the first payment */
  firstYm: YM;
}

/** Assumptions the team types in. A blank (null) counts as zero. */
export interface DirectInputs {
  /** What the money costs Dinio, as a yearly percent of the amount outstanding */
  costOfMoneyPct: number | null;
  /** Share of loans that go bad, in percent of the amount lent */
  badLoanPct: number | null;
  /** Share of a bad loan's amount Dinio gets back by selling the equipment, in percent */
  recoveryPct: number | null;
  /** Whether Dinio also collects the origination and closing fees when it lends */
  collectFees: boolean;
}

export interface MonthRow {
  ym: YM;
  /** Through the bank: origination + closing fees. Direct: those fees if collected, else 0. */
  upfront: number;
  /** Through the bank: referral fees. Direct: interest paid by clients. */
  ongoing: number;
  /** Direct only */
  costOfMoney: number;
  /** Direct only: expected losses on bad loans, spread evenly over each loan's term */
  badLoans: number;
  /** Direct only: principal clients paid back this month */
  principalBack: number;
  /** Direct only: money still owed to Dinio at the end of the month */
  outstanding: number;
  /** Income minus costs for the month */
  net: number;
  cumulative: number;
}

export interface Summary {
  total: number;
  firstYear: number;
  /** Ongoing income in the last month shown */
  lastMonthly: number;
  upfront: number;
  ongoing: number;
  costOfMoney: number;
  badLoans: number;
  /** Highest amount owed to Dinio at any month end (direct only) */
  peakOutstanding: number;
  loansCount: number;
}

export type Model = 'bank' | 'direct';

const blank = (n: number | null) => (n == null || Number.isNaN(n) ? 0 : n);

/**
 * Month by month income for a set of loan groups, over `months` months starting at `startYm`.
 * Through the bank, Dinio earns the fees the app already works out. Lending directly, Dinio earns
 * the interest clients pay (and the fees only if the team says so), minus the cost of money and
 * an amount set aside for bad loans.
 */
export function simulate(specs: LoanSpec[], startYm: YM, months: number, model: Model, settings: Settings, direct: DirectInputs): { rows: MonthRow[]; summary: Summary } {
  const rows: MonthRow[] = Array.from({ length: months }, (_, i) => ({
    ym: startYm + i, upfront: 0, ongoing: 0, costOfMoney: 0, badLoans: 0, principalBack: 0, outstanding: 0, net: 0, cumulative: 0,
  }));
  const at = (ym: YM) => (ym >= startYm && ym < startYm + months ? rows[ym - startYm] : null);
  const money = blank(direct.costOfMoneyPct) / 1200;
  // What Dinio loses on a bad loan is what it lent, minus what the equipment sells for.
  const lossShare = (blank(direct.badLoanPct) / 100) * (1 - Math.min(Math.max(blank(direct.recoveryPct), 0), 100) / 100);
  let loansCount = 0;

  for (const s of specs) {
    if (s.count <= 0 || !(s.cost > 0) || !(s.term >= 1)) continue;
    const c = calc({ cost: s.cost, depositPct: s.depositPct, depositAmount: s.depositAmount, rate: s.rate, term: s.term, firstPaymentDate: ymToIso(s.firstYm) }, settings);
    if (s.closeYm >= startYm && s.closeYm < startYm + months) loansCount += s.count;
    if (model === 'bank') {
      const r = at(s.closeYm);
      if (r) r.upfront += s.count * (c.orig + c.legal);
      for (const p of c.rows) { const m = at(p.ym); if (m) m.ongoing += s.count * p.referral; }
      continue;
    }
    // Lending directly.
    const closeRow = at(s.closeYm);
    if (closeRow) {
      if (direct.collectFees) closeRow.upfront += s.count * (c.orig + c.legal);
    }
    // Money is out the door from the closing month until the last payment.
    for (let ym = s.closeYm; ym < s.firstYm; ym++) {
      const m = at(ym);
      if (m) { m.outstanding += s.count * c.financed; m.costOfMoney += s.count * c.financed * money; }
    }
    for (const p of c.rows) {
      const m = at(p.ym);
      if (!m) continue;
      // The expected loss is spread evenly over the months the loan is paid.
      m.badLoans += (s.count * c.financed * lossShare) / s.term;
      m.ongoing += s.count * p.interest;
      m.principalBack += s.count * p.principal;
      m.outstanding += s.count * p.balance;
      m.costOfMoney += s.count * (p.balance + p.principal) * money;
    }
    // After the last payment the balance is zero, so there is nothing more to add.
  }

  let cum = 0, peak = 0;
  const sum: Summary = { total: 0, firstYear: 0, lastMonthly: 0, upfront: 0, ongoing: 0, costOfMoney: 0, badLoans: 0, peakOutstanding: 0, loansCount: r2(loansCount) };
  rows.forEach((r, i) => {
    r.net = r.upfront + r.ongoing - r.costOfMoney - r.badLoans;
    cum += r.net;
    r.cumulative = cum;
    peak = Math.max(peak, r.outstanding);
    sum.upfront += r.upfront; sum.ongoing += r.ongoing; sum.costOfMoney += r.costOfMoney; sum.badLoans += r.badLoans;
    if (i < 12) sum.firstYear += r.net;
  });
  sum.total = cum;
  sum.lastMonthly = rows.length ? rows[rows.length - 1].ongoing : 0;
  sum.peakOutstanding = peak;
  return { rows, summary: sum };
}

/** Custom mode: the same kind of loan, added every month for a number of months. */
export interface CustomInputs {
  loansPerMonth: number;
  /** How many months in a row new loans are added */
  monthsAdding: number;
  avgCost: number;
  depositPct: number;
  rate: number;
  term: number;
}

export function customSpecs(i: CustomInputs, startYm: YM): LoanSpec[] {
  const specs: LoanSpec[] = [];
  for (let k = 0; k < Math.max(0, Math.floor(i.monthsAdding)); k++) {
    // Loans close in the month, and the first payment is one month later.
    specs.push({ label: 'New loans', count: i.loansPerMonth, cost: i.avgCost, depositPct: i.depositPct, depositAmount: null, rate: i.rate, term: i.term, closeYm: startYm + k, firstYm: startYm + k + 1 });
  }
  return specs;
}

/** Projected mode settings */
export interface ProjectedInputs {
  includePipeline: boolean;
  /** Share of pipeline loans expected to close, in percent */
  pipelineChancePct: number;
  includeNew: boolean;
  newPerMonth: number;
  newMonths: number;
  newAvgCost: number;
  newDepositPct: number;
  newRate: number;
  newTerm: number;
}

const specFromLoan = (l: Loan, count: number, fallbackYm: YM): LoanSpec | null => {
  if (l.cost == null || l.rate == null || l.term == null) return null;
  const first = l.firstPaymentDate ? ymOf(l.firstPaymentDate) : l.closingDate ? ymOf(l.closingDate) + 1 : fallbackYm + 1;
  const close = l.closingDate ? ymOf(l.closingDate) : first - 1;
  return { label: l.client, count, cost: l.cost, depositPct: l.depositPct, depositAmount: l.depositAmount, rate: l.rate, term: l.term, closeYm: close, firstYm: first };
};

/** Loan groups for Projected mode: real closed loans, optionally pipeline loans and new loans. */
export function projectedSpecs(loans: Loan[], i: ProjectedInputs, startYm: YM): LoanSpec[] {
  const specs: LoanSpec[] = [];
  for (const l of loans) {
    if (l.status === 'Closed' || (l.status === 'Pipeline' && i.includePipeline)) {
      const s = specFromLoan(l, l.status === 'Closed' ? 1 : Math.max(0, i.pipelineChancePct) / 100, startYm);
      // A pipeline loan that has not closed yet can't close in the past.
      if (s && l.status === 'Pipeline' && s.closeYm < startYm) { const shift = startYm - s.closeYm; s.closeYm += shift; s.firstYm += shift; }
      if (s) specs.push(s);
    }
  }
  if (i.includeNew) {
    // New loans start after the loans we already know about, in the next month.
    specs.push(...customSpecs({ loansPerMonth: i.newPerMonth, monthsAdding: i.newMonths, avgCost: i.newAvgCost, depositPct: i.newDepositPct, rate: i.newRate, term: i.newTerm }, startYm + 1));
  }
  return specs;
}

/** What the current loans suggest for the "new loans" assumptions: pace, average cost, rate, term. */
export function paceFromLoans(loans: Loan[]) {
  const real = loans.filter((l) => l.status !== 'Dead' && l.cost != null && l.rate != null && l.term != null);
  const dated = real.filter((l) => l.closingDate);
  const avg = (f: (l: Loan) => number) => (real.length ? real.reduce((t, l) => t + f(l), 0) / real.length : 0);
  let perMonth = 0;
  if (dated.length) {
    const yms = dated.map((l) => ymOf(l.closingDate!));
    perMonth = dated.length / (Math.max(...yms) - Math.min(...yms) + 1);
  }
  return {
    perMonth: Math.round(perMonth * 10) / 10 || 1,
    avgCost: Math.round(avg((l) => l.cost ?? 0)),
    depositPct: Math.round(avg((l) => (l.cost ? dealSplit(l.cost, l.depositPct, l.depositAmount).deposit / l.cost * 100 : 0))),
    rate: Math.round(avg((l) => l.rate ?? 0) * 100) / 100,
    term: Math.round(avg((l) => l.term ?? 0)),
    count: real.length,
  };
}

/** Sanity check used in tests: the fees for one real loan, from the same functions the rest of the app uses. */
export const loanFees = (l: Loan, s: Settings) => calcLoan(l, s)?.totalFees ?? null;
