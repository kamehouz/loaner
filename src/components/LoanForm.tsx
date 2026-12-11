import { useState } from 'react';
import { calc, dealSplit } from '../lib/calc';
import { addMonths, fmtDate, isEmail, isIsoDate, money, num, plainAmount, r2, todayIso } from '../lib/format';
import type { Loan, LoanInput, LoanStatus, Settings } from '../lib/types';

interface FormState {
  /** The bank's loan number */
  loanNumber: string;
  client: string;
  status: LoanStatus;
  /** ISO yyyy-mm-dd from the date picker, or '' */
  closing: string;
  /** ISO yyyy-mm-dd from the date picker, or '' */
  first: string;
  /** Once the first payment date is typed, stop deriving it from the closing date. */
  firstTouched: boolean;
  cost: string;
  /** Whether the deposit is typed as a percent or as a fixed dollar amount */
  depositMode: 'pct' | 'amount';
  depositPct: string;
  depositAmount: string;
  rate: string;
  term: string;
  rimcoName: string;
  rimcoEmail: string;
  tucoopName: string;
  tucoopEmail: string;
}

const fromLoan = (l: Loan | null): FormState => l
  ? {
    loanNumber: l.num ?? '', client: l.client, status: l.status,
    closing: l.closingDate ?? '', first: l.firstPaymentDate ?? '', firstTouched: !!l.firstPaymentDate,
    cost: l.cost != null ? plainAmount(l.cost) : '', depositMode: l.depositAmount != null ? 'amount' : 'pct', depositPct: String(l.depositPct), depositAmount: l.depositAmount != null ? plainAmount(l.depositAmount) : '', rate: l.rate != null ? String(l.rate) : '', term: l.term != null ? String(l.term) : '',
    rimcoName: l.rimcoName ?? '', rimcoEmail: l.rimcoEmail ?? '', tucoopName: l.tucoopName ?? '', tucoopEmail: l.tucoopEmail ?? '',
  }
  : { loanNumber: '', client: '', status: 'Pipeline', closing: '', first: '', firstTouched: false, cost: '', depositMode: 'pct', depositPct: '0', depositAmount: '', rate: '', term: '', rimcoName: '', rimcoEmail: '', tucoopName: '', tucoopEmail: '' };

const validTerm = (s: string) => { const t = Number(s); return Number.isInteger(t) && t >= 1 && t <= 600; };

/**
 * Pipeline and dead loans only need a client: the bank hasn't confirmed the rest yet, so a
 * detail can be left blank, but one that is typed must still make sense.
 * A closed loan needs every detail.
 */
function validate(f: FormState) {
  const closed = f.status === 'Closed';
  const bad = (value: string, valid: boolean) => (closed || value.trim() !== '') && !valid;
  return {
    client: !f.client.trim(),
    loanNumber: closed && !f.loanNumber.trim(),
    closing: bad(f.closing, isIsoDate(f.closing)),
    first: bad(f.first, isIsoDate(f.first)),
    cost: bad(f.cost, num(f.cost) > 0),
    // A percent has to be 0 to 100; a fixed amount can't be more than the equipment cost (when that is known).
    deposit: f.depositMode === 'pct'
      ? f.depositPct.trim() !== '' && !(num(f.depositPct) >= 0 && num(f.depositPct) <= 100)
      : f.depositAmount.trim() !== '' && !(num(f.depositAmount) >= 0 && (!(num(f.cost) > 0) || num(f.depositAmount) <= num(f.cost))),
    rate: bad(f.rate, num(f.rate) >= 0),
    term: bad(f.term, validTerm(f.term)),
    // Contacts are never required, but an email that is typed has to look like one.
    rimcoEmail: f.rimcoEmail.trim() !== '' && !isEmail(f.rimcoEmail),
    tucoopEmail: f.tucoopEmail.trim() !== '' && !isEmail(f.tucoopEmail),
  };
}

interface Props {
  loan: Loan | null;
  settings: Settings;
  onClose: () => void;
  onSave: (input: LoanInput) => Promise<void>;
}

