import { useState } from 'react';
import { calcLoan, dealSplit, depositPercent } from '../lib/calc';
import { fmtDate, localDay, money, pct, rate } from '../lib/format';
import { loansSheet } from '../lib/exports';
import { SORT_OPTIONS, defaultDir, sortRows, type SortKey } from '../lib/sort';
import { downloadXlsx } from '../lib/xlsx';
import { missingInfo, type Loan, type LoanStatus, type Note, type Settings } from '../lib/types';
import { latestNoteByLoan } from '../lib/notes';
import { Chip, PageHead, SortIcon } from '../components/ui';

type Filter = 'All' | LoanStatus;
const FILTERS: Filter[] = ['All', 'Pipeline', 'Closed', 'Dead'];

interface Props {
  loans: Loan[];
  notes: Note[];
  settings: Settings;
  mobile: boolean;
  onAdd: () => void;
  onOpenLoan: (id: string) => void;
}

export function Loans({ loans, notes, settings, mobile, onAdd, onOpenLoan }: Props) {
  const [filter, setFilter] = useState<Filter>('All');
  const nActive = loans.filter((l) => l.status !== 'Dead').length;
  const filtered = filter === 'All' ? loans : loans.filter((l) => l.status === filter);
  // Newest loan number first by default. Loans without a bank number yet sit at the bottom.
  const [sortKey, setSortKey] = useState<SortKey>('num');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const pickSort = (k: SortKey) => { setSortKey(k); setSortDir(defaultDir(k)); };
  // Clicking a column header: the same column flips direction, a new column starts in its natural direction.
  const clickHeader = (k: SortKey) => (k === sortKey ? setSortDir(sortDir === 'asc' ? 'desc' : 'asc') : pickSort(k));
  const rows = sortRows(filtered.map((l) => {
    const c = calcLoan(l, settings);
    const split = l.cost != null ? dealSplit(l.cost, l.depositPct, l.depositAmount) : null;
    const missing = l.status === 'Pipeline' ? missingInfo(l) : [];
    return { l, c, split, missing, financed: split?.financed ?? null, deposit: split?.deposit ?? null, depositPct: l.cost != null ? depositPercent(l.cost, l.depositPct, l.depositAmount) : null };
  }), sortKey, sortDir);
  const latest = latestNoteByLoan(notes);
  // The latest note helps while a loan is being worked on. Once it is closed or dead the note is old news,
  // so it only shows on the loan's own page.
  const latestLine = (l: Loan) => {
    const n = l.status === 'Pipeline' ? latest[l.id] : undefined;
    return n && <small className="latest" title={n.body}><b>{fmtDate(localDay(n.createdAt))}</b>{n.body}</small>;
  };
  const [exporting, setExporting] = useState(false);
  const exportExcel = async () => {
    setExporting(true);
    try { await downloadXlsx('Dinio loans.xlsx', [loansSheet(loans, settings)]); } finally { setExporting(false); }
  };
  const dash = '—';
  const amount = (n: number | null | undefined) => (n == null ? dash : money(n));
  const needs = (missing: string[]) => missing.length > 0 && (
    <small className="needs" title={`Still needed: ${missing.join(', ')}`}>Missing {missing.length} {missing.length === 1 ? 'detail' : 'details'}</small>
  );

  return (
    <div className="screen">
      <PageHead title="Loans" sub={loans.length ? `${nActive} active · ${loans.length - nActive} dead` : 'Every referral, in one place.'}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {loans.length > 0 && <button className="btn btn-secondary" onClick={exportExcel} disabled={exporting}>{exporting ? 'Exporting…' : 'Export to Excel'}</button>}
          <button className="btn btn-primary" onClick={onAdd}><span style={{ fontSize: 18, lineHeight: 1 }}>+</span>Add loan</button>
        </div>
      </PageHead>

      {loans.length === 0 ? (
        <div className="empty">
          <div className="icon">+</div>
          <div className="text">
            <b>No loans yet</b>
            <span>Add your first referral. Fees, payment schedules and billing are worked out automatically.</span>
          </div>
          <button className="btn btn-primary" onClick={onAdd}>Add loan</button>
        </div>
      ) : (
        <>
          <div className="page-head" style={{ alignItems: 'center', gap: 12 }}>
            <div className="seg" role="tablist" aria-label="Filter by status">
              {FILTERS.map((k) => {
                const n = k === 'All' ? loans.length : loans.filter((l) => l.status === k).length;
                return <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{k} {n}</button>;
              })}
            </div>
            {mobile && <div className="sort-bar">
              <label htmlFor="loan-sort">Sort by</label>
              <select id="loan-sort" className="input" value={sortKey} onChange={(e) => pickSort(e.target.value as SortKey)}>
                {SORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              <button type="button" className="btn btn-secondary sort-dir" onClick={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')}
                aria-label={sortDir === 'asc' ? 'Ascending. Switch to descending' : 'Descending. Switch to ascending'}>
                {sortDir === 'asc' ? '↑ Low to high' : '↓ High to low'}
              </button>
            </div>}
            {!mobile && (
              <div className="legend"><i style={{ background: 'var(--calc-head)', border: '1px solid #D3E4EF' }} />Shaded columns are calculated for you</div>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="card no-match">No loans with this status.</div>
          ) : mobile ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {rows.map(({ l, c, missing }) => (
                <div key={l.id} className={'card loan-card' + (l.status === 'Dead' ? ' dead' : '')} onClick={() => onOpenLoan(l.id)}>
                  <div className="loan-card-head">
                    <div><b>{l.client}</b><span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>{l.num ?? 'No loan number yet'}</span>{needs(missing)}{latestLine(l)}</div>
                    <Chip status={l.status} />
                  </div>
                  <div className="loan-card-grid">
                    <div><span>Equipment cost</span><span>{amount(l.cost)}</span></div>
                    <div><span>Monthly payment</span><span style={{ fontWeight: 500 }}>{amount(c?.pmt)}</span></div>
                    <div><span>Closing date</span><span>{fmtDate(l.closingDate)}</span></div>
                    <div><span>Term · Interest</span><span>{l.term == null ? dash : `${l.term} mo`} · {l.rate == null ? dash : rate(l.rate)}</span></div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="table scroll">
              <div style={{ minWidth: 1410 }}>
                <div className="trow thead loan-cols">
                  {([
                    ['num', 'Loan #', ''], ['client', 'Client or company', ''], ['status', 'Status', ''], ['closing', 'Closing date', ''], ['first', 'First payment', ''],
                    ['cost', 'Equipment cost', 'r'], ['depositPct', 'Deposit %', 'r'], ['rate', 'Interest', 'r'], ['term', 'Term', 'r'],
                    ['deposit', 'Deposit $', 'r calc-col'], ['financed', 'Financed', 'r calc-col'], ['pmt', 'Monthly payment', 'r calc-col'],
                  ] as const).map(([k, label, cls]) => (
                    <span key={k} className={cls} aria-sort={sortKey === k ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button type="button" className={'th-sort' + (sortKey === k ? ' on' : '')} onClick={() => clickHeader(k)} title={`Sort by ${label.toLowerCase()}`}>
                        {label}<SortIcon dir={sortKey === k ? sortDir : null} />
                      </button>
                    </span>
                  ))}
                </div>
                {rows.map(({ l, c, split, missing }) => (
                  <div key={l.id} className={'trow tbody-row loan-cols clickable' + (l.status === 'Dead' ? ' dead' : '')} onClick={() => onOpenLoan(l.id)}>
                    <span className="mono" style={{ fontSize: 13, color: 'var(--ink-2)' }}>{l.num ?? dash}</span>
                    <span><span style={{ fontWeight: 500 }}>{l.client}</span>{needs(missing)}{latestLine(l)}</span>
                    <span className="status-cell"><Chip status={l.status} /></span>
                    <span className="date-cell">{fmtDate(l.closingDate)}</span>
                    <span className="date-cell">{fmtDate(l.firstPaymentDate)}</span>
                    <span className="r">{amount(l.cost)}</span>
                    <span className="r">{l.cost == null ? dash : pct(depositPercent(l.cost, l.depositPct, l.depositAmount))}</span>
                    <span className="r">{l.rate == null ? dash : rate(l.rate)}</span>
                    <span className="r">{l.term ?? dash}</span>
                    <span className="r calc-col">{amount(split?.deposit)}</span>
                    <span className="r calc-col">{amount(split?.financed)}</span>
                    <span className="r calc-col" style={{ fontWeight: 500 }}>{amount(c?.pmt)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
