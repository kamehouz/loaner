import { useCallback, useEffect, useRef, useState } from 'react';
import { openedFromRecoveryLink, store, type Session } from './data';
import { todayIso, ymOf, type YM } from './lib/format';
import { billingKey, type BillingRecord, type Loan, type LoanInput, type Note, type Settings } from './lib/types';
import { LoanForm } from './components/LoanForm';
import { Logo, Toast, useIsMobile } from './components/ui';
import { Billing } from './screens/Billing';
import { LoanDetail } from './screens/LoanDetail';
import { Loans } from './screens/Loans';
import { Login, SetPassword } from './screens/Login';
import { Overview } from './screens/Overview';
import { Playground } from './screens/Playground';
import { Projection } from './screens/Projection';
import { SettingsScreen } from './screens/SettingsScreen';

type Screen = 'overview' | 'loans' | 'detail' | 'projection' | 'playground' | 'billing' | 'settings';
const NAV: { key: Screen; label: string; short: string }[] = [
  { key: 'overview', label: 'Overview', short: 'Overview' },
  { key: 'loans', label: 'Loans', short: 'Loans' },
  { key: 'projection', label: 'Loan Projection', short: 'Projection' },
  { key: 'playground', label: 'Playground', short: 'Playground' },
  { key: 'billing', label: 'Billing', short: 'Billing' },
];

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovering, setRecovering] = useState(openedFromRecoveryLink);
  useEffect(() => {
    store.getSession().then(setSession);
    const offSession = store.onSessionChange(setSession);
    const offRecovery = store.onPasswordRecovery(() => setRecovering(true));
    return () => { offSession(); offRecovery(); };
  }, []);

  if (session === undefined) return <div className="loading">Loading…</div>;
  if (!session) return <Login />;
  if (recovering) {
    return <SetPassword email={session.email} onDone={() => {
      setRecovering(false);
      window.history.replaceState(null, '', window.location.pathname);
    }} />;
  }
  return <Tracker session={session} />;
}

interface Data {
  loans: Loan[];
  records: Record<string, BillingRecord>;
  settings: Settings;
  /** Every note on every loan, newest first */
  notes: Note[];
}