export function LoanForm({ loan, settings, onClose, onSave }: Props) {
  const [f, setF] = useState<FormState>(() => fromLoan(loan));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const set = (patch: Partial<FormState>) => setF((s) => ({ ...s, ...patch }));
  const err = tried ? validate(f) : null;
  const closed = f.status === 'Closed';

  const statuses: LoanStatus[] = loan ? ['Pipeline', 'Closed', 'Dead'] : ['Pipeline', 'Closed'];

  const onClosing = (v: string) => {
    set(isIsoDate(v) && !f.firstTouched ? { closing: v, first: addMonths(v, 1) } : { closing: v });
  };

  // Switching between % and $ carries the typed value across, using the equipment cost.
  const setDepositMode = (mode: 'pct' | 'amount') => {
    if (mode === f.depositMode) return;
    if (mode === 'amount') {
      const p = num(f.depositPct) || 0;
      set({ depositMode: mode, depositAmount: cost > 0 && p > 0 ? plainAmount(r2((cost * p) / 100)) : '' });
    } else {
      const a = num(f.depositAmount) || 0;
      set({ depositMode: mode, depositPct: cost > 0 && a > 0 ? String(r2((a / cost) * 100)) : '0' });
    }
  };

  // The preview shows whatever can be worked out so far.
  const cost = num(f.cost), rate = num(f.rate), term = Number(f.term);
  const pctMode = f.depositMode === 'pct';
  const depositPct = pctMode ? num(f.depositPct) || 0 : 0;
  const depositAmount = !pctMode && f.depositAmount.trim() !== '' ? num(f.depositAmount) || 0 : null;
  const split = cost > 0 ? dealSplit(cost, depositPct, depositAmount) : null;
  const payment = cost > 0 && rate >= 0 && validTerm(f.term)
    ? calc({ cost, depositPct, depositAmount, rate, term, firstPaymentDate: todayIso() }, settings).pmt
    : null;

  const save = async () => {
    setTried(true);
    if (Object.values(validate(f)).some(Boolean)) return;
    setBusy(true);
    setSaveError('');
    const filled = (s: string) => s.trim() !== '';
    try {
      await onSave({
        num: f.loanNumber.trim() || null,
        client: f.client.trim(), status: f.status,
        closingDate: isIsoDate(f.closing) ? f.closing : null, firstPaymentDate: isIsoDate(f.first) ? f.first : null,
        cost: filled(f.cost) ? r2(cost) : null, depositPct, depositAmount: depositAmount != null ? r2(depositAmount) : null,
        rate: filled(f.rate) ? rate : null, term: filled(f.term) ? term : null,
        rimcoName: f.rimcoName.trim() || null, rimcoEmail: f.rimcoEmail.trim() || null,
        tucoopName: f.tucoopName.trim() || null, tucoopEmail: f.tucoopEmail.trim() || null,
      });
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save the loan.');
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="loan-form-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div><h2 id="loan-form-title">{loan ? 'Edit loan' : 'Add a loan'}</h2><p>Just the basics. We'll work out the rest.</p></div>
          <button className="modal-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <label className="field">Client or company
            <input className="input" autoFocus value={f.client} onChange={(e) => set({ client: e.target.value })} placeholder="e.g. Harbor Logistics Ltd" />
            {err?.client && <span className="field-error">Add a client or company name.</span>}
          </label>

          <div className="field">Status
            <div className="seg seg-form" role="radiogroup" aria-label="Status">
              {statuses.map((s) => <button key={s} type="button" role="radio" aria-checked={f.status === s} className={f.status === s ? 'on' : ''} onClick={() => set({ status: s })}>{s}</button>)}
            </div>
            <span className="field-hint">
              {closed ? 'A closed loan needs every detail below.' : 'Only the client is needed for now. Add the rest as the bank confirms it.'}
            </span>
          </div>

          <label className="field">Loan number
            <input className="input" value={f.loanNumber} onChange={(e) => set({ loanNumber: e.target.value })} placeholder="The bank's loan number" />
            {err?.loanNumber
              ? <span className="field-error">Add the bank's loan number to close this loan.</span>
              : <span className="field-hint">{closed ? 'As issued by the bank.' : 'Add it once the bank assigns one.'}</span>}
          </label>

          <div className="form-row">
            <label className="field">Closing date
              <input className="input num" type="date" value={f.closing} onChange={(e) => onClosing(e.target.value)} />
              {err?.closing
                ? <span className="field-error">Pick the closing date.</span>
                : <span className="field-hint">{isIsoDate(f.closing) ? fmtDate(f.closing) : closed ? 'Pick it from the calendar.' : 'Optional. An expected date is fine.'}</span>}
            </label>
            <label className="field">First payment date
              <input className="input num" type="date" value={f.first} onChange={(e) => set({ first: e.target.value, firstTouched: true })} />
              {err?.first
                ? <span className="field-error">Pick the first payment date.</span>
                : <span className="field-hint">{isIsoDate(f.first) ? `${fmtDate(f.first)}. ` : ''}One month after closing, unless you change it.</span>}
            </label>
          </div>

          <div className="form-row">
            <label className="field">Equipment cost
              <span className="affix"><span>$</span><input value={f.cost} onChange={(e) => set({ cost: e.target.value })} onBlur={() => cost > 0 && set({ cost: plainAmount(cost) })} inputMode="decimal" placeholder="0.00" /></span>
              {err?.cost && <span className="field-error">Enter the equipment cost.</span>}
            </label>
            <div className="field">
              <label htmlFor="deposit-input">Deposit</label>
              <span className="affix">
                {!pctMode && <span>$</span>}
                {pctMode
                  ? <input id="deposit-input" value={f.depositPct} onChange={(e) => set({ depositPct: e.target.value })} inputMode="decimal" placeholder="0" />
                  : <input id="deposit-input" value={f.depositAmount} onChange={(e) => set({ depositAmount: e.target.value })} onBlur={() => num(f.depositAmount) > 0 && set({ depositAmount: plainAmount(num(f.depositAmount)) })} inputMode="decimal" placeholder="0.00" />}
                <div className="mini-seg" role="radiogroup" aria-label="Deposit type">
                  <button type="button" role="radio" aria-checked={pctMode} className={pctMode ? 'on' : ''} onClick={() => setDepositMode('pct')} aria-label="Percent of equipment cost">%</button>
                  <button type="button" role="radio" aria-checked={!pctMode} className={!pctMode ? 'on' : ''} onClick={() => setDepositMode('amount')} aria-label="Fixed dollar amount">$</button>
                </div>
              </span>
              {err?.deposit
                ? <span className="field-error">{pctMode ? 'Enter a percent from 0 to 100.' : 'Enter an amount that is no more than the equipment cost.'}</span>
                : <span className="field-hint">{pctMode ? 'Percent of the equipment cost' : 'A fixed amount, like $8,000'}</span>}
            </div>
          </div>

          <div className="form-row">
            <label className="field">Interest rate
              <span className="affix"><input value={f.rate} onChange={(e) => set({ rate: e.target.value })} inputMode="decimal" placeholder="8.99" /><span>%</span></span>
              {err?.rate && <span className="field-error">Enter the interest rate.</span>}
            </label>
            <label className="field">Term
              <span className="affix"><input value={f.term} onChange={(e) => set({ term: e.target.value.replace(/[^0-9]/g, '') })} inputMode="numeric" placeholder="60" /><span>months</span></span>
              {err?.term && <span className="field-error">Enter a whole number of months, from 1 to 600.</span>}
            </label>
          </div>

          <div className="preview">
            <div><span>Deposit</span><span>{split ? money(split.deposit) : '—'}</span></div>
            <div><span>Financed</span><span>{split ? money(split.financed) : '—'}</span></div>
            <div><span>Monthly payment</span><span>{payment != null ? money(payment) : '—'}</span></div>
          </div>

          <div className="form-section">
            <div className="form-section-head"><b>Contacts</b><span>Optional. Keep who to reach on file.</span></div>
            <div className="contact-grid">
              <div className="contact-card">
                <h3>Rimco contact</h3>
                <label className="field">Name
                  <input className="input" value={f.rimcoName} onChange={(e) => set({ rimcoName: e.target.value })} placeholder="Full name" autoComplete="off" />
                </label>
                <label className="field">Email
                  <input className={'input' + (err?.rimcoEmail ? ' invalid' : '')} type="email" inputMode="email" value={f.rimcoEmail} onChange={(e) => set({ rimcoEmail: e.target.value })} placeholder="name@company.com" autoComplete="off" />
                  {err?.rimcoEmail && <span className="field-error">Check the email address.</span>}
                </label>
              </div>
              <div className="contact-card">
                <h3>Tu Coop contact</h3>
                <label className="field">Name
                  <input className="input" value={f.tucoopName} onChange={(e) => set({ tucoopName: e.target.value })} placeholder="Full name" autoComplete="off" />
                </label>
                <label className="field">Email
                  <input className={'input' + (err?.tucoopEmail ? ' invalid' : '')} type="email" inputMode="email" value={f.tucoopEmail} onChange={(e) => set({ tucoopEmail: e.target.value })} placeholder="name@company.com" autoComplete="off" />
                  {err?.tucoopEmail && <span className="field-error">Check the email address.</span>}
                </label>
              </div>
            </div>
          </div>
          {saveError && <div className="error-note" role="alert">{saveError}</div>}
        </div>
        <div className="modal-foot">
          <button className="btn btn-secondary" style={{ fontSize: 14.5, padding: '0 18px' }} onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" style={{ padding: '0 20px' }} onClick={save} disabled={busy}>{loan ? 'Save changes' : 'Add loan'}</button>
        </div>
      </div>
    </div>
  );
}
