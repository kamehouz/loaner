import { useMemo, useState } from 'react';
import { MONTHS, money, num, r2, ymOf, ymLabel } from '../lib/format';
import { customSpecs, paceFromLoans, projectedSpecs, simulate, type DirectInputs, type Model, type MonthRow } from '../lib/playground';
import type { Loan, Settings } from '../lib/types';
import { PageHead } from '../components/ui';
import { COLORS, ColumnChart, LineChart } from '../components/charts';
import { downloadXlsx, type Cell, type Sheet } from '../lib/xlsx';

interface Props { loans: Loan[]; settings: Settings; today: string }

type Mode = 'custom' | 'projected';
type View = 'month' | 'year';

/** A typed number input that keeps what the person typed, so a blank stays blank. */
function NumField({ label, value, onChange, prefix, suffix, hint, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; prefix?: string; suffix?: string; hint?: string; placeholder?: string;
}) {
  return (
    <label className="field">{label}
      <span className="affix">{prefix && <span>{prefix}</span>}<input value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" placeholder={placeholder} />{suffix && <span>{suffix}</span>}</span>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

const n0 = (s: string) => { const v = num(s); return Number.isNaN(v) ? 0 : v; };
const nOrNull = (s: string) => { const v = num(s); return s.trim() === '' || Number.isNaN(v) ? null : v; };

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([k, text]) => <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{text}</button>)}
    </div>
  );
}

const COPY: Record<Model, { title: string; blurb: string }> = {
  bank: { title: 'Through the bank', blurb: 'Dinio refers the loan and the bank lends the money. Dinio earns the origination and closing fees, plus a monthly referral fee.' },
  direct: { title: 'Dinio lends directly', blurb: 'Dinio lends the money itself and keeps the interest the client pays. Dinio also has to put up the money and carry the loans that go bad.' },
};

export function Playground({ loans, settings, today }: Props) {
  const [model, setModel] = useState<Model>('bank');
  return (
    <div className="screen loose">
      <PageHead title="Playground" sub="Try numbers and see what could come in over time. Nothing here changes your real loans." />

      <div className="pg-tabs" role="tablist" aria-label="Who lends">
        {(['bank', 'direct'] as Model[]).map((m) => (
          <button key={m} role="tab" aria-selected={model === m} className={model === m ? 'on' : ''} onClick={() => setModel(m)}>
            <b>{COPY[m].title}</b>
            <span>{m === 'bank' ? 'Fees and monthly referral fee' : 'Interest, cost of money and bad loans'}</span>
          </button>
        ))}
      </div>
      <p className="pg-blurb">{COPY[model].blurb}</p>

      {/* Both stay mounted so each one keeps its own numbers when you switch. */}
      <div hidden={model !== 'bank'}><Scenario model="bank" loans={loans} settings={settings} today={today} /></div>
      <div hidden={model !== 'direct'}><Scenario model="direct" loans={loans} settings={settings} today={today} /></div>
    </div>
  );
}

