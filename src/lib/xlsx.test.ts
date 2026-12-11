import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { excelDate, workbookFiles } from './xlsx';
import { loansSheet, projectionSheets, safeFileName } from './exports';
import { SAMPLE_LOANS } from './sample';
import { DEFAULT_SETTINGS } from './types';
import { isIsoDate } from './format';

describe('excel export', () => {
  it('turns dates into Excel day numbers', () => {
    expect(excelDate('1900-03-01')).toBe(61);
    expect(excelDate('2026-10-20')).toBe(46315);
  });

  it('builds a workbook with one row per loan plus a header', () => {
    const sheet = loansSheet(SAMPLE_LOANS, DEFAULT_SETTINGS);
    expect(sheet.rows.length).toBe(SAMPLE_LOANS.length + 1);
    expect(sheet.rows[0]).toContain('Closing fee');
    const files = workbookFiles([sheet]);
    const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
    const back = unzipSync(zipped);
    const xml = strFromU8(back['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('Client A');
    expect(xml).toContain('<v>38127.43</v>');
  });

  it('exports the projection with the right referral total', () => {
    const sheets = projectionSheets(SAMPLE_LOANS[0], DEFAULT_SETTINGS)!;
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Payment schedule']);
    expect(sheets[1].rows.length).toBe(1 + 60 + 1);
    expect(sheets[1].rows.at(-1)!.at(-1)).toEqual({ money: 486.52 });
  });

  it('escapes text and makes safe file names', () => {
    const xml = workbookFiles([{ name: 'A/B', rows: [['x'], ['Smith & <Co>']] }])['xl/worksheets/sheet1.xml'];
    expect(xml).toContain('Smith &amp; &lt;Co&gt;');
    expect(safeFileName('Client: A/B')).toBe('Client A B.xlsx');
  });

  it('accepts only real picker dates', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('')).toBe(false);
  });
});

import { sortRows } from './sort';
import { calcLoan } from './calc';

describe('loan sorting', () => {
  const rows = SAMPLE_LOANS.map((l) => ({ l, c: calcLoan(l, DEFAULT_SETTINGS), financed: l.cost, deposit: null, depositPct: null }));
  const ids = (k: Parameters<typeof sortRows>[1], d: 'asc' | 'desc') => sortRows(rows, k, d).map((r) => r.l.id).join('');

  it('sorts by cost either way', () => {
    expect(ids('cost', 'desc')).toBe('badc');
    expect(ids('cost', 'asc')).toBe('cdab');
  });
  it('sorts by client name and closing date', () => {
    expect(ids('client', 'asc')).toBe('abcd');
    expect(ids('closing', 'asc')).toBe('dabc');
  });
  it('keeps loans with no value at the bottom in both directions', () => {
    const withGap = [...rows, { l: { ...SAMPLE_LOANS[0], id: 'z', client: 'Zed', cost: null }, c: null, financed: null, deposit: null, depositPct: null }];
    expect(sortRows(withGap, 'cost', 'asc').at(-1)!.l.id).toBe('z');
    expect(sortRows(withGap, 'cost', 'desc').at(-1)!.l.id).toBe('z');
  });
});

import { money } from './format';
describe('money', () => {
  it('puts the minus sign before the dollar sign', () => {
    expect(money(-17185.96)).toBe('-$17,185.96');
    expect(money(38127.43)).toBe('$38,127.43');
    expect(money(0)).toBe('$0.00');
  });
});
