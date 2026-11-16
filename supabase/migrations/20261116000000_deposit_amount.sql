-- A deposit can now be a fixed dollar amount (for example $8,000) instead of a percent.
-- When deposit_amount is filled in it is used and deposit_pct is ignored; when it is blank
-- the percent works exactly as before.
--
-- Run once. Safe to run again. Only adds a column: nothing existing is changed or removed.

alter table public.tracker_loans
  add column if not exists deposit_amount numeric(14, 2) check (deposit_amount is null or deposit_amount >= 0);
