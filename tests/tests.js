// Runs after app.js; writes PASS/FAIL lines into #__results for --dump-dom to capture.
const out = [];
const $ = id => document.getElementById(id);
const num = id => parseFloat($(id).textContent.replace(/[^0-9.-]/g, ''));
const check = (name, ok, got) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : '  got: ' + JSON.stringify(got)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const set = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event('change')); };
const kplus = () => { const m = $('wallet-balances').textContent.match(/Kplus\s*฿([\d,.-]+)/); return m && parseFloat(m[1].replace(/,/g, '')); };

async function run() {
  for (let i = 0; i < 100 && ($('dash-income').textContent === '0' || document.readyState !== 'complete'); i++) await sleep(50);
  set('filter-year', '2026'); set('filter-month', '0');

  // reads: first load = full read of each collection, sync marker = newest updatedAt seen (t10 = 5, others none = 1)
  check('R first load reads full collections', ['transactions', 'subscriptions', 'budgets'].every(c => __reads.includes('full:' + c)) && !__reads.some(r => r.startsWith('delta:')), __reads);
  check('R sync markers saved', localStorage.getItem('syncAt-transactions') === '5' && localStorage.getItem('syncAt-subscriptions') === '1' && localStorage.getItem('fullSyncAt') === String(Date.now()), { ...localStorage });

  // A3: default date is the local date, not the UTC date
  check('A3 default form date = 2026-01-31 (local)', $('date').value === '2026-01-31', $('date').value);
  resetFormState();
  check('A3 date after resetFormState = 2026-01-31', $('date').value === '2026-01-31', $('date').value);

  // REC4 frequent categories (checked before other tests add rows): last 60 days of expenses, most used first, ties by name
  check('REC4 frequent cats from last 60 days', JSON.stringify(frequentCategories('expense')) === JSON.stringify(['Groceries', 'MedFromSavings', 'Shopping']), frequentCategories('expense'));

  // A5 dashboard
  check('A5 dashboard income 30000', num('dash-income') === 30000, num('dash-income'));
  check('A5 dashboard expense 1300', num('dash-expense') === 1300, num('dash-expense'));
  check('A5 dashboard savings 2000', num('dash-savings') === 2000, num('dash-savings'));
  // D3 leftover = income - expense - savings (same totals as the boxes), per month + running total
  check('D3 dashboard leftover 26700', num('dash-leftover') === 26700, $('dash-leftover').textContent);
  const lrow = m => $('leftover-table').querySelector(`[data-leftover-month="${m}"]`);
  check('D3 Jan row marked current month, leftover 26,700', lrow(0)?.textContent.includes('(เดือนนี้)') && lrow(0).children[4].textContent.trim() === '26,700', lrow(0)?.textContent.replace(/\s+/g, ' '));
  check('D3 only months with data listed', $('leftover-table').querySelectorAll('[data-leftover-month]').length === 1, $('leftover-table').querySelectorAll('[data-leftover-month]').length);
  check('D3 year total 26,700', $('leftover-year-total').textContent.trim() === '26,700', $('leftover-year-total')?.textContent);
  set('filter-year', '2025'); set('filter-month', '11');
  check('D3 2025: running total over Jan(-999) + Dec(-100)', lrow(11)?.children[5].textContent.trim() === '-1,099' && $('leftover-year-total').textContent.trim() === '-1,099', $('leftover-table').textContent.replace(/\s+/g, ' '));
  check('D3 negative leftover shown red', $('dash-leftover').classList.contains('text-rose') && num('dash-leftover') === -100, [$('dash-leftover').className, $('dash-leftover').textContent]);
  set('filter-year', '2026'); set('filter-month', '0');

  // D4 month-over-month (Jan 2026 vs Dec 2025: Groceries 100 -> 800, Shopping new 500, saved bucket excluded)
  check('D4 card visible for a month', !$('mom-card').classList.contains('hidden'), $('mom-card').className);
  check('D4 label Jan 2026 vs Dec 2025', $('mom-label').textContent === '(ม.ค. 2026 เทียบ ธ.ค. 2025)', $('mom-label').textContent);
  const tileTxt = k => $('mom-summary').querySelector(`[data-mom-tile="${k}"]`).textContent.replace(/\s+/g, ' ').trim();
  check('D4 expense tile: up 1,200 (1200%) in red', tileTxt('exp').includes('+1,200 (1200%)') && $('mom-summary').querySelector('[data-mom-tile="exp"] .text-rose'), tileTxt('exp'));
  check('D4 income tile: up 30,000 no % (prev 0), green', tileTxt('inc').includes('+30,000') && !tileTxt('inc').includes('%') && $('mom-summary').querySelector('[data-mom-tile="inc"] .text-mint'), tileTxt('inc'));
  const momRows = () => [...$('mom-table').querySelectorAll('tr[data-mom-cat]')];
  check('D4 rows sorted by change, saved bucket excluded', momRows().map(r => r.dataset.momCat).join() === 'Groceries,Shopping', momRows().map(r => r.dataset.momCat));
  check('D4 Groceries 100 -> 800', momRows()[0].textContent.replace(/\s+/g, ' ').includes('100 800 +700 (700%)'), momRows()[0].textContent.replace(/\s+/g, ' '));
  check('D4 Shopping marked new', momRows()[1].textContent.includes('ใหม่'), momRows()[1].textContent.replace(/\s+/g, ' '));
  momRows()[0].click();
  check('D4 tap row shows 6-month trend', !$('mom-trend').classList.contains('hidden') && $('mom-trend').dataset.values === '0,0,0,0,100,800', $('mom-trend').dataset.values);
  check('D4 trend average', $('mom-trend-title').textContent.includes('เฉลี่ย 6 เดือน ฿150'), $('mom-trend-title').textContent);
  momRows()[0].click();
  check('D4 tap again hides trend', $('mom-trend').classList.contains('hidden'), $('mom-trend').className);
  set('filter-month', 'all');
  check('D4 hidden for all months', $('mom-card').classList.contains('hidden'), $('mom-card').className);
  set('filter-month', '0');

  check('A4 pre: Kplus balance 25001', kplus() === 25001, kplus());

  // A6: no budget set for Jan 2026 -> no fake targets
  check('A6 wants shows not-set', $('budget-wants-text').textContent.includes('ยังไม่ตั้งเป้า'), $('budget-wants-text').textContent);
  check('A6 savings shows not-set', $('budget-sav-text').textContent.includes('ยังไม่ตั้งเป้า'), $('budget-sav-text').textContent);

  // A1 + A5 search
  switchTab('search'); set('list-month', '0');
  check('Y search year defaults to current year', $('list-year').value === '2026', $('list-year').value);
  check('A1 search Jan 2026 = 7 items', $('search-count').textContent === '7 รายการ', $('search-count').textContent);
  check('A5 search expense 1300', num('search-sum-exp') === -1300, $('search-sum-exp').textContent);
  check('A5 search savings 2000', num('search-sum-sav') === 2000, $('search-sum-sav').textContent);
  set('list-bucket', 'saved');
  check('A5 search filtered to saved bucket shows 700', num('search-sum-exp') === -700, $('search-sum-exp').textContent);
  set('list-bucket', 'all');
  set('list-year', '2025');
  check('A1 search Jan 2025 = 1 item', $('search-count').textContent === '1 รายการ', $('search-count').textContent);
  set('list-year', 'all');
  check('Y search "all years" Jan = 8 items', $('search-count').textContent === '8 รายการ', $('search-count').textContent);
  set('list-year', '2026');
  set('filter-year', '2025');
  check('Y dashboard year no longer changes search', $('search-count').textContent === '7 รายการ', $('search-count').textContent);
  set('filter-year', '2026');

  // A7 escaping
  check('A7 full list escapes description', !$('full-transactions-list').querySelector('b') && $('full-transactions-list').innerHTML.includes('&lt;b&gt;bold'), $('full-transactions-list').querySelector('b')?.outerHTML);
  check('A7 recent list escapes description', !$('recent-5-list').querySelector('b'), $('recent-5-list').querySelector('b')?.outerHTML);
  switchTab('subs');
  check('A7 subscription title escaped', !$('subs-list').querySelector('i'), $('subs-list').querySelector('i')?.outerHTML);

  // A2 + A5 calendar
  switchTab('calendar');
  check('A2 calendar starts Jan 2026', $('calendar-month-label').textContent === 'มกราคม 2026', $('calendar-month-label').textContent);
  check('A5 calendar expense 1300', num('cal-sum-exp') === 1300, $('cal-sum-exp').textContent);
  check('A5 calendar savings 2000', num('cal-sum-sav') === 2000, $('cal-sum-sav').textContent);
  changeCalendarMonth(1);
  check('A2 next month from 31 Jan = Feb', $('calendar-month-label').textContent === 'กุมภาพันธ์ 2026', $('calendar-month-label').textContent);
  changeCalendarMonth(-1);
  check('A2 back = Jan', $('calendar-month-label').textContent === 'มกราคม 2026', $('calendar-month-label').textContent);

  // A5 print report
  let html = '';
  window.open = () => ({ document: { write: h => { html = h; }, close() {} } });
  switchTab('overview'); printMonthlyReport();
  check('A5 report expense 1,300', html.includes('รายจ่ายรวม<b class="rd">1,300</b>'), html.match(/รายจ่ายรวม<b[^>]*>[^<]*/)?.[0]);
  check('A5 report savings 2,000', html.includes('เงินออมรวม<b>2,000</b>'), html.match(/เงินออมรวม<b>[^<]*/)?.[0]);
  check('A5 report category table skips saved bucket', !html.includes('<tr><td>MedFromSavings</td><td class="r">'), 'MedFromSavings row present');

  // A4 rename goal category from the expense side -> both sides + both kinds of transactions renamed, balance unchanged
  window.prompt = () => 'Notebook';
  const confirms = [];
  window.confirm = m => { confirms.push(m); return !m.startsWith('⚠️'); };
  openCategoryManager('expense');
  const row = [...$('cat-list').children].find(r => r.textContent.includes('Laptop'));
  row.querySelector('[data-action="rename"]').click();
  await sleep(500);
  const cfg = __db.budgets['config-categories'];
  check('A4 rename: expense side renamed', cfg.expense.includes('Notebook') && !cfg.expense.includes('Laptop'), cfg.expense);
  check('A4 rename: savings side renamed', cfg.savings.includes('Notebook') && !cfg.savings.includes('Laptop'), cfg.savings);
  check('A4 rename: savings transaction renamed', __db.transactions.t6.category === 'Notebook', __db.transactions.t6.category);
  check('A4 rename: Kplus balance still 25001', kplus() === 25001, kplus());

  // A4 delete one side of a goal with past savings -> extra warning; declining keeps it
  openCategoryManager('savings');
  const row2 = [...$('cat-list').children].find(r => r.textContent.includes('Notebook'));
  row2.querySelector('[data-action="delete"]').click();
  await sleep(500);
  check('A4 delete: warning shown', confirms.some(m => m.startsWith('⚠️')), confirms);
  check('A4 delete: declined keeps category', __db.budgets['config-categories'].savings.includes('Notebook'), __db.budgets['config-categories'].savings);
  check('A4 delete: Kplus balance still 25001', kplus() === 25001, kplus());

  // B1: save a Nov 2025 budget via the real form, then open Jan 2026 (2-month gap, end date 31 -> clamp to Feb 28)
  $('cat-modal').classList.add('hidden');
  switchTab('overview');
  set('filter-year', '2025'); set('filter-month', '10');
  toggleBudgetForm();
  $('b-needs-type').value = 'fixed'; $('b-needs-val').value = '10000';
  $('b-wants-type').value = 'percent'; $('b-wants-val').value = '20';
  $('b-sav-type').value = 'fixed'; $('b-sav-val').value = '3000';
  $('b-start').value = '2025-11-25'; $('b-end').value = '2025-12-31';
  await saveBudgetSettings({ preventDefault() {} });
  check('B1 Nov 2025 budget saved', __db.budgets['B-2025-10']?.needs.value === 10000, __db.budgets['B-2025-10']);
  set('filter-year', '2026'); set('filter-month', '0');
  toggleBudgetForm();
  const form = () => ['b-needs-type', 'b-needs-val', 'b-wants-type', 'b-wants-val', 'b-sav-type', 'b-sav-val', 'b-start', 'b-end'].map(id => $(id).value).join('|');
  check('B1 Jan 2026 form prefilled from Nov 2025 (dates shifted, clamped)', form() === 'fixed|10000|percent|20|fixed|3000|2026-01-25|2026-02-28', form());
  check('B1 prefill does not save anything', !__db.budgets['B-2026-0'], __db.budgets['B-2026-0']);
  check('B1 dashboard still shows not-set until saved', $('budget-wants-text').textContent.includes('ยังไม่ตั้งเป้า'), $('budget-wants-text').textContent);
  toggleBudgetForm();
  set('filter-year', '2024'); set('filter-month', '0');
  toggleBudgetForm();
  check('B1 no earlier budget -> blank + 27->26 default', form() === 'fixed||fixed||fixed||2024-01-27|2024-02-26', form());
  toggleBudgetForm();
  set('filter-year', '2025'); set('filter-month', '10');
  toggleBudgetForm();
  check('B1 month with own budget shows its own values', form() === 'fixed|10000|percent|20|fixed|3000|2025-11-25|2025-12-31', form());
  toggleBudgetForm();

  // D1: due-soon bills on overview (today 31 Jan: Netflix day 5 overdue, yearly 2 Feb in 2 days, daily never shown)
  const dueRow = id => $('due-bills').querySelector(`[data-due-sub="${id}"]`);
  switchTab('overview');
  check('D1 due box visible', !$('due-bills').classList.contains('hidden'), $('due-bills').className);
  check('D1 overdue monthly shown first', $('due-bills').querySelector('[data-due-sub]')?.dataset.dueSub === 's1' && dueRow('s1').textContent.includes('เลยกำหนด 26 วัน'), $('due-bills').textContent.replace(/\s+/g, ' '));
  check('D1 yearly due in 2 days shown', dueRow('s3')?.textContent.includes('อีก 2 วัน (2 ก.พ.)'), dueRow('s3')?.textContent.replace(/\s+/g, ' '));
  check('D1 daily bill not shown', !dueRow('s2'), !!dueRow('s2'));
  check('D1 title escaped', !$('due-bills').querySelector('i'), $('due-bills').innerHTML.slice(0, 200));

  // BR: unpaid bills due in the cycle are reserved from the per-day figure (Dec 2025 budget, cycle 1 Jan - 28 Feb covers today)
  set('filter-year', '2025'); set('filter-month', '11');
  toggleBudgetForm();
  $('b-needs-type').value = 'fixed'; $('b-needs-val').value = '10000';
  $('b-wants-type').value = 'fixed'; $('b-wants-val').value = '0';
  $('b-sav-type').value = 'fixed'; $('b-sav-val').value = '0';
  $('b-start').value = '2026-01-01'; $('b-end').value = '2026-02-28';
  await saveBudgetSettings({ preventDefault() {} });
  const resRow = id => $('budget-bills').querySelector(`[data-reserve-sub="${id}"]`);
  const perDay = () => parseFloat(($('budget-remain-days').textContent.match(/วันละ ฿([\d,]+)/) || [])[1]?.replace(/,/g, ''));
  const remain = num('budget-remain-total');
  check('BR overdue Netflix + yearly 2 Feb reserved, daily not', !!resRow('s1') && !!resRow('s3') && !resRow('s2') && $('budget-bills').querySelector('summary').textContent.includes('฿3,419'), $('budget-bills').textContent.replace(/\s+/g, ' '));
  check('BR per day = (remain - 3419) / 29 days', perDay() === Math.floor((remain - 3419) / 29), [remain, $('budget-remain-days').textContent]);
  const needsPerDay = () => parseFloat(($('budget-needs-text').textContent.match(/วันละ ฿([\d,]+)/) || [])[1]?.replace(/,/g, ''));
  const needsUsed = parseFloat($('budget-needs-text').textContent.match(/ใช้ ฿([\d,.]+)/)[1].replace(/,/g, ''));
  check('BR needs per day = (10000 - used - needs bills 3419) / 29', needsPerDay() === Math.floor((10000 - needsUsed - 3419) / 29), $('budget-needs-text').textContent);
  resRow('s3').querySelector('input').click();
  check('BR needs per day drops unticked bill', needsPerDay() === Math.floor((10000 - needsUsed - 419) / 29), $('budget-needs-text').textContent);
  check('BR unticked bill not reserved', perDay() === Math.floor((remain - 419) / 29) && localStorage.getItem('billSkip-B-2025-11') === '["s3"]' && resRow('s3').classList.contains('line-through'), [$('budget-remain-days').textContent, localStorage.getItem('billSkip-B-2025-11')]);
  resRow('s3').querySelector('input').click();
  check('BR re-ticked', perDay() === Math.floor((remain - 3419) / 29) && localStorage.getItem('billSkip-B-2025-11') === '[]', $('budget-remain-days').textContent);

  // CL: close Nov 2025 cycle (25 Nov - 31 Dec, needs 10000, spent 100 -> 9,900 left): 4000 to goal savings Notebook (ex-Laptop, renamed in A4) (no wallet change), 5900 carried into Dec budget
  check('CL current cycle reminds previous cycle not closed', !!$('budget-bills').querySelector('[data-close-remind]'), $('budget-bills').textContent.replace(/\s+/g, ' '));
  set('filter-year', '2025'); set('filter-month', '10');
  const closeBox = () => $('budget-bills').querySelector('[data-close-cycle]');
  check('CL ended cycle offers close with 9,900 left', closeBox()?.querySelector('summary').textContent.includes('฿9,900'), $('budget-bills').textContent.replace(/\s+/g, ' '));
  $('close-save').value = '99999';
  window.alert = m => { confirms.push('ALERT ' + m); };
  window.confirm = () => true;
  const nTx = Object.keys(__db.transactions).length;
  closeBox().querySelector('button').click();
  await sleep(50);
  check('CL over-limit rejected, nothing saved', !__db.budgets['B-2025-10'].closed && Object.keys(__db.transactions).length === nTx && confirms.some(m => m.startsWith('ALERT ยอดออม')), __db.budgets['B-2025-10'].closed);
  $('close-save').value = '4000'; $('close-cat').value = 'Notebook'; $('close-wallet').value = 'Kplus';
  closeBox().querySelector('button').click();
  await sleep(50);
  const closeTx = Object.values(__db.transactions).find(t => t.description === 'ปิดรอบงบ');
  check('CL closed doc saved', __db.budgets['B-2025-10'].closed?.saved === 4000 && __db.budgets['B-2025-10'].closed.carry === 5900 && __db.budgets['B-2025-10'].needs.value === 10000, __db.budgets['B-2025-10']);
  check('CL savings tx on cycle end date', closeTx?.type === 'savings' && closeTx.amount === 4000 && closeTx.date === '2025-12-31' && closeTx.category === 'Notebook', closeTx);
  check('CL close box gone, shows closed summary', !closeBox() && $('budget-remain-days').textContent.includes('ยกไปรอบหน้า ฿5,900'), $('budget-remain-days').textContent);
  set('filter-year', '2025'); set('filter-month', '11');
  check('CL carry added to next cycle, reminder gone', num('budget-remain-total') === remain + 5900 && $('budget-remain-days').textContent.includes('รวมยกมา ฿5,900') && !$('budget-bills').querySelector('[data-close-remind]'), [num('budget-remain-total'), remain, $('budget-remain-days').textContent]);
  set('filter-year', '2025'); set('filter-month', '10');
  toggleBudgetForm();
  await saveBudgetSettings({ preventDefault() {} });
  check('CL re-saving closed budget keeps closed', __db.budgets['B-2025-10'].closed?.carry === 5900, __db.budgets['B-2025-10']);
  // UC: undo close -> savings tx soft-deleted, closed + carry removed, budget values kept, close box back
  const closeTxId = Object.keys(__db.transactions).find(id => __db.transactions[id].description === 'ปิดรอบงบ');
  check('UC closed stores txId', __db.budgets['B-2025-10'].closed?.txId === closeTxId, __db.budgets['B-2025-10'].closed);
  $('budget-bills').querySelector('[data-undo-close]').click();
  await sleep(50);
  check('UC tx soft-deleted, closed removed, needs kept', __db.transactions[closeTxId].deleted === true && !__db.budgets['B-2025-10'].closed && __db.budgets['B-2025-10'].needs.value === 10000 && __db.budgets['B-2025-10'].endDate === '2025-12-31', [__db.transactions[closeTxId], __db.budgets['B-2025-10']]);
  check('UC close box back with 9,900', closeBox()?.querySelector('summary').textContent.includes('฿9,900') && !$('budget-bills').querySelector('[data-undo-close]'), $('budget-bills').textContent.replace(/\s+/g, ' '));
  set('filter-year', '2025'); set('filter-month', '11');
  check('UC carry gone from next cycle', num('budget-remain-total') === remain && !$('budget-remain-days').textContent.includes('ยกมา'), [num('budget-remain-total'), remain]);

  // GT: goal target + date (today 31 Jan 2026, due 30 Jun 2026 -> Feb..Jun = 5 months), saved in config-categories.goals
  const goalForm = () => [...document.querySelectorAll('#goals-list [data-goal-form]')].find(d => d.parentElement.textContent.includes('Notebook'));
  const goalCard = () => goalForm()?.parentElement;
  const gi = goalForm().dataset.goalForm;
  const held = Object.values(__db.transactions).filter(t => !t.deleted && t.category === 'Notebook').reduce((n, t) => n + (t.type === 'savings' || t.type === 'refund' ? 1 : t.type === 'expense' ? -1 : 0) * t.amount, 0);
  $('goal-target-' + gi).value = '';
  saveGoalTarget(+gi);
  check('GT blank target rejected', !__db.budgets['config-categories'].goals?.Notebook && confirms.some(m => m === 'ALERT กรุณาใส่ยอดเป้ามากกว่า 0 ครับ'), __db.budgets['config-categories'].goals);
  $('goal-target-' + gi).value = '11000'; $('goal-date-' + gi).value = '2026-06-30';
  await saveGoalTarget(+gi);
  check('GT saved in config', JSON.stringify(__db.budgets['config-categories'].goals?.Notebook) === '{"target":11000,"date":"2026-06-30"}', __db.budgets['config-categories'].goals);
  check('GT plan per month over 5 months', goalCard()?.querySelector('[data-goal-plan]')?.textContent.includes(`฿${Math.ceil((11000 - held) / 5).toLocaleString()}`) && goalCard().textContent.includes('อีก 5 เดือน') && goalCard().textContent.includes('เป้า ฿11,000'), [held, goalCard()?.querySelector('[data-goal-plan]')?.textContent]);
  await saveGoalTarget(+gi, true);
  check('GT cleared', !__db.budgets['config-categories'].goals.Notebook && !goalCard().querySelector('[data-goal-plan]'), __db.budgets['config-categories'].goals);
  set('filter-year', '2026'); set('filter-month', '0');

  // B2: bill paid status (today frozen at 2026-01-31)
  window.alert = m => { confirms.push('ALERT ' + m); };
  const card = title => [...$('subs-list').children].find(c => c.textContent.includes(title));
  const status = title => card(title)?.querySelector('[data-sub-status]')?.textContent.trim();
  switchTab('subs');
  check('B2 daily unpaid', status('ค่ารถ') === 'วันนี้ยังไม่ได้บันทึก', status('ค่ารถ'));
  check('B2 monthly unpaid', status('Netflix') === 'ยังไม่จ่ายเดือนนี้', status('Netflix'));
  confirms.length = 0;
  window.confirm = m => { confirms.push(m); return !m.startsWith('⚠️'); };
  await paySubscription('s2');
  await paySubscription('s2');
  check('B2 daily paid twice -> count 2, ฿30', status('ค่ารถ') === 'วันนี้บันทึกแล้ว 2 ครั้ง (฿30)', status('ค่ารถ'));
  check('B2 second daily confirm shows count, no warning', confirms[1]?.includes('วันนี้บันทึกไปแล้ว 1 ครั้ง') && !confirms[1].startsWith('⚠️'), confirms);
  const busTx = Object.entries(__db.transactions).filter(([, t]) => t.subId === 's2');
  check('B2 daily tx saved with subId and today date', busTx.length === 2 && busTx.every(([, t]) => t.date === '2026-01-31' && t.wallet === 'Cash'), busTx);
  check('B2 no success alert popups', !confirms.some(m => m.startsWith('ALERT')), confirms);

  // old payment record without subId (matched by description), added through the real form
  switchTab('record');
  set('type', 'expense'); $('category').value = 'Utilities';
  $('amount').value = '419'; $('date').value = '2026-01-02'; $('description').value = 'บิลประจำ: <i>Netflix</i>';
  await addTransaction({ preventDefault() {} });
  switchTab('subs');
  check('B2 legacy (no subId) payment counts as paid', status('Netflix') === 'จ่ายแล้วเดือนนี้ (02/01)', status('Netflix'));
  check('D1 paid bill leaves due box', !dueRow('s1') && !!dueRow('s3'), $('due-bills').textContent.replace(/\s+/g, ' '));
  confirms.length = 0;
  const before = Object.keys(__db.transactions).length;
  await paySubscription('s1');
  check('B2 paying monthly again warns', confirms[0]?.startsWith('⚠️'), confirms);
  check('B2 declining warning adds nothing', Object.keys(__db.transactions).length === before, Object.keys(__db.transactions).length);

  // editing a bill payment keeps its subId (amount 15 -> 20 => ฿35)
  editItem(busTx[0][0]);
  $('amount').value = '20';
  await addTransaction({ preventDefault() {} });
  switchTab('subs');
  check('B2 edited payment still counted', status('ค่ารถ') === 'วันนี้บันทึกแล้ว 2 ครั้ง (฿35)', status('ค่ารถ'));

  // offline: write is queued locally (promise hangs) but the form must not wait for it
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  window.__hangWrites = true;
  set('filter-year', '2026'); set('filter-month', '0');
  const expBefore = num('dash-expense');
  switchTab('record');
  set('type', 'expense'); $('category').value = 'Groceries';
  $('amount').value = '7'; $('date').value = '2026-01-31'; $('description').value = 'offline';
  const done = await Promise.race([addTransaction({ preventDefault() {} }).then(() => true), sleep(1000).then(() => false)]);
  check('offline add does not hang', done, done);
  check('offline add queued locally', Object.values(__db.transactions).some(t => t.description === 'offline'), null);
  check('offline add counted on dashboard', num('dash-expense') === expBefore + 7, [expBefore, num('dash-expense')]);
  window.__hangWrites = false;
  delete navigator.onLine;

  // delete = soft delete (deleted flag + updatedAt) so other devices see it via the delta read
  const offId = Object.keys(__db.transactions).find(id => __db.transactions[id].description === 'offline');
  const realConfirm = window.confirm; window.confirm = () => true;
  await deleteItem(offId);
  window.confirm = realConfirm;
  check('R delete keeps doc with deleted flag + updatedAt', __db.transactions[offId]?.deleted === true && __db.transactions[offId].updatedAt > 1000, __db.transactions[offId]);
  check('R deleted item gone from dashboard', num('dash-expense') === expBefore, num('dash-expense'));
  check('R edits stamped with updatedAt', __db.transactions[busTx[0][0]].updatedAt > 1000, __db.transactions[busTx[0][0]]);

  check('no JS errors', __errors.length === 0, __errors);

  // B4 export: capture downloads instead of saving files
  const downloads = [];
  URL.createObjectURL = blob => { downloads.push({ blob }); return 'blob:test'; };
  HTMLAnchorElement.prototype.click = function () { downloads[downloads.length - 1].name = this.download; };
  switchTab('record');
  set('type', 'expense'); $('category').value = 'Groceries';
  $('amount').value = '55'; $('date').value = '2026-01-30'; $('description').value = 'ข้าว, "ไข่" 2 ฟอง';
  await addTransaction({ preventDefault() {} });
  switchTab('search'); set('list-year', '2026'); set('list-month', '0'); set('list-bucket', 'all'); set('list-category', 'all');
  const shown = parseInt($('search-count').textContent);
  $('btn-export-csv').click();
  const csv = await downloads[0].blob.text();
  const lines = csv.replace(/^﻿/, '').split('\r\n');
  check('B4 CSV filename', downloads[0].name === 'ledger-2026-01-31.csv', downloads[0].name);
  const head3 = [...new Uint8Array(await downloads[0].blob.slice(0, 3).arrayBuffer())]; // .text() strips the BOM, so read raw bytes
  check('B4 CSV starts with UTF-8 BOM (Thai in Excel)', head3.join() === '239,187,191', head3);
  check('B4 CSV header', lines[0] === '"วันที่","ประเภท","หมวดหมู่","กระเป๋า","กระเป๋าปลายทาง","จำนวนเงิน","หมายเหตุ"', lines[0]);
  check('B4 CSV rows = filtered list count', lines.length - 1 === shown, [lines.length - 1, shown]);
  check('B4 CSV sorted by date ascending', lines[1].startsWith('"2026-01-02"') || lines[1].startsWith('"2026-01-05"'), lines[1]);
  check('B4 CSV escapes comma + quotes', lines.includes('"2026-01-30","รายจ่าย","Groceries","Kplus","","55","ข้าว, ""ไข่"" 2 ฟอง"'), lines.filter(l => l.includes('ไข่')));
  check('B4 CSV excludes other year', !csv.includes('2025-01-10'), 'found 2025 row');
  set('list-month', '11');
  downloads.length = 0; confirms.length = 0;
  $('btn-export-csv').click();
  check('B4 empty filter -> message, no download', downloads.length === 0 && confirms.some(m => m.startsWith('ALERT')), [downloads.length, confirms]);

  $('btn-backup').click();
  const bk = JSON.parse(await downloads[0].blob.text());
  check('B4 backup filename', downloads[0].name === 'ledger-backup-2026-01-31.json', downloads[0].name);
  check('B4 backup has every live transaction with id, no sync fields', bk.transactions.length === Object.values(__db.transactions).filter(t => !t.deleted).length && bk.transactions.every(t => t.id && !('updatedAt' in t) && !('deleted' in t)), bk.transactions.length);
  check('B4 backup has subscriptions', bk.subscriptions.length === 3, bk.subscriptions.length);
  check('B4 backup has budgets + category config', bk.budgets['B-2025-10'] && bk.budgets['config-categories'].savings.includes('Notebook'), Object.keys(bk.budgets));
  check('B4 backup budgets shape fits migrate.html (object keyed by doc id)', !Array.isArray(bk.budgets) && Array.isArray(bk.transactions), typeof bk.budgets);
  check('no JS errors (B4)', __errors.length === 0, __errors);

  // B5 wallets
  const opts = id => [...$(id).options].map(o => o.value);
  const walletCard = label => [...$('wallet-balances').children].find(c => c.querySelector('span').textContent.trim() === label);
  const balOf = label => { const c = walletCard(label); return c && parseFloat(c.textContent.split('฿')[1].replace(/,/g, '')); };
  switchTab('overview');
  check('B5 default wallets in record select (10, Kplus first)', opts('wallet').length === 10 && opts('wallet')[0] === 'Kplus', opts('wallet'));
  check('B5 same wallets in to-wallet / sub-wallet', opts('to-wallet').join() === opts('wallet').join() && opts('sub-wallet').join() === opts('wallet').join(), [opts('to-wallet'), opts('sub-wallet')]);
  check('B5 list-wallet has "all" + wallets', opts('list-wallet')[0] === 'all' && opts('list-wallet').length === 11, opts('list-wallet'));
  check('B5 dashboard shows Thai label (เป๋าตัง)', !!walletCard('เป๋าตัง'), [...$('wallet-balances').children].map(c => c.textContent.trim()));
  openWalletManager();
  $('wallet-new-name').value = 'SCB ออมทรัพย์';
  await addWalletFromModal();
  const cfgW = __db.budgets['config-wallets'];
  const newKey = cfgW?.list.find(w => w.label === 'SCB ออมทรัพย์')?.key;
  check('B5 add: saved to config-wallets', !!newKey && cfgW.list.length === 11, cfgW);
  check('B5 add: appears in record + list selects', opts('wallet').includes(newKey) && opts('list-wallet').includes(newKey), opts('wallet'));
  check('B5 add: shows on dashboard at ฿0', balOf('SCB ออมทรัพย์') === 0, balOf('SCB ออมทรัพย์'));
  window.confirm = () => true;
  $('wallet-new-name').value = 'SCB ออมทรัพย์';
  confirms.length = 0;
  await addWalletFromModal();
  check('B5 add duplicate name rejected', __db.budgets['config-wallets'].list.length === 11 && confirms.some(m => m.includes('มีกระเป๋าชื่อนี้อยู่แล้ว')), confirms);
  closeWalletManager();
  switchTab('record');
  set('type', 'income'); $('category').value = 'Salary';
  $('amount').value = '1234'; $('date').value = '2026-01-29'; $('description').value = 'scb test';
  $('wallet').value = newKey;
  await addTransaction({ preventDefault() {} });
  switchTab('overview');
  check('B5 transaction into new wallet -> balance 1234', balOf('SCB ออมทรัพย์') === 1234, balOf('SCB ออมทรัพย์'));
  openWalletManager();
  window.prompt = () => 'SCB หลัก';
  [...$('wallet-list').children].find(r => r.textContent.includes('SCB ออมทรัพย์')).querySelector('[data-action="rename"]').click();
  await sleep(300);
  const scbTx = Object.values(__db.transactions).find(t => t.description === 'scb test');
  check('B5 rename: label changed, key on transactions unchanged', balOf('SCB หลัก') === 1234 && scbTx.wallet === newKey, [balOf('SCB หลัก'), scbTx.wallet]);
  confirms.length = 0;
  window.confirm = m => { confirms.push(m); return true; };
  [...$('wallet-list').children].find(r => r.textContent.includes('SCB หลัก')).querySelector('[data-action="delete"]').click();
  await sleep(300);
  check('B5 delete warns about remaining balance', confirms[0]?.includes('ยังมียอดคงเหลือ ฿1,234'), confirms);
  check('B5 delete: gone from selects', !opts('wallet').includes(newKey) && !opts('list-wallet').includes(newKey), opts('wallet'));
  check('B5 delete: still on dashboard with its name (balance not hidden)', balOf('SCB หลัก') === 1234, [...$('wallet-balances').children].map(c => c.textContent.trim()));
  check('B5 delete: name kept in config.removed', __db.budgets['config-wallets'].removed?.[newKey] === 'SCB หลัก', __db.budgets['config-wallets']);
  closeWalletManager();
  switchTab('search'); set('list-year', '2026'); set('list-month', '0'); $('list-search').value = 'scb test'; $('list-search').dispatchEvent(new Event('input'));
  check('B5 old transaction shows deleted wallet name, not key', $('full-transactions-list').textContent.includes('SCB หลัก') && !$('full-transactions-list').textContent.includes(newKey), $('full-transactions-list').textContent.replace(/\s+/g, ' '));
  editItem(Object.entries(__db.transactions).find(([, t]) => t.description === 'scb test')[0]);
  check('B5 editing old tx keeps deleted wallet selected', $('wallet').value === newKey && $('wallet').selectedOptions[0].textContent === 'SCB หลัก (ลบแล้ว)', [$('wallet').value, $('wallet').selectedOptions[0]?.textContent]);
  resetFormState();
  check('B5 reset form drops the temporary deleted option', !opts('wallet').includes(newKey) && $('wallet').value === 'Kplus', [opts('wallet'), $('wallet').value]);
  switchTab('subs');
  editSubscription('s2');
  resetSubForm();
  check('B5 sub form reset has only active wallets', !opts('sub-wallet').includes(newKey), opts('sub-wallet'));
  // F2 renaming a bill backfills subId on old description-matched payments
  const legacyId = Object.entries(__db.transactions).find(([, t]) => t.description === 'บิลประจำ: <i>Netflix</i>' && !t.subId)?.[0];
  editSubscription('s1');
  $('sub-title').value = 'Netflix Premium';
  $('sub-form').requestSubmit(); await sleep(50);
  check('F2 legacy payment got subId in Firestore', legacyId && __db.transactions[legacyId].subId === 's1', legacyId && __db.transactions[legacyId]);
  check('F2 renamed bill still paid', status('Netflix Premium') === 'จ่ายแล้วเดือนนี้ (02/01)', status('Netflix Premium'));
  check('F2 description untouched', __db.transactions[legacyId]?.description === 'บิลประจำ: <i>Netflix</i>', __db.transactions[legacyId]);
  // F1 bill note: saved, shown escaped on card, loaded into edit form, cleared on reset
  editSubscription('s2');
  $('sub-note').value = '  <b>ไป-กลับ</b>  ';
  $('sub-form').requestSubmit(); await sleep(50);
  const noteEl = card('ค่ารถ')?.querySelector('[data-sub-note]');
  check('F1 note saved trimmed', __db.subscriptions.s2.note === '<b>ไป-กลับ</b>', __db.subscriptions.s2);
  check('F1 note shown escaped', noteEl?.textContent.includes('<b>ไป-กลับ</b>') && !noteEl.querySelector('b'), noteEl?.innerHTML);
  check('F1 no note -> no note line', !card('Netflix')?.querySelector('[data-sub-note]'), null);
  editSubscription('s2');
  check('F1 edit loads note', $('sub-note').value === '<b>ไป-กลับ</b>', $('sub-note').value);
  resetSubForm();
  check('F1 reset clears note', $('sub-note').value === '', $('sub-note').value);
  // D2 reorder wallets
  switchTab('overview'); openWalletManager();
  const rowBtn = (label, act) => [...$('wallet-list').children].find(r => r.textContent.includes(label)).querySelector(`[data-action="${act}"]`);
  check('D2 first wallet up disabled, down enabled', rowBtn('Kplus', 'up').disabled && !rowBtn('Kplus', 'down').disabled, null);
  rowBtn('Kplus', 'down').click(); await sleep(50);
  check('D2 move down: selects reordered', opts('wallet')[0] === 'TrueMoney' && opts('wallet')[1] === 'Kplus', opts('wallet'));
  check('D2 move down: saved order', __db.budgets['config-wallets'].list.map(w => w.key).slice(0, 2).join() === 'TrueMoney,Kplus', __db.budgets['config-wallets'].list);
  check('D2 move down: dashboard order', $('wallet-balances').children[0].textContent.includes('TrueMoney'), $('wallet-balances').children[0].textContent.trim());
  check('D2 removed wallets kept', __db.budgets['config-wallets'].removed?.[newKey] === 'SCB หลัก', __db.budgets['config-wallets'].removed);
  rowBtn('Kplus', 'up').click(); await sleep(50);
  check('D2 move back up', opts('wallet')[0] === 'Kplus' && __db.budgets['config-wallets'].list[0].key === 'Kplus', opts('wallet'));
  const last = Object.values(__db.budgets['config-wallets'].list).pop().label;
  check('D2 last wallet down disabled', rowBtn(last, 'down').disabled, last);
  closeWalletManager();
  $('list-search').value = ''; $('list-search').dispatchEvent(new Event('input'));
  check('no JS errors (B5)', __errors.length === 0, __errors);

  // A8: ISO-with-time dates resolve to the local day everywhere
  switchTab('search'); set('list-year', '2025'); set('list-month', '11'); set('list-bucket', 'all'); set('list-category', 'all');
  check('A8 search Dec 2025 finds ISO row', $('search-count').textContent === '1 รายการ', $('search-count').textContent);
  check('A8 search list shows 31/12/2025', $('full-transactions-list').textContent.includes('31/12/2025'), $('full-transactions-list').textContent.trim().slice(0, 120));
  openDayDetail(2025, 11, 31);
  check('A8 calendar day 31 Dec shows ISO row', $('calendar-day-detail').textContent.includes('A8 iso'), $('calendar-day-detail').textContent.trim().slice(0, 120));
  openDayDetail(2025, 11, 30);
  check('A8 calendar day 30 Dec does not', !$('calendar-day-detail').textContent.includes('A8 iso'), $('calendar-day-detail').textContent.trim().slice(0, 120));
  editItem('t9');
  check('A8 edit form date = 2025-12-31', $('date').value === '2025-12-31', $('date').value);
  resetFormState();
  check('no JS errors (A8)', __errors.length === 0, __errors);

  // OV overview (mobile layout): month stepping, spending stack, ranked list, recent by day, folds, envelopes
  switchTab('overview'); set('filter-year', '2026'); set('filter-month', '0');
  stepMonth(-1);
  check('OV1 Jan prev -> Dec 2025', $('filter-month').value === '11' && $('filter-year').value === '2025', [$('filter-month').value, $('filter-year').value]);
  stepMonth(1);
  check('OV1b Dec next -> Jan 2026', $('filter-month').value === '0' && $('filter-year').value === '2026', [$('filter-month').value, $('filter-year').value]);
  set('filter-month', 'all'); stepMonth(-1);
  check('OV1c all months steps year', $('filter-month').value === 'all' && $('filter-year').value === '2025', $('filter-year').value);
  set('filter-year', '2026'); set('filter-month', '0');
  const segs = document.querySelectorAll('#spend-stack [data-cat]');
  const restN = Number(document.querySelector('#top-expenses [data-top-rest]')?.dataset.topRest || 0);
  check('OV2 stack has one segment per expense category', segs.length > 0 && segs.length === document.querySelectorAll('#top-expenses [data-top-cat]').length + restN, [segs.length, restN]);
  check('OV3 top list ranked with numbers', document.querySelector('#top-expenses [data-top-cat]')?.textContent.trim().startsWith('1.'), document.querySelector('#top-expenses [data-top-cat]')?.textContent);
  const dayHdr = [...document.querySelectorAll('#recent-5-list [data-day]')].map(h => h.textContent.trim());
  check('OV4 recent grouped by day, valid headers', dayHdr.length >= 1 && dayHdr.every(h => h === 'วันนี้' || h === 'เมื่อวาน' || /^\d{1,2} \S+$/.test(h)) && new Set(dayHdr).size === dayHdr.length, dayHdr);
  syncFolds(false);
  check('OV5 folds closed on phone', document.querySelectorAll('details[data-fold]').length === 4 && [...document.querySelectorAll('details[data-fold]')].every(d => !d.open), document.querySelectorAll('details[data-fold]').length);
  syncFolds(true);
  check('OV5b folds open on desktop', [...document.querySelectorAll('details[data-fold]')].every(d => d.open), null);
  const wantsEnv = document.querySelector('[data-env="wants"]');
  check('OV6 no budget -> envelope says not set, has set button, no NaN', $('budget-wants-text').textContent.includes('ยังไม่ตั้งเป้า') && !!wantsEnv?.querySelector('button') && !/NaN|undefined/.test(wantsEnv.textContent), wantsEnv?.textContent.replace(/\s+/g, ' '));
  check('OV7 pie chart removed', !$('expensePieChart'), null);
  toggleDashMenu();
  check('OV8 options menu opens', $('dash-menu').classList.contains('open') && $('btn-dash-menu').getAttribute('aria-expanded') === 'true', $('dash-menu').className);
  closeDashMenu();
  check('OV8b options menu closes', !$('dash-menu').classList.contains('open'), $('dash-menu').className);
  const expDs = __yearlyDatasets().find(d => d.label === 'รายจ่าย');
  check('DK1 yearly expense bars highlight selected month (Jan)', Array.isArray(expDs?.backgroundColor) && expDs.backgroundColor[0] !== expDs.backgroundColor[1] && new Set(expDs.backgroundColor.slice(1)).size === 1, expDs?.backgroundColor);
  check('no JS errors (OV)', __errors.length === 0, __errors);

  // REC record form: type buttons + picker sheets write back into the original selects
  switchTab('record'); resetFormState();
  setRecordType('income');
  check('REC1 type button sets select + repopulates', $('type').value === 'income' && [...$('category').options].some(o => o.value === 'Salary') && ![...$('category').options].some(o => o.value === 'Groceries') && document.querySelector('[data-type-btn="income"]').getAttribute('aria-pressed') === 'true', $('type').value);
  setRecordType('expense'); openPicker('category');
  const picks = [...document.querySelectorAll('#picker-sheet [data-pick]')].map(b => b.dataset.pick);
  check('REC2 picker mirrors select options', picks.length > 1 && picks.join() === [...$('category').options].filter(o => !o.disabled).map(o => o.value).join() && !$('picker-sheet').classList.contains('hidden'), picks);
  pickValue(picks[1]);
  check('REC3 pick writes back + row text + closes', $('category').value === picks[1] && document.querySelector('[data-row="category"]').textContent.includes(picks[1]) && $('picker-sheet').classList.contains('hidden'), [$('category').value, document.querySelector('[data-row="category"]').textContent]);
  editItem('t11');
  check('REC5 legacy no-wallet row shows Kplus', $('wallet').value === 'Kplus' && document.querySelector('[data-row="wallet"]').textContent.includes('Kplus'), document.querySelector('[data-row="wallet"]').textContent);
  resetFormState();
  setRecordType('transfer');
  check('REC6 transfer shows to-wallet row, hides category, "more" pressed', !document.querySelector('[data-row="to-wallet"]').closest('.hidden') && !!document.querySelector('[data-row="category"]').closest('.hidden') && document.querySelector('[data-type-btn="more"]').getAttribute('aria-pressed') === 'true', null);
  setRecordType('expense');
  const chip = document.querySelector('#freq-cats [data-freq]');
  chip?.click();
  check('REC7 frequent chip sets category', !!chip && $('category').value === chip.dataset.freq, chip?.dataset.freq);
  resetFormState(); switchTab('overview');
  check('no JS errors (REC)', __errors.length === 0, __errors);

  // TH theme switch (light/dark/system), tokens + chart colors follow
  setTheme('dark');
  check('TH1 dark sets data-theme + stored', document.documentElement.dataset.theme === 'dark' && localStorage.getItem('theme') === 'dark', [document.documentElement.dataset.theme, localStorage.getItem('theme')]);
  check('TH2 dark bg token', getComputedStyle(document.body).backgroundColor === 'rgb(22, 27, 29)', getComputedStyle(document.body).backgroundColor);
  check('TH3 chart colors follow theme', Chart.defaults.color === 'rgb(151 164 158)', Chart.defaults.color);
  setTheme('light');
  check('TH4 light bg token + meta', getComputedStyle(document.body).backgroundColor === 'rgb(243, 245, 244)' && document.querySelector('meta[name="theme-color"]').content === '#F3F5F4', [getComputedStyle(document.body).backgroundColor, document.querySelector('meta[name="theme-color"]').content]);
  setTheme('system');
  check('TH5 system removes data-theme', !document.documentElement.dataset.theme && localStorage.getItem('theme') === 'system', document.documentElement.dataset.theme);
  localStorage.setItem('theme', 'dark'); applyTheme(localStorage.getItem('theme'));
  check('TH6 stored pref restores on load path', document.documentElement.dataset.theme === 'dark', document.documentElement.dataset.theme);
  setTheme('system');
  check('no JS errors (TH)', __errors.length === 0, __errors);

  // NAV new navigation: active state class, mobile order with record in the middle, theme switch buttons
  switchTab('subs');
  const navOn = [...document.querySelectorAll('.nav-btn.nav-on')].map(b => b.dataset.target);
  check('NAV1 only subs active', navOn.length >= 1 && navOn.every(t => t === 'tab-subs'), navOn);
  const navOrder = [...document.querySelectorAll('#app-nav [data-nav-mobile] .nav-btn')].map(b => b.dataset.target);
  check('NAV2 mobile order, record in middle', navOrder.join() === 'tab-overview,tab-subs,tab-record,tab-calendar,tab-search', navOrder);
  document.querySelector('[data-theme-pref="dark"]').click();
  check('NAV3 theme switch works + pressed state', document.documentElement.dataset.theme === 'dark' && document.querySelector('[data-theme-pref="dark"]').getAttribute('aria-pressed') === 'true' && document.querySelector('[data-theme-pref="system"]').getAttribute('aria-pressed') === 'false', document.documentElement.dataset.theme);
  setTheme('system'); switchTab('overview');

  // E no emoji on screen, no tiny text
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{25B2}\u{25BC}]/u;
  for (const t of ['overview', 'subs', 'calendar', 'record', 'search']) {
    switchTab(t);
    check('E1 no emoji in tab ' + t, !EMOJI.test($('tab-' + t).innerText), $('tab-' + t).innerText.match(EMOJI));
  }
  const chromeTxt = $('app-nav').innerText + $('login-overlay').innerText + $('wallet-modal').innerText + $('cat-modal').innerText;
  check('E2 no emoji in nav/login/modals', !EMOJI.test(chromeTxt), chromeTxt.match(EMOJI));
  check('E3 no tiny text left', !document.querySelector('[class*="text-[10px]"],[class*="text-[11px]"]'), document.querySelector('[class*="text-[10px]"],[class*="text-[11px]"]')?.outerHTML.slice(0, 120));
  switchTab('overview');

  // B3 logout: cancel does nothing; confirm signs out and reloads (checked after reload, see top of file)
  switchTab('overview');
  window.confirm = () => false;
  $('btn-logout').click();
  await sleep(100);
  check('B3 cancel logout keeps session', !sessionStorage.getItem('__signedOut'), sessionStorage.getItem('__signedOut'));
  sessionStorage.setItem('__results', JSON.stringify(out));
  window.confirm = () => true;
  $('btn-logout').click();
  return; // page reloads
}

