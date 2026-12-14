import { describe, expect, it } from 'vitest';
import { calc } from './calc';
import { customSpecs, paceFromLoans, projectedSpecs, simulate, type DirectInputs, type ProjectedInputs } from './playground';
import { SAMPLE_LOANS } from './sample';
import { DEFAULT_SETTINGS } from './types';
import { ymOf } from './format';

const START = ymOf('2026-12-01');
const none: DirectInputs = { costOfMoneyPct: null, badLoanPct: null, recoveryPct: null, collectFees: false };
const one = { loansPerMonth: 1, monthsAdding: 1, avgCost: 38127.43, depositPct: 0, rate: 8.99, term: 60 };

describe('playground', () => {
  it('through the bank: one loan earns the fees the app already shows', () => {
    const { rows, summary } = simulate(customSpecs(one, START), START, 61, 'bank', DEFAULT_SETTINGS, none);
    expect(rows[0].upfront).toBeCloseTo(762.54, 2); // 381.27 origination + 381.27 closing
    expect(rows[1].ongoing).toBeCloseTo(15.89, 2); // payment 1, same as the unit test for Client A
    expect(summary.ongoing).toBeCloseTo(486.52, 2);
    expect(summary.total).toBeCloseTo(762.54 + 486.52, 1);
  });

  it('scales with the number of loans', () => {
    const a = simulate(customSpecs(one, START), START, 61, 'bank', DEFAULT_SETTINGS, none).summary.total;
    const b = simulate(customSpecs({ ...one, loansPerMonth: 20 }, START), START, 61, 'bank', DEFAULT_SETTINGS, none).summary.total;
    expect(b).toBeCloseTo(a * 20, 1);
  });

  it('adding loans for several months stacks the monthly fees', () => {
    const { rows } = simulate(customSpecs({ ...one, monthsAdding: 3 }, START), START, 12, 'bank', DEFAULT_SETTINGS, none);
    expect(rows[2].ongoing).toBeGreaterThan(rows[1].ongoing);
    expect(rows[1].upfront).toBeCloseTo(762.54, 1);
  });

  it('lending directly: interest income equals the loan schedule, and blanks count as zero', () => {
    const c = calc({ cost: 38127.43, depositPct: 0, depositAmount: null, rate: 8.99, term: 60, firstPaymentDate: '2027-01-01' }, DEFAULT_SETTINGS);
    const { summary } = simulate(customSpecs(one, START), START, 61, 'direct', DEFAULT_SETTINGS, none);
    expect(summary.ongoing).toBeCloseTo(c.totals.interest, 1);
    expect(summary.upfront).toBe(0);
    expect(summary.costOfMoney).toBe(0);
    expect(summary.total).toBeCloseTo(c.totals.interest, 1);
    expect(summary.peakOutstanding).toBeCloseTo(c.financed, 1);
  });

  it('lending directly: cost of money, bad loans and fees come only from what the team types', () => {
    const base = simulate(customSpecs(one, START), START, 61, 'direct', DEFAULT_SETTINGS, none).summary;
    const withBad = simulate(customSpecs(one, START), START, 61, 'direct', DEFAULT_SETTINGS, { ...none, badLoanPct: 2 }).summary;
    expect(withBad.badLoans).toBeCloseTo(38127.43 * 0.02, 1);
    expect(withBad.total).toBeCloseTo(base.total - 38127.43 * 0.02, 1);
    // Recovering half of what is lost from the sale of the equipment halves the loss
    const recovered = simulate(customSpecs(one, START), START, 61, 'direct', DEFAULT_SETTINGS, { ...none, badLoanPct: 2, recoveryPct: 50 }).summary;
    expect(recovered.badLoans).toBeCloseTo(38127.43 * 0.02 * 0.5, 1);
    // The loss is spread over the 60 payments, not taken on day one
    const spread = simulate(customSpecs(one, START), START, 61, 'direct', DEFAULT_SETTINGS, { ...none, badLoanPct: 2 }).rows;
    expect(spread[0].badLoans).toBe(0);
    expect(spread[1].badLoans).toBeCloseTo((38127.43 * 0.02) / 60, 2);
    const withFees = simulate(customSpecs(one, START), START, 61, 'direct', DEFAULT_SETTINGS, { ...none, collectFees: true }).summary;
    expect(withFees.upfront).toBeCloseTo(762.54, 1);
    const withMoney = simulate(customSpecs(one, START), START, 61, 'direct', DEFAULT_SETTINGS, { ...none, costOfMoneyPct: 8 }).summary;
    expect(withMoney.costOfMoney).toBeGreaterThan(0);
    expect(withMoney.total).toBeLessThan(base.total);
  });

  const proj: ProjectedInputs = { includePipeline: false, pipelineChancePct: 100, includeNew: false, newPerMonth: 1, newMonths: 0, newAvgCost: 0, newDepositPct: 0, newRate: 0, newTerm: 0 };

  it('projected: only closed loans by default, pipeline counts at its chance to close', () => {
    const start = ymOf('2026-12-01');
    const closedOnly = simulate(projectedSpecs(SAMPLE_LOANS, proj, start), start, 24, 'bank', DEFAULT_SETTINGS, none).summary;
    expect(closedOnly.loansCount).toBe(0); // Client A closed in August, before the window
    expect(closedOnly.ongoing).toBeGreaterThan(0);
    const half = simulate(projectedSpecs(SAMPLE_LOANS, { ...proj, includePipeline: true, pipelineChancePct: 50 }, start), start, 60, 'bank', DEFAULT_SETTINGS, none).summary;
    const full = simulate(projectedSpecs(SAMPLE_LOANS, { ...proj, includePipeline: true, pipelineChancePct: 100 }, start), start, 60, 'bank', DEFAULT_SETTINGS, none).summary;
    expect(full.total).toBeGreaterThan(half.total);
    expect(full.total).toBeGreaterThan(closedOnly.total);
  });

  it('suggests starting numbers from the current loans', () => {
    const p = paceFromLoans(SAMPLE_LOANS);
    expect(p.count).toBe(3) // dead loans are left out;
    expect(p.avgCost).toBeGreaterThan(30000);
  });
});
