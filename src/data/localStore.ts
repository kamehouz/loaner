import { SAMPLE_LOANS, SAMPLE_NOTES } from '../lib/sample';
import { billingKey, DEFAULT_SETTINGS, type BillingRecord, type Loan, type Note, type Settings } from '../lib/types';
import type { DataStore, Session } from './store';

const KEY = 'dinio-tracker-demo-v1';

interface Saved {
  session: Session | null;
  loans: Loan[];
  notes: Note[];
  billing: Record<string, BillingRecord>;
  settings: Settings;
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.loans)) return { session: null, notes: [], billing: {}, settings: DEFAULT_SETTINGS, ...s };
  } catch {
    // Storage unavailable or corrupt: start from the sample data.
  }
  return { session: null, loans: SAMPLE_LOANS, notes: SAMPLE_NOTES, billing: {}, settings: DEFAULT_SETTINGS };
}

/**
 * Demo store: sample data saved in this browser only. Used when no Supabase
 * project is configured, so the app can be tried and developed without a backend.
 */
export function createLocalStore({ autoSignIn = false } = {}): DataStore {
  let db = load();
  // On the shared demo link, skip the sign in screen and go straight to the app.
  if (autoSignIn && !db.session) db.session = { email: 'Demo partner' };
  const listeners = new Set<(s: Session | null) => void>();
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* ignore */ }
  };

  const checkNumberFree = (num: string | null, selfId: string | null) => {
    if (num && db.loans.some((l) => l.num === num && l.id !== selfId)) throw new Error('Another loan already has that loan number.');
  };

  return {
    demo: true,
    async getSession() { return db.session; },
    onSessionChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    async signIn(email, password) {
      if (!email.trim() || !password) return { error: 'Enter your email and password.' };
      db.session = { email: email.trim() };
      save();
      listeners.forEach((l) => l(db.session));
      return {};
    },
    async signOut() {
      db.session = null;
      save();
      listeners.forEach((l) => l(null));
    },

    async deleteLoan(id) {
      db = {
        ...db,
        loans: db.loans.filter((l) => l.id !== id),
        notes: db.notes.filter((n) => n.loanId !== id),
        billing: Object.fromEntries(Object.entries(db.billing).filter(([, r]) => r.loanId !== id)),
      };
      save();
    },

    async requestPasswordReset() { return {}; },
    async updatePassword() { return {}; },
    onPasswordRecovery() { return () => {}; },

    async listLoans() { return db.loans; },
    async createLoan(input) {
      checkNumberFree(input.num, null);
      const loan: Loan = { id: 'l' + Date.now(), ...input };
      db = { ...db, loans: [...db.loans, loan] };
      save();
      return loan;
    },
    async updateLoan(id, patch) {
      if (patch.num !== undefined) checkNumberFree(patch.num, id);
      let updated: Loan | undefined;
      db = { ...db, loans: db.loans.map((l) => (l.id === id ? (updated = { ...l, ...patch }) : l)) };
      if (!updated) throw new Error('Loan not found');
      save();
      return updated;
    },

    async listNotes() { return [...db.notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); },
    async addNote(loanId, body) {
      const note: Note = { id: 'n' + Date.now() + Math.random().toString(36).slice(2, 6), loanId, body, author: db.session?.email ?? 'Demo partner', createdAt: new Date().toISOString() };
      db = { ...db, notes: [note, ...db.notes] };
      save();
      return note;
    },
    async deleteNote(id) {
      db = { ...db, notes: db.notes.filter((n) => n.id !== id) };
      save();
    },

    async listBilling() { return Object.values(db.billing); },
    async saveBilling(rec) {
      db = { ...db, billing: { ...db.billing, [billingKey(rec.loanId, rec.kind, rec.period)]: rec } };
      save();
      return rec;
    },

    async getSettings() { return db.settings; },
    async saveSettings(s) {
      db = { ...db, settings: s };
      save();
      return s;
    },
  };
}
