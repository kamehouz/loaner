import { calcLoan, depositPercent } from '../lib/calc';
import { fmtDate, money, rate, ymOf } from '../lib/format';
import { missingInfo, type Loan, type Settings } from '../lib/types';
import { Chip, Kv, PageHead } from '../components/ui';
import { projectionSheets, safeFileName } from '../lib/exports';
import { downloadXlsx } from '../lib/xlsx';

interface Props {
  loans: Loan[];
  loan: Loan | undefined;
  settings: Settings;
  today: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
}

export function Projection({ loans, loan, settings, today, onSelect, onAdd }: Props) {
  const curYm = ymOf(today);

  // Grouped by status and sorted by name, so a long list stays easy to scan.
  const groups = (['Closed', 'Pipeline', 'Dead'] as const)
    .map((status) => ({ status, items: loans.filter((l) => l.status === status).sort((x, y) => x.client.localeCompare(y.client)) }))
    .filter((g) => g.items.length > 0);
  const c = loan ? calcLoan(loan, settings) : null;
  const exportExcel = () => {
    const sheets = loan && projectionSheets(loan, settings);
    if (loan && sheets) void downloadXlsx(safeFileName(`${loan.client}${loan.num ? ' ' + loan.num : ''} projection`), sheets);
  };

  return (
    <div className="screen">
      <PageHead title="Loan projection" sub="Every payment and fee over the life of a loan.">
        {loan && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          {c && <button className="btn btn-secondary" onClick={exportExcel}>Export to Excel</button>}
          <label className="field" style={{ minWidth: 260 }}>Loan
            <select className="input" value={loan.id} onChange={(e) => onSelect(e.target.value)}>
              {groups.map((g) => (
                <optgroup key={g.status} label={`${g.status} (${g.items.length})`}>
                  {g.items.map((l) => <option key={l.id} value={l.id}>{l.client}{l.num ? ` · ${l.num}` : ''}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          </div>
        )}
      </PageHead>

      {loan && !c ? (
        <div className="card panel" style={{ gap: 10 }}>
          <h2>No payment schedule yet</h2>
          <p style={{ fontSize: 14.5, color: 'var(--ink-2)', lineHeight: 1.5 }}>
            {loan.client} is still missing: {missingInfo(loan).filter((m) => m !== 'loan number' && m !== 'closing date').join(', ')}.
            Once the bank confirms them, add them with Edit loan and the payments and fees appear here.
          </p>
        </div>
      ) : loan && c ? (
        <>
          <div className="panel-grid wide">
            <div className="card panel" style={{ gap: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><h2>Summary</h2><Chip status={loan.status} /></div>
              <div className="summary-items">
                {([
                  ['Client', loan.client],
                  ['Equipment cost', money(loan.cost ?? 0)],
                  ['Deposit', `${money(c.deposit)} (${depositPercent(loan.cost ?? 0, loan.depositPct, loan.depositAmount)}%)`],
                  ['Financed amount', money(c.financed)],
                  ['Interest', rate(loan.rate ?? 0)],
                  ['Term', `${loan.term} months`],
                  ['Monthly payment', money(c.pmt)],
                ] as const).map(([k, v]) => <div key={k}><span>{k}</span><span>{v}</span></div>)}
              </div>
            </div>
            <div className="card panel">
              <h2>Fees</h2>
              <Kv k="Origination fee" v={money(c.orig)} />
              <Kv k="Closing fee" v={money(c.legal)} />
              <Kv k="Referral fee, life of loan" v={money(c.refTotal)} />
              <div className="fee-total"><span>Total fees</span><span>{money(c.totalFees)}</span></div>
            </div>
          </div>

          <div className="section">
            <div className="section-head">
              <h2>Payment schedule</h2>
              <span className="legend"><i style={{ background: 'var(--blue-focus)' }} />Current month</span>
            </div>
            <div className="table scroll">
              <div style={{ minWidth: 760 }}>
                <div className="trow thead sched-cols">
                  <span>Pmt #</span><span>Pmt date</span><span className="r">Principal</span><span className="r">Interest</span><span className="r">P&amp;I payment</span><span className="r">Balance</span><span className="r">Referral fee</span>
                </div>
                {c.rows.map((r) => {
                  const current = r.ym === curYm;
                  return (
                    <div key={r.n} className={'trow tbody-row sched-cols' + (current ? ' current' : r.n % 2 ? '' : ' alt')}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{r.n}{current && <span className="now-tag">Now</span>}</span>
                      <span>{fmtDate(r.date)}</span>
                      <span className="r">{money(r.principal)}</span>
                      <span className="r">{money(r.interest)}</span>
                      <span className="r">{money(r.payment)}</span>
                      <span className="r">{money(r.balance)}</span>
                      <span className="r ref">{money(r.referral)}</span>
                    </div>
                  );
                })}
                <div className="trow tfoot sched-cols">
                  <span>Total</span><span />
                  <span className="r">{money(c.totals.principal)}</span>
                  <span className="r">{money(c.totals.interest)}</span>
                  <span className="r">{money(c.totals.payment)}</span>
                  <span className="r">—</span>
                  <span className="r ref">{money(c.totals.referral)}</span>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="empty" style={{ padding: '48px 24px', gap: 12 }}>
          <div className="text"><b style={{ fontSize: 16 }}>Nothing to project yet</b><span>Add a loan to see its payments and fees.</span></div>
          <button className="btn btn-primary" onClick={onAdd}>Add loan</button>
        </div>
      )}
    </div>
  );
}