async function afterLogout() {
  out.push(...JSON.parse(sessionStorage.getItem('__results')));
  for (let i = 0; i < 100 && document.readyState !== 'complete'; i++) await sleep(50);
  await sleep(200);
  check('B3 after logout: page reloaded and login screen shown', !$('login-overlay').classList.contains('hidden'), $('login-overlay').className);
  check('B3 after logout: no ledger data rendered', $('dash-income').textContent === '0', $('dash-income').textContent);
  check('B3 after logout: login button usable', !$('btn-login').disabled, $('btn-login').disabled);
  check('no JS errors after reload', __errors.length === 0, __errors);
  // log back in: the next load must use delta reads + cache, not full reads
  sessionStorage.setItem('__results', JSON.stringify(out));
  sessionStorage.setItem('__relogin', '1');
  sessionStorage.removeItem('__signedOut');
  location.reload();
}

async function afterRelogin() {
  out.length = 0;
  out.push(...JSON.parse(sessionStorage.getItem('__results')));
  for (let i = 0; i < 100 && ($('dash-income').textContent === '0' || document.readyState !== 'complete'); i++) await sleep(50);
  check('R reload: delta read + cache, no full read', ['transactions', 'subscriptions', 'budgets'].every(c => __reads.includes('delta:' + c) && __reads.includes('cache:' + c)) && !__reads.some(r => r.startsWith('full:')), __reads);
  set('filter-year', '2026'); set('filter-month', '0');
  check('R reload: same totals from cache (soft-deleted hidden)', num('dash-income') === 30000 && num('dash-expense') === 1300, [num('dash-income'), num('dash-expense')]);
  check('R reload: category config still applied', [...$('list-category').options].some(o => o.value === 'MedFromSavings'), null);
  check('no JS errors after relogin', __errors.length === 0, __errors);
  sessionStorage.clear();
  const pre = document.createElement('pre'); pre.id = '__results';
  pre.textContent = '\n' + out.join('\n') + '\n';
  document.body.appendChild(pre);
}
(sessionStorage.getItem('__relogin') ? afterRelogin() : sessionStorage.getItem('__results') ? afterLogout() : run()).catch(e => { const pre = document.createElement('pre'); pre.id = '__results'; pre.textContent = '\nCRASH ' + e.stack + '\n' + out.join('\n') + '\n'; document.body.appendChild(pre); });