function Scenario({ model, loans, settings, today }: Props & { model: Model }) {
  const isBank = model === 'bank';
  const startYm = ymOf(today);
  const pace = useMemo(() => paceFromLoans(loans), [loans]);

  const [mode, setMode] = useState<Mode>('custom');
  const [years, setYears] = useState<1 | 3 | 5>(3);
  const [view, setView] = useState<View>('month');

  // Through the bank: Dinio's fees. They start from Settings, and changing them here never changes Settings.
  const [orig, setOrig] = useState(isBank ? String(settings.originationPct) : '');
  const [closing, setClosing] = useState(isBank ? String(settings.legalPct) : '');
  const [referral, setReferral] = useState(String(settings.referralRatePct));

  // Custom loans
  const [perMonth, setPerMonth] = useState('2');
  const [monthsAdding, setMonthsAdding] = useState('12');
  const [avgCost, setAvgCost] = useState('40,000');
  const [deposit, setDeposit] = useState('0');
  const [rate, setRate] = useState(isBank ? '' : '10');
  const [term, setTerm] = useState('60');

  // Projected from current loans
  const [inclPipe, setInclPipe] = useState(false);
  const [pipeChance, setPipeChance] = useState('100');
  const [inclNew, setInclNew] = useState(false);
  const [newPerMonth, setNewPerMonth] = useState(String(pace.perMonth));
  const [newMonths, setNewMonths] = useState('12');
  const [newCost, setNewCost] = useState(pace.avgCost ? pace.avgCost.toLocaleString('en-US') : '');
  const [newDeposit, setNewDeposit] = useState(String(pace.depositPct));
  const [newRate, setNewRate] = useState(String(pace.rate || ''));
  const [newTerm, setNewTerm] = useState(String(pace.term || ''));

  // Lending directly: the team fills these in. Blank counts as zero.
  const [costOfMoney, setCostOfMoney] = useState('');
  const [badLoans, setBadLoans] = useState('');
  const [recovery, setRecovery] = useState('');

  const s: Settings = { originationPct: n0(orig), legalPct: n0(closing), referralRatePct: n0(referral) };
  const direct: DirectInputs = { costOfMoneyPct: nOrNull(costOfMoney), badLoanPct: nOrNull(badLoans), recoveryPct: nOrNull(recovery), collectFees: true };
  const months = years * 12;

  // Through the bank, the client's rate and deposit don't change what Dinio earns, so they are not asked for.
  const specs = mode === 'custom'
    ? customSpecs({ loansPerMonth: n0(perMonth), monthsAdding: n0(monthsAdding), avgCost: n0(avgCost), depositPct: isBank ? 0 : n0(deposit), rate: isBank ? 0 : n0(rate), term: Math.round(n0(term)) }, startYm)
    : projectedSpecs(loans, { includePipeline: inclPipe, pipelineChancePct: n0(pipeChance), includeNew: inclNew, newPerMonth: n0(newPerMonth), newMonths: n0(newMonths), newAvgCost: n0(newCost), newDepositPct: isBank ? 0 : n0(newDeposit), newRate: isBank ? 0 : n0(newRate), newTerm: Math.round(n0(newTerm)) }, startYm);

  const cur = simulate(specs, startYm, months, model, s, direct);
  const yms = cur.rows.map((r) => r.ym);
  const sum = cur.summary;
  const hasLoans = specs.some((x) => x.count > 0 && x.cost > 0 && x.term >= 1);
  // Every loan in the scenario that has closed by the end of the period, including ones already closed today.
  const totalLoans = Math.round(specs.filter((x) => x.cost > 0 && x.term >= 1 && x.closeYm < startYm + months).reduce((t, x) => t + x.count, 0) * 10) / 10;
  const hasFees = !isBank && (s.originationPct > 0 || s.legalPct > 0);

  const ongoingLabel = isBank ? 'Monthly referral fees' : 'Interest from clients';
  const upfrontLabel = isBank ? 'One time fees (origination + closing)' : 'Origination + closing fees';
  const periodWord = years === 1 ? '1 year' : `${years} years`;
  const closedCount = loans.filter((l) => l.status === 'Closed').length, pipeCount = loans.filter((l) => l.status === 'Pipeline').length;

  const tableRows = useMemo(() => {
    if (view === 'month') return cur.rows.map((r) => ({ label: ymLabel(r.ym), r }));
    const byYear = new Map<number, MonthRow>();
    for (const r of cur.rows) {
      const yr = Math.floor(r.ym / 12);
      const a = byYear.get(yr) ?? { ym: yr * 12, upfront: 0, ongoing: 0, costOfMoney: 0, badLoans: 0, principalBack: 0, outstanding: 0, net: 0, cumulative: 0 };
      a.upfront += r.upfront; a.ongoing += r.ongoing; a.costOfMoney += r.costOfMoney; a.badLoans += r.badLoans; a.principalBack += r.principalBack;
      a.net += r.net; a.cumulative = r.cumulative; a.outstanding = r.outstanding;
      byYear.set(yr, a);
    }
    const first = cur.rows[0]?.ym ?? 0, last = cur.rows[cur.rows.length - 1]?.ym ?? 0;
    return [...byYear.entries()].map(([yr, r]) => {
      const a = Math.max(first, yr * 12), b = Math.min(last, yr * 12 + 11);
      return { label: a === yr * 12 && b === yr * 12 + 11 ? String(yr) : `${MONTHS[a % 12].slice(0, 3)} to ${MONTHS[b % 12].slice(0, 3)} ${yr}`, r };
    });
  }, [cur.rows, view]);

  const exportExcel = () => {
    const head: Cell[] = ['Period', upfrontLabel, ongoingLabel];
    if (!isBank) head.push('Cost of money', 'Losses on bad loans', 'Owed to Dinio at month end');
    head.push(isBank ? 'Total' : 'Net profit', 'Running total');
    const rows: Cell[][] = [head, ...cur.rows.map((r): Cell[] => {
      const line: Cell[] = [ymLabel(r.ym), { money: r2(r.upfront) }, { money: r2(r.ongoing) }];
      if (!isBank) line.push({ money: r2(r.costOfMoney) }, { money: r2(r.badLoans) }, { money: r2(r.outstanding) });
      line.push({ money: r2(r.net) }, { money: r2(r.cumulative) });
      return line;
    })];
    const assumptions: Sheet = {
      name: 'Assumptions', widths: [34, 20],
      rows: [
        ['Assumption', 'Value'],
        ['Who lends', COPY[model].title],
        ['Loans from', mode === 'custom' ? 'Custom numbers' : 'Current loans'],
        ['Period shown (years)', years],
        ['Origination fee %', { pct: s.originationPct }], ['Closing fee %', { pct: s.legalPct }],
        ...(isBank
          ? [['Referral rate (yearly) %', { pct: s.referralRatePct }] as Cell[]]
          : [['Cost of money (yearly) %', direct.costOfMoneyPct == null ? 'blank' : { pct: direct.costOfMoneyPct }] as Cell[], ['Bad loans %', direct.badLoanPct == null ? 'blank' : { pct: direct.badLoanPct }] as Cell[], ['Recovered from equipment %', direct.recoveryPct == null ? 'blank' : { pct: direct.recoveryPct }] as Cell[]]),
      ],
    };
    void downloadXlsx(`Playground ${isBank ? 'bank' : 'direct'} ${years}y.xlsx`, [{ name: 'By month', rows, widths: [16, 22, 20, 16, 20, 24, 16, 16] }, assumptions]);
  };

  return (
    <div className="pg-scenario">
      <div className="pg-controls">
        <Seg label="Where the loans come from" value={mode} onChange={setMode} options={[['custom', 'Custom numbers'], ['projected', 'Projected from current loans']]} />
        <Seg label="Time frame" value={String(years) as '1' | '3' | '5'} onChange={(v) => setYears(Number(v) as 1 | 3 | 5)} options={[['1', '1 year'], ['3', '3 years'], ['5', '5 years']]} />
        {hasLoans && <button className="btn btn-secondary" style={{ marginLeft: 'auto' }} onClick={exportExcel}>Export to Excel</button>}
      </div>

      <div className="panel-grid wide">
        <div className="card panel" style={{ gap: 16 }}>
          <h2><span className="step">1</span>Which loans</h2>
          {mode === 'custom' ? (
            <>
              <div className="form-row">
                <NumField label="New loans each month" value={perMonth} onChange={setPerMonth} />
                <NumField label="For how many months" value={monthsAdding} onChange={setMonthsAdding} suffix="months" hint="How long new loans keep coming in" />
              </div>
              <div className="form-row">
                <NumField label="Average equipment cost" value={avgCost} onChange={setAvgCost} prefix="$" />
                <NumField label="Term" value={term} onChange={setTerm} suffix="months" />
              </div>
              {!isBank && (
                <div className="form-row">
                  <NumField label="Interest rate Dinio charges" value={rate} onChange={setRate} suffix="%" />
                  <NumField label="Average deposit" value={deposit} onChange={setDeposit} suffix="%" hint="The client pays this up front, so Dinio lends less" />
                </div>
              )}
            </>
          ) : (
            <>
              <p className="pg-note">
                Every closed loan ({closedCount}) is included, using its real payments from this month on.
                {!isBank && ' Each is treated as if Dinio had lent it, at its own interest rate.'} Add more below to look further ahead.
              </p>
              <label className="check-label"><input type="checkbox" className="checkbox" checked={inclPipe} onChange={(e) => setInclPipe(e.target.checked)} />Also count pipeline loans ({pipeCount})</label>
              {inclPipe && <NumField label="Chance a pipeline loan closes" value={pipeChance} onChange={setPipeChance} suffix="%" hint="100% counts every one, in its expected closing month (or this month if that has passed)." />}
              <label className="check-label"><input type="checkbox" className="checkbox" checked={inclNew} onChange={(e) => setInclNew(e.target.checked)} />Also add new loans going forward</label>
              {inclNew && (
                <>
                  <p className="pg-note">Starting numbers come from your current loans. Change any of them.</p>
                  <div className="form-row">
                    <NumField label="New loans each month" value={newPerMonth} onChange={setNewPerMonth} />
                    <NumField label="For how many months" value={newMonths} onChange={setNewMonths} suffix="months" />
                  </div>
                  <div className="form-row">
                    <NumField label="Average equipment cost" value={newCost} onChange={setNewCost} prefix="$" />
                    <NumField label="Term" value={newTerm} onChange={setNewTerm} suffix="months" />
                  </div>
                  {!isBank && (
                    <div className="form-row">
                      <NumField label="Interest rate Dinio charges" value={newRate} onChange={setNewRate} suffix="%" />
                      <NumField label="Average deposit" value={newDeposit} onChange={setNewDeposit} suffix="%" />
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {isBank ? (
          <div className="card panel" style={{ gap: 16 }}>
            <h2><span className="step">2</span>Dinio’s fees</h2>
            <p className="pg-note">These start from Settings. Changing them here only affects this page.</p>
            <div className="form-row">
              <NumField label="Origination" value={orig} onChange={setOrig} suffix="%" hint="Of equipment cost, once" />
              <NumField label="Closing" value={closing} onChange={setClosing} suffix="%" hint="Of equipment cost, once" />
            </div>
            <NumField label="Monthly referral fee, yearly rate" value={referral} onChange={setReferral} suffix="%" hint="Charged on the interest part of each payment, so it shrinks over time" />
          </div>
        ) : (
          <div className="card panel" style={{ gap: 16 }}>
            <h2><span className="step">2</span>Money and risk</h2>
            <p className="pg-note">The team sets these. A blank box counts as zero.</p>
            <NumField label="Cost of the money" value={costOfMoney} onChange={setCostOfMoney} suffix="% a year" placeholder="Leave blank for 0" hint="What Dinio pays for the money it lends out, on the amount still owed" />
            <div className="form-row">
              <NumField label="Loans that go bad" value={badLoans} onChange={setBadLoans} suffix="%" placeholder="Leave blank for 0" hint="Share of the amount lent that is never paid back" />
              <NumField label="Recovered by selling the equipment" value={recovery} onChange={setRecovery} suffix="%" placeholder="Leave blank for 0" hint="Share of a bad loan Dinio gets back. The loss is counted evenly over each loan's term" />
            </div>
            <h2 style={{ marginTop: 4 }}><span className="step">3</span>Fees Dinio charges the client</h2>
            <div className="form-row">
              <NumField label="Origination" value={orig} onChange={setOrig} suffix="%" placeholder="Leave blank for 0" hint="Of equipment cost, once" />
              <NumField label="Closing" value={closing} onChange={setClosing} suffix="%" placeholder="Leave blank for 0" hint="Of equipment cost, once" />
            </div>
          </div>
        )}
      </div>

      {!hasLoans ? (
        <div className="empty" style={{ padding: '40px 24px' }}>
          <div className="text"><b style={{ fontSize: 16 }}>Nothing to show yet</b><span>{mode === 'custom' ? 'Enter at least one loan, a cost and a term.' : 'Add a closed loan, or turn on pipeline or new loans above.'}</span></div>
        </div>
      ) : (
        <>
          <div className="stat-grid cols-3">
            <div className="card stat accent">
              <span className="label">{isBank ? 'Total fees' : 'Net profit'}</span>
              <span className="mid">{money(sum.total)}</span>
              <span className="sub">{isBank ? 'One time and monthly, combined' : 'After costs'}</span>
            </div>
            <div className="card stat">
              <span className="label">Total loans</span>
              <span className="mid">{totalLoans}</span>
              <span className="sub">Over {periodWord}</span>
            </div>
            <div className="card stat">
              <span className="label">First 12 months</span>
              <span className="mid">{money(sum.firstYear)}</span>
              {!isBank && <span className="sub">Net profit</span>}
            </div>
            {isBank ? (
              <>
                <div className="card stat">
                  <span className="label">One time fees</span>
                  <span className="mid">{money(sum.upfront)}</span>
                  <span className="sub">Origination + closing</span>
                </div>
                <div className="card stat">
                  <span className="label">Monthly referral fees</span>
                  <span className="mid">{money(sum.ongoing)}</span>
                  <span className="sub">Total over {periodWord}</span>
                </div>
                <div className="card stat">
                  <span className="label">Referral fee in {ymLabel(yms[yms.length - 1])}</span>
                  <span className="mid">{money(sum.lastMonthly)}</span>
                </div>
              </>
            ) : (
              <>
                <div className="card stat">
                  <span className="label">{hasFees ? 'Interest and fees earned' : 'Interest earned'}</span>
                  <span className="mid">{money(sum.upfront + sum.ongoing)}</span>
                  <span className="sub">Total over {periodWord}</span>
                </div>
                <div className="card stat">
                  <span className="label">Costs</span>
                  <span className="mid">{money(sum.costOfMoney + sum.badLoans)}</span>
                  <span className="sub">Cost of money + bad loans</span>
                </div>
                <div className="card stat">
                  <span className="label">Most money lent out at once</span>
                  <span className="mid">{money(sum.peakOutstanding)}</span>
                </div>
              </>
            )}
          </div>

          {!isBank && sum.costOfMoney === 0 && sum.badLoans === 0 && (
            <div className="card compare"><small>Net profit leaves out the cost of the money and bad loans until you fill them in.</small></div>
          )}

          <ColumnChart
            title="Income each month"
            yms={yms}
            series={[
              { key: 'one', label: isBank ? 'One time fees' : 'Origination + closing fees', color: COLORS.one, values: cur.rows.map((r) => r.upfront) },
              { key: 'ongoing', label: ongoingLabel, color: COLORS.ongoing, values: cur.rows.map((r) => r.ongoing) },
            ].filter((x) => isBank || x.key === 'ongoing' || hasFees)}
          />
          <LineChart title={isBank ? 'Total fees earned so far' : 'Net profit so far'} label={isBank ? 'Total so far' : 'Net so far'} color={COLORS.one} yms={yms} values={cur.rows.map((r) => r.cumulative)} />

          <div className="section">
            <div className="section-head">
              <h2>The numbers</h2>
              <Seg label="Table detail" value={view} onChange={setView} options={[['month', 'By month'], ['year', 'By year']]} />
            </div>
            <div className="table scroll">
              <div style={{ minWidth: isBank ? 640 : 960 }}>
                <div className={'trow thead pg-cols' + (isBank ? ' bank' : ' direct')}>
                  <span>Period</span><span className="r">{upfrontLabel}</span><span className="r">{ongoingLabel}</span>
                  {!isBank && <><span className="r">Cost of money</span><span className="r">Losses on bad loans</span></>}
                  <span className="r">{isBank ? 'Total' : 'Net profit'}</span><span className="r">Running total</span>
                </div>
                {tableRows.map(({ label, r }, i) => (
                  <div key={label} className={'trow tbody-row pg-cols' + (isBank ? ' bank' : ' direct') + (i % 2 ? ' alt' : '')}>
                    <span>{label}</span><span className="r num">{money(r.upfront)}</span><span className="r num">{money(r.ongoing)}</span>
                    {!isBank && <><span className="r num">{money(r.costOfMoney)}</span><span className="r num">{money(r.badLoans)}</span></>}
                    <span className="r num" style={{ fontWeight: 500 }}>{money(r.net)}</span><span className="r num">{money(r.cumulative)}</span>
                  </div>
                ))}
                <div className={'trow tfoot pg-cols' + (isBank ? ' bank' : ' direct')}>
                  <span>Total</span><span className="r">{money(sum.upfront)}</span><span className="r">{money(sum.ongoing)}</span>
                  {!isBank && <><span className="r">{money(sum.costOfMoney)}</span><span className="r">{money(sum.badLoans)}</span></>}
                  <span className="r">{money(sum.total)}</span><span />
                </div>
              </div>
            </div>
          </div>
        </>
      )}
      <p className="pg-foot">This is a what if tool, not a quote. Dinio staff never quote rates or payments to clients.</p>
    </div>
  );
}
