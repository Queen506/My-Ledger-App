# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Language

ให้ตอบกลับและอธิบายทุกอย่างเป็นภาษาไทยเสมอ (ยกเว้นชื่อตัวแปร โค้ด และคำสั่งทางเทคนิค)

## Overview

A personal income/expense ledger web app (UI text and code comments are in Thai). It's a no-build static site served from Firebase Hosting (project `ledger-app-83f7b`), with Firestore for data and Firebase Auth (email/password) for login. Firebase is used from the CDN (modular SDK 10.8.1 via `https://www.gstatic.com/firebasejs/...`), and Tailwind and Chart.js come from CDN `<script>` tags in `index.html`. There's no package.json, bundler, or linter.

## Commands

- Deploy: `firebase deploy` (this is the only entry in `manual.txt`). `firebase.json` serves `public/` and rewrites every route to `/index.html`.
- Local preview: `firebase serve` or `firebase emulators:start --only hosting`. Any static server pointed at `public/` also works, but it has to be served over HTTP because `app.js` is an ES module. Local runs still talk to the **live** Firestore, so writes made while testing change real data.

## Architecture

- `public/index.html` holds all markup: tabs, forms, modals, and the login overlay. It loads `app.js` as `<script type="module">`.
- `public/app.js` holds all logic in one file. Because it's a module, any function called from an inline `onclick=` in the HTML must be assigned to `window.*` (e.g. `window.addTransaction`). Plain `function` declarations can't be reached from the HTML.
- `migrate.html` (outside `public/`, so it isn't deployed) is a one-off tool that imported the old Google Sheets/Apps Script data into Firestore.

### Data flow
`onAuthStateChanged` → `loadData()` → `readCollection()` loads each collection into in-memory globals (`allTransactions`, `allSubscriptions`, `allBudgets`). To save reads it asks the server only for docs with `updatedAt >=` the last sync (`localStorage` `syncAt-<col>`), then reads the whole collection from the local cache. It does a full server read on first load and every 7 days (`fullSyncAt`). There are no live listeners. CRUD handlers write to Firestore, patch the in-memory arrays directly, and then call the render functions (`updateDashboardUI`, `updateSearchUI`, `renderSubscriptions`, ...). Every derived figure, including wallet balances, is recomputed client-side from the full transaction list.

### Firestore collections
- `transactions`: `{type, category, amount, date, description, wallet, toWallet}`. `type` is one of `income | expense | savings | refund | transfer | adjust`.
- `subscriptions`: recurring bills. `paySubscription` turns one into a transaction.
- `budgets`: per-month budget docs keyed `B-<year>-<month>`, where **month is 0-based** (it matches the values in `#filter-month` and `Date.getMonth()`). Each doc holds `{needs, wants, savings}`, each `{type, value}`, plus optional `startDate`/`endDate` that define a custom pay-cycle period.
- `budgets/config-categories` is a special doc in the same collection that stores user-edited categories `{expense, income, savings, wants, saved}`. `loadData` applies it and then deletes it from `allBudgets`, so code that iterates `allBudgets` never sees it.

### Domain rules that span several functions
- **Categories**: `categories` and `bucketMap` start with hardcoded defaults and are then overridden by `config-categories`. `refund` categories mirror `expense`. `bucketMap.needs` is derived as every expense category that isn't in `wants` or `saved` (`rebuildDerivedCategories`). `ยอดยกมา/ปรับยอด` (`SYSTEM_CAT`) is reserved for balance adjustments and must not be renamed or removed. Renaming a category batch-updates the matching transactions and subscriptions (`propagateCategoryRename`, in chunks of 400).
- **Goal savings / major purchases** (`isGoalSavingsCat`): a savings category whose name also exists as an expense category counts as a goal. Savings in a goal category only earmark money, so they **don't** reduce wallet balances or the monthly savings total. The wallet is charged once, when the matching expense is recorded.
- **`saved` bucket**: expenses paid from earlier savings. They are left out of the monthly expense total and the budget buckets but still reduce wallet balances.
- **Dashboard mode** (`dashMode`, saved in localStorage): `month` means the calendar month. `cycle` means the budget doc's `startDate`–`endDate` range, and it falls back to `month` when that range isn't set.
- **Wallets**: `WALLET_LABELS` holds the defaults; the user's list is in `budgets/config-wallets` (`{list: [{key, label}], removed: {key: label}}`) and is applied by mutating `WALLET_LABELS` in place. Keys never change (transactions reference them); only labels are renamed. Always display names via `walletLabel(key)` so deleted wallets still show their name. All wallet `<select>`s are built by `refreshWalletSelects()`. A transaction with no wallet is legacy data and means `Kplus`.
- **Dates**: read a transaction's date only via `txDay(t)` (`'YYYY-MM-DD'`, local) or `txDate(t)` (local `Date`), never `new Date(t.date)` / `t.date.substring()`. Legacy migrated rows may be ISO strings with a time (`...T17:00:00.000Z`).
- **Offline**: Firestore uses `persistentLocalCache`, and `public/sw.js` caches the app shell + CDN (network-first). Every Firestore write must go through `commit(p)`, and adds through `addDocLocal(col, data)` (client-side id): offline write promises never resolve, so the UI must not await them. Every written payload must be wrapped in `stamp()` (adds `updatedAt: serverTimestamp()`), or other devices won't see the change until the weekly full read. Deletes are soft (`stamp({deleted: true})`); `readCollection` hides them and strips `updatedAt`/`deleted` from the in-memory data.
- **Bill payments** carry `subId`; `subPaidInPeriod` falls back to matching the description `บิลประจำ: <title>` for older records.

## Testing
`sh tests/run.sh` (Git Bash; needs Chrome and Python). It builds `tests/build/` from `public/`, adds an import map swapping the three Firebase CDN modules for in-memory mocks (`tests/mock-*.js`, seed data in `mock-firestore.js`), freezes "now" at 31 Jan 2026 00:30, runs `tests/tests.js` in headless Chrome and prints PASS/FAIL. No real Firestore data is touched.