function Tracker({ session }: { session: Session }) {
  const mobile = useIsMobile();
  const today = todayIso();
  const currentYm = ymOf(today);

  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState('');
  const [screen, setScreen] = useState<Screen>('overview');
  const [ym, setYm] = useState<YM>(currentYm);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [projId, setProjId] = useState<string | null>(null);
  const [form, setForm] = useState<{ loan: Loan | null } | null>(null);
  const [confirmDead, setConfirmDead] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      // Notes are optional: if their table isn't set up yet, the rest of the app still loads.
      const [loans, billing, settings, notes] = await Promise.all([store.listLoans(), store.listBilling(), store.getSettings(), store.listNotes().catch(() => [] as Note[])]);
      const records = Object.fromEntries(billing.map((r) => [billingKey(r.loanId, r.kind, r.period), r]));
      setData({ loans, records, settings, notes });
      setLoadError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const flash = (msg: string) => {
    window.clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = window.setTimeout(() => setToast(''), 2400);
  };
  const go = (s: Screen) => { setScreen(s); window.scrollTo(0, 0); };
  const openLoan = (id: string) => { setDetailId(id); go('detail'); };

  const replaceLoan = (loan: Loan) => setData((d) => d && { ...d, loans: d.loans.map((l) => (l.id === loan.id ? loan : l)) });
  const updateLoan = async (id: string, patch: Partial<LoanInput>) => replaceLoan(await store.updateLoan(id, patch));

  const saveLoan = async (input: LoanInput) => {
    const editing = form?.loan;
    if (editing) {
      await updateLoan(editing.id, input);
      flash('Loan updated');
    } else {
      const loan = await store.createLoan(input);
      setData((d) => d && { ...d, loans: [...d.loans, loan] });
      if (!projId) setProjId(loan.id);
      flash(`${loan.client} added`);
    }
    setForm(null);
  };

  const saveBilling = async (rec: BillingRecord) => {
    const key = billingKey(rec.loanId, rec.kind, rec.period);
    const prev = data?.records[key];
    // Optimistic: billed rows turn green straight away; roll back if the save fails.
    setData((d) => d && { ...d, records: { ...d.records, [key]: rec } });
    try {
      await store.saveBilling(rec);
    } catch (e) {
      setData((d) => {
        if (!d) return d;
        const records = { ...d.records };
        if (prev) records[key] = prev; else delete records[key];
        return { ...d, records };
      });
      flash(`Couldn't save: ${e instanceof Error ? e.message : e}`);
    }
  };

  const deleteLoan = async (loan: Loan) => {
    setConfirmDelete(false);
    try {
      await store.deleteLoan(loan.id);
    } catch (e) {
      flash(`Couldn't delete: ${e instanceof Error ? e.message : e}`);
      return;
    }
    // Drop the loan and everything attached to it from the screen too.
    setData((d) => d && {
      ...d,
      loans: d.loans.filter((l) => l.id !== loan.id),
      notes: d.notes.filter((n) => n.loanId !== loan.id),
      records: Object.fromEntries(Object.entries(d.records).filter(([, r]) => r.loanId !== loan.id)),
    });
    if (projId === loan.id) setProjId(null);
    setDetailId(null);
    go('loans');
    flash(`${loan.client} deleted`);
  };

  const addNote = async (loanId: string, body: string) => {
    const note = await store.addNote(loanId, body);
    setData((d) => d && { ...d, notes: [note, ...d.notes] });
  };
  const deleteNote = async (id: string) => {
    await store.deleteNote(id);
    setData((d) => d && { ...d, notes: d.notes.filter((n) => n.id !== id) });
    flash('Note deleted');
  };

  const saveSettings = async (s: Settings) => {
    const settings = await store.saveSettings(s);
    setData((d) => d && { ...d, settings });
    flash('Settings saved');
  };

  const navScreen = screen === 'detail' ? 'loans' : screen;
  const loans = data?.loans ?? [];
  const detailLoan = loans.find((l) => l.id === detailId);
  const projLoan = loans.find((l) => l.id === projId) ?? loans.find((l) => l.status !== 'Dead') ?? loans[0];

  let body;
  if (loadError) {
    body = (
      <div className="error-note" role="alert">
        Couldn't load your data: {loadError}{' '}
        <button className="link" onClick={load}>Try again</button>
      </div>
    );
  } else if (!data) {
    body = <div className="loading">Loading…</div>;
  } else if (screen === 'overview') {
    body = <Overview loans={loans} settings={data.settings} today={today} ym={ym} currentYm={currentYm} onMonth={setYm} onOpenLoan={openLoan} mobile={mobile} />;
  } else if (screen === 'loans' || (screen === 'detail' && !detailLoan)) {
    body = <Loans loans={loans} notes={data.notes} settings={data.settings} mobile={mobile} onAdd={() => setForm({ loan: null })} onOpenLoan={openLoan} />;
  } else if (screen === 'detail' && detailLoan) {
    body = (
      <LoanDetail
        loan={detailLoan} settings={data.settings} today={today}
        onBack={() => go('loans')}
        onProjection={() => { setProjId(detailLoan.id); go('projection'); }}
        onEdit={() => setForm({ loan: detailLoan })}
        onMarkDead={() => setConfirmDead(true)}
        onDelete={() => setConfirmDelete(true)}
        notes={data.notes.filter((n) => n.loanId === detailLoan.id)}
        onAddNote={(body) => addNote(detailLoan.id, body)}
        onDeleteNote={deleteNote}
        onRestore={() => updateLoan(detailLoan.id, { status: 'Pipeline' }).then(() => flash(`${detailLoan.client} moved back to pipeline`), (e) => flash(`Couldn't save: ${e.message}`))}
      />
    );
  } else if (screen === 'projection') {
    body = <Projection loans={loans} loan={projLoan} settings={data.settings} today={today} onSelect={setProjId} onAdd={() => setForm({ loan: null })} />;
  } else if (screen === 'playground') {
    body = <Playground loans={loans} settings={data.settings} today={today} />;
  } else if (screen === 'billing') {
    body = <Billing loans={loans} records={data.records} settings={data.settings} today={today} ym={ym} currentYm={currentYm} mobile={mobile} onMonth={setYm} onSave={saveBilling} onCopied={flash} />;
  } else {
    body = <SettingsScreen settings={data.settings} onSave={saveSettings} />;
  }

  return (
    <div className={mobile ? 'mobile' : undefined}>
      {store.demo && <div className="demo-banner">Demo with sample loans. Try anything: changes stay in your browser only and never reach the real tracker.</div>}
      <div className="shell">
        {!mobile && (
          <aside className="sidebar">
            <div className="brand"><Logo size={34} /><div className="brand-text"><b>Dinio Capital</b><span>Loan Tracker</span></div></div>
            <nav className="side-nav">
              {NAV.map((n) => <button key={n.key} className={navScreen === n.key ? 'on' : ''} aria-current={navScreen === n.key ? 'page' : undefined} onClick={() => go(n.key)}>{n.label}</button>)}
            </nav>
            <div className="side-foot">
              <span className="who" title={session.email}>{session.email}</span>
              <button className="link" onClick={() => go('settings')} style={screen === 'settings' ? { fontWeight: 600 } : undefined}>Settings</button>
              <button className="link" onClick={() => store.signOut()}>Sign out</button>
            </div>
          </aside>
        )}
        <div className="content">
          {mobile && (
            <header className="topbar">
              <Logo size={30} />
              <b>Dinio Capital</b>
              <button className="link" onClick={() => go('settings')}>Settings</button>
              <button className="link" onClick={() => store.signOut()}>Sign out</button>
            </header>
          )}
          <main className="main">{body}</main>
        </div>
        {mobile && (
          <nav className="tabbar">
            {NAV.map((n) => <button key={n.key} className={navScreen === n.key ? 'on' : ''} aria-current={navScreen === n.key ? 'page' : undefined} onClick={() => go(n.key)}><i />{n.short}</button>)}
          </nav>
        )}
      </div>

      {form && data && <LoanForm loan={form.loan} settings={data.settings} onClose={() => setForm(null)} onSave={saveLoan} />}

      {confirmDead && detailLoan && (
        <div className="overlay">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dead-title">
            <h2 id="dead-title">Mark {detailLoan.client} as dead?</h2>
            <p>The loan stays in your records but is left out of billing and totals. You can move it back to pipeline later.</p>
            <div className="dialog-actions">
              <button className="btn btn-secondary" style={{ fontSize: 14.5, padding: '0 18px' }} onClick={() => setConfirmDead(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={() => {
                setConfirmDead(false);
                updateLoan(detailLoan.id, { status: 'Dead' }).then(() => flash(`${detailLoan.client} marked dead`), (e) => flash(`Couldn't save: ${e.message}`));
              }}>Mark as dead</button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && detailLoan && data && (() => {
        const mine = Object.values(data.records).filter((r) => r.loanId === detailLoan.id);
        const billed = mine.filter((r) => r.billed).length;
        const noteCount = data.notes.filter((n) => n.loanId === detailLoan.id).length;
        const attached = [
          noteCount > 0 && `${noteCount} ${noteCount === 1 ? 'note' : 'notes'}`,
          mine.length > 0 && `${mine.length} billing ${mine.length === 1 ? 'entry' : 'entries'}`,
        ].filter(Boolean);
        return (
          <div className="overlay">
            <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title">
              <h2 id="delete-title">Delete {detailLoan.client} permanently?</h2>
              <p>
                This removes the loan{attached.length > 0 ? `, along with its ${attached.join(' and ')},` : ''} for good. It can't be undone.
              </p>
              {billed > 0 && (
                <div className="dialog-warn">
                  {billed} {billed === 1 ? 'fee is' : 'fees are'} marked as billed. Their invoice numbers and dates will be lost too.
                </div>
              )}
              <div className="dialog-extra">
                {detailLoan.status !== 'Dead'
                  ? <button className="link" onClick={() => {
                    setConfirmDelete(false);
                    updateLoan(detailLoan.id, { status: 'Dead' }).then(() => flash(`${detailLoan.client} marked dead`), (e) => flash(`Couldn't save: ${e.message}`));
                  }}>Mark as dead instead</button>
                  : <span />}
                <div className="dialog-actions">
                  <button className="btn btn-secondary" style={{ fontSize: 14.5, padding: '0 18px' }} onClick={() => setConfirmDelete(false)}>Cancel</button>
                  <button className="btn btn-danger" onClick={() => deleteLoan(detailLoan)}>Delete permanently</button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {toast && <Toast message={toast} />}
    </div>
  );
}
