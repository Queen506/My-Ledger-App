# หน้าตาใหม่แบบ B "ซองงบ" Implementation Plan

**Goal:** เปลี่ยนหน้าตาทั้งแอปเป็นแบบ B (มืด/สว่าง สลับได้) โดยการคำนวณ ข้อมูล และการทำงานออฟไลน์เหมือนเดิมทุกอย่าง

**Architecture:** สีทั้งหมดเป็น CSS variable สองชุด (สว่างบน `:root`, มืดทับด้วย `data-theme` / `prefers-color-scheme`) แล้วผูกเข้า Tailwind play CDN ผ่าน `tailwind.config` ใน `index.html` จากนั้นเปลี่ยน class ใน `index.html` และใน template string ของ `app.js` เป็นชื่อสีตามความหมาย ตัวควบคุมใหม่ (ปุ่มประเภท แผ่นเลือก ลูกศรเดือน) เขียนค่ากลับเข้า `<select>` เดิมแล้วสั่ง `change` ตรรกะเดิมจึงทำงานต่อได้ไม่ต้องแก้

**Tech Stack:** HTML + Tailwind play CDN + ES module `app.js` (ไม่มี build), Chart.js จาก CDN, ฟอนต์ Anuphan จาก Google Fonts, เทสต์ด้วย `sh tests/run.sh` (headless Chrome + Firebase จำลอง)

**Spec:** `docs/superpowers/specs/2026-11-29-ui-redesign-design.md` (ตัวอย่างหน้าจอ: https://claude.ai/artifact/5o8TnY8mXvMCPEopttQfAF)

## Global Constraints

- ห้ามเปลี่ยนตรรกะการคำนวณ, Firestore, `commit()`/`addDocLocal()`/`stamp()`, `readCollection`, การซิงก์
- คง `id` เดิมทุกตัวใน `index.html` ถ้าโครงหน้าเปลี่ยน ให้ย้าย element ไปวางที่ใหม่ อย่าเปลี่ยนชื่อ
- ฟังก์ชันใหม่ที่เรียกจาก `onclick=` ต้องประกาศเป็น `window.*`
- ค่าสี token ตามตารางในสเปก: `bg surface raise side line ink muted mint sky sand rose on-mint` ทั้งโทนมืดและโทนสว่าง ใช้ hex ตามตารางนั้นเป๊ะ
- ฟอนต์ `"Anuphan", "Noto Sans Thai", system-ui, sans-serif` ขนาดเล็กสุด 12px (ห้ามมี `text-[10px]` / `text-[11px]` เหลือ) ตัวเลขเงินใส่ `tabular-nums`
- เป้าแตะขั้นต่ำ 44px แผงมุมโค้ง 16px ห้ามใช้เงาบนแผง ห้ามมีแถบสีด้านข้างการ์ด ห้ามมีป้ายตัวพิมพ์เล็กเหนือหัวข้อ
- ห้ามมีอิโมจิในหน้าที่ render แล้ว ยกเว้นข้อความใน `alert()` / `confirm()` (ไม่ได้อยู่ในหน้า และเทสต์ใช้ `confirm` ขึ้นต้น `⚠️` อยู่)
- ไม่แตะ `printMonthlyReport` (รายงานพิมพ์ยังเป็นพื้นขาว)
- ทุก task จบด้วย `sh tests/run.sh` ได้ `fail=0`
- จุดตัดคอมใช้ `md:` (768px) ตามของเดิม
- commit ทีละ task บน branch ใหม่ `ui-redesign` (ห้าม commit ลง `main` ตรงๆ)

## Review Focus

1. **ลูกศรเลื่อนเดือนข้ามปี:** ม.ค. กด ‹ ต้องได้ ธ.ค. ของปีก่อน ธ.ค. กด › ได้ ม.ค. ปีถัดไป ถ้าเลือก "ทุกเดือน" ลูกศรเลื่อนทีละปี → เทสต์ OV1 ใน Task 4
2. **รายการเก่าที่ไม่มี wallet (หมายถึง Kplus):** กดแก้ไขแล้วแถว "จ่ายจาก" ต้องขึ้น Kplus ไม่ใช่ช่องว่าง → เทสต์ REC5 ใน Task 6
3. **สลับโทนแล้วกราฟเปลี่ยนสีตาม** รวมกรณีตั้งเป็น "ตามเครื่อง" แล้วโทนเครื่องเปลี่ยน → เทสต์ TH3 ใน Task 1
4. **ยังไม่ได้ตั้งงบเดือนนั้น:** ซองต้องขึ้น "ยังไม่ตั้งเป้า" และมีปุ่มตั้งงบ ไม่ใช่ ฿0 หรือ NaN → เทสต์ OV6 ใน Task 4
5. **ชื่อหมวดหรือชื่อกระเป๋ายาวมาก:** ต้องตัดด้วย `…` ไม่ดันแถวจนล้นจอ 390px → ตรวจด้วยตาใน Task 8 (ข้อมูลจำลองเพิ่มหมวดชื่อยาว 1 ตัวใน Task 4)

---

### Task 1: ระบบสีและปุ่มสลับโทน

**Files:**
- Modify: `public/index.html` (`<head>`: font link, `<style>` tokens, `tailwind.config`, script ตั้งโทน, meta `theme-color`)
- Modify: `public/app.js` (เพิ่ม `window.setTheme`, `applyChartTheme`)
- Modify: `public/sw.js:3` (`CACHE = 'ledger-v2'`)
- Modify: `public/manifest.json` (`background_color`, `theme_color` = `#161B1D`)
- Test: `tests/tests.js`

**Interfaces:**
- Produces:
  - `window.applyTheme(pref: 'system'|'light'|'dark'): void` เป็น script ธรรมดา (ไม่ใช่ module) ใน `<head>` ตั้ง/ลบ `document.documentElement.dataset.theme` และตั้ง meta `theme-color` เป็น `#161B1D` / `#F3F5F4` ตามโทนที่ได้จริง ตอนโหลดหน้าเรียกด้วย `localStorage.theme || 'system'` (ห่อ try/catch)
  - `window.setTheme(pref): void` ใน `app.js` บันทึก `localStorage.theme` เรียก `applyTheme(pref)` แล้ว `applyChartTheme()` และถ้ามีข้อมูลให้เรียก `updateDashboardUI()`
  - `function applyChartTheme(): void` ตั้ง `Chart.defaults.color = css('--muted')` และ `Chart.defaults.borderColor = css('--line')` โดย `css(name)` = `` `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--' + name + '-rgb').trim()})` `` (คืนรูป `rgb(151 164 158)`)
  - Tailwind colors: `bg, surface, raise, side, line, ink, muted, mint, sky, sand, rose, on-mint` แต่ละตัว = `rgb(var(--<name>-rgb) / <alpha-value>)` (เก็บ token เป็น `R G B` เพื่อให้ `/50` ใช้ได้)
  - ตัวฟัง `matchMedia('(prefers-color-scheme: dark)')` เมื่อเปลี่ยนและ pref เป็น `'system'` ให้เรียก `applyChartTheme()` + `updateDashboardUI()`

- [ ] **Step 1: เขียนเทสต์ที่ fail** (ต่อท้าย `run()` ก่อนส่วน logout)

```js
setTheme('dark');
check('TH1 dark sets data-theme + stored', document.documentElement.dataset.theme === 'dark' && localStorage.getItem('theme') === 'dark', [document.documentElement.dataset.theme, localStorage.getItem('theme')]);
check('TH2 dark bg token', getComputedStyle(document.body).backgroundColor === 'rgb(22, 27, 29)', getComputedStyle(document.body).backgroundColor);
check('TH3 chart colors follow theme', Chart.defaults.color === 'rgb(151 164 158)', Chart.defaults.color);
setTheme('light');
check('TH4 light bg token', getComputedStyle(document.body).backgroundColor === 'rgb(243, 245, 244)' && document.querySelector('meta[name="theme-color"]').content === '#F3F5F4', getComputedStyle(document.body).backgroundColor);
setTheme('system');
check('TH5 system removes data-theme', !document.documentElement.dataset.theme && localStorage.getItem('theme') === 'system', document.documentElement.dataset.theme);
localStorage.setItem('theme', 'dark'); applyTheme(localStorage.getItem('theme'));
check('TH6 stored pref restores on load path', document.documentElement.dataset.theme === 'dark', document.documentElement.dataset.theme);
setTheme('system');
```

- [ ] **Step 2: รันให้เห็นว่า fail** — `sh tests/run.sh` คาดว่า TH1–TH6 FAIL (`setTheme is not defined`)
- [ ] **Step 3: ทำตาม Interfaces** เปลี่ยน font link เป็น Anuphan 400;500;600;700 แทน Prompt, `body` ใช้ `bg-bg text-ink font-sans` และ `body{background:rgb(var(--bg-rgb))}` ส่วน `tailwind.config.theme.extend.fontFamily.sans` = Anuphan stack
- [ ] **Step 4: รันเทสต์** — `sh tests/run.sh` คาดว่า `fail=0`
- [ ] **Step 5: Commit** — `git add public tests && git commit -m "ธีม: token สีสว่าง/มืด + setTheme + ฟอนต์ Anuphan"`

---

### Task 2: ไอคอน SVG และเมนู (มือถือ + คอม)

**Files:**
- Modify: `public/index.html` (sprite `<svg><symbol>` ต้น `<body>`, `#app-nav` ใหม่ทั้งก้อน, ลบ CSS `.nav-btn:has(...)`)
- Modify: `public/app.js:1504-1524` (`switchTab`)
- Test: `tests/tests.js`

**Interfaces:**
- Produces:
  - ไอคอน `<symbol id="i-…">` ชุด: `home bill cal plus search left right down sliders logout printer wallet trash edit check sun moon` viewBox 24, stroke 1.75, ปลายมน ใช้ผ่าน `<svg class="ic"><use href="#i-home"/></svg>` CSS `.ic{width:22px;height:22px;fill:none;stroke:currentColor}`
  - ปุ่มเมนูทุกปุ่มยังเป็น `.nav-btn[data-target="tab-…"]` ปุ่มที่เลือกอยู่มี class `nav-on` (เลิกใช้ `text-indigo-600`) มือถือเรียงเป็น overview, subs, record (ปุ่มกลางเด่น), calendar, search บนคอมเป็นแถบซ้าย มีชื่อแอปตัวหนังสือล้วน ปุ่ม "จดรายการ" ตามด้วยอีก 4 เมนู แล้วล่างสุดมีตัวสลับโทน `#theme-switch` (3 ปุ่ม `data-theme-pref="system|light|dark"`) กับปุ่มออกจากระบบ
  - `function syncThemeSwitch(): void` ตั้ง `aria-pressed` ให้ปุ่ม `[data-theme-pref]` ทุกตัวในหน้า (ทั้งที่อยู่ในเมนูตัวเลือกใน Task 4 ด้วย) ให้ `setTheme` เรียกฟังก์ชันนี้ทุกครั้ง

- [ ] **Step 1: เขียนเทสต์ที่ fail**

```js
switchTab('subs');
const on = [...document.querySelectorAll('.nav-btn.nav-on')].map(b => b.dataset.target);
check('NAV1 only subs active', on.length >= 1 && on.every(t => t === 'tab-subs'), on);
const order = [...document.querySelectorAll('#app-nav [data-nav-mobile] .nav-btn')].map(b => b.dataset.target);
check('NAV2 mobile order, record in middle', order.join() === 'tab-overview,tab-subs,tab-record,tab-calendar,tab-search', order);
document.querySelector('[data-theme-pref="dark"]').click();
check('NAV3 theme switch works + pressed state', document.documentElement.dataset.theme === 'dark' && document.querySelector('[data-theme-pref="dark"]').getAttribute('aria-pressed') === 'true', document.documentElement.dataset.theme);
setTheme('system'); switchTab('overview');
```

- [ ] **Step 2: รันให้ fail** — NAV1–NAV3 FAIL
- [ ] **Step 3: ทำตาม Interfaces** เมนูทำเป็นก้อนเดียว ใช้ `md:` จัดเป็นแถบซ้าย (กว้าง `md:w-56` และเนื้อหา `md:ml-56`) ส่วนแถวมือถือครอบด้วย `data-nav-mobile` ปุ่ม "จดรายการ" บนคอมเรียก `resetFormState(); switchTab('record')`
- [ ] **Step 4: รันเทสต์** — `fail=0`
- [ ] **Step 5: Commit** — `"เมนูใหม่: ไอคอน SVG แถบล่าง/แถบซ้าย + ตัวสลับโทน"`

---

### Task 3: เปลี่ยนสีเป็นชื่อตามความหมาย และเอาอิโมจิออกทั้งแอป

**Files:**
- Modify: `public/index.html` (ทุกหัวข้อ ป้าย และปุ่มที่มีอิโมจิ ลบอิโมจิออกหรือแทนด้วยไอคอน; class สีเดิมเปลี่ยนเป็น token)
- Modify: `public/app.js` (template string ทั้งหมดที่มี class สี / อิโมจิ)
- Test: `tests/tests.js` (แก้ค่าที่คาดตามข้อความใหม่)

**Interfaces:**
- Produces (ให้ Task 4–7 ใช้):
  - ตารางเปลี่ยน class: `bg-white→bg-surface`, `bg-slate-50→bg-bg`, `bg-slate-100/200→bg-raise`, `text-slate-800/700→text-ink`, `text-slate-600/500/400→text-muted`, `border-slate-100/200→border-line`, `indigo-*→mint` (`bg-indigo-600 text-white` → `bg-mint text-on-mint`), `red-*→rose`, `green-*/emerald-*→mint`, `amber-*→sand`, `blue-*→sky`, `purple-*→sand`, เงา `shadow-*` บนแผง → ลบออก
  - สีตามประเภทรายการ (ใช้ทุกที่ที่แสดงยอด): income/refund `text-mint`, expense `text-ink`, savings `text-sky`, transfer `text-muted`, ยอดติดลบหรือเกินงบ `text-rose`
  - ข้อความสถานะบิล: `'จ่ายแล้วเดือนนี้ (dd/mm)'`, `'วันนี้บันทึกแล้ว N ครั้ง (฿X)'`, `'ยังไม่จ่าย'` (ตัด ✅ ⏳ ออก) และใส่ในป้าย `span.badge` สี mint หรือ sand
  - เครื่องหมายเปลี่ยนแปลง: `▲ X (P%)` → `+X (P%)`, `▼` → `−` (U+2212)
  - ลำดับใน `renderTopExpenses`: เลข `1.` `2.` … แทนเหรียญ
  - ปุ่มแก้/ลบในรายการ: ไอคอน `#i-edit` / `#i-trash` พร้อม `aria-label` และคง `data-action` เดิม

- [ ] **Step 1: แก้เทสต์ให้คาดข้อความใหม่ (จะ fail ก่อน)**
  - `tests.js:35`: `classList.contains('text-red-500')` → `'text-rose'`
  - `:42`: `'▲ 1,200 (1200%)'` → `'+1,200 (1200%)'`, `.text-red-500` → `.text-rose`
  - `:43`: `'▲ 30,000'` → `'+30,000'`, `.text-emerald-600` → `.text-mint`
  - `:46`: `'100 800 ▲ 700 (700%)'` → `'100 800 +700 (700%)'`
  - `:175 :187 :200 :324`: ตัด `'✅ '` ออกจากค่าที่คาด
  - เพิ่ม:
  ```js
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{25B2}\u{25BC}]/u;
  for (const t of ['overview','subs','calendar','record','search']) { switchTab(t); check('E1 no emoji in tab ' + t, !EMOJI.test(document.getElementById('tab-' + t).innerText), document.getElementById('tab-' + t).innerText.match(EMOJI)); }
  check('E2 no emoji in nav/login/modals', !EMOJI.test(document.getElementById('app-nav').innerText + document.getElementById('login-overlay').innerText + document.getElementById('wallet-modal').innerText + document.getElementById('cat-modal').innerText), null);
  check('E3 no tiny text left', !document.querySelector('[class*="text-[10px]"],[class*="text-[11px]"]'), document.querySelector('[class*="text-[10px]"]')?.outerHTML.slice(0,120));
  switchTab('overview');
  ```
- [ ] **Step 2: รันให้ fail** — ข้อที่แก้และ E1–E3 FAIL
- [ ] **Step 3: กวาด class และอิโมจิตาม Interfaces** ใน `index.html` และ `app.js` (หาด้วย `grep -n "text-\[10px\]\|indigo\|slate-\|red-\|emerald-\|green-\|amber-\|blue-\|purple-"` และ regex อิโมจิเดียวกับเทสต์) ข้อความใน `alert()` / `confirm()` คงไว้ตามเดิม ส่วนสีใน `renderExpensePieChart`, `renderYearlyChart`, `renderMomTrend` ให้อ่านจาก token ผ่าน helper `css(name)` ตัวเดียวกับ Task 1 (`renderMomTrend` ใช้สีของซองที่หมวดนั้นอยู่: needs→`sky`, wants→`sand`)
- [ ] **Step 4: รันเทสต์** — `fail=0`
- [ ] **Step 5: Commit** — `"สีตามความหมาย + เอาอิโมจิออกทั้งแอป"`

---

### Task 4: หน้าภาพรวมบนมือถือ

**Files:**
- Modify: `public/index.html:71-292` (`#tab-overview`)
- Modify: `public/app.js` (`renderTopExpenses`, `renderRecentList`, `updateDashboardUI` ส่วนเรียกกราฟวงกลม และเพิ่มฟังก์ชันด้านล่าง)
- Modify: `tests/mock-firestore.js` (เพิ่มรายการรายจ่ายหมวดชื่อยาว 1 รายการใน ม.ค. 2026 ถ้าทำให้ตัวเลขในเทสต์เดิมเปลี่ยน ให้ใช้ปีอื่นแทน เช่น มี.ค. 2025)
- Test: `tests/tests.js`

**Interfaces:**
- Consumes: token และไอคอนจาก Task 1–3, `[data-theme-pref]` + `syncThemeSwitch()` จาก Task 2
- Produces:
  - `window.stepMonth(delta: -1|1): void` ถ้า `#filter-month` ไม่ใช่ `'all'` ให้เลื่อนเดือนและข้ามปีผ่าน `#filter-year` ถ้าเป็น `'all'` ให้เลื่อนปี ถ้าปีที่ได้ไม่มีใน `<option>` ของ `#filter-year` ไม่ต้องทำอะไร ตั้งค่าแล้วสั่ง `change` กับ select ที่เปลี่ยน
  - `#dash-menu` เมนูตัวเลือก (เปิดจากปุ่ม `#btn-dash-menu`) รวม `#dash-mode-month`/`#dash-mode-cycle` (ย้ายมาจาก `#dash-mode-wrap` แต่ id เดิม), `#budget-toggle-btn`, ปุ่มพิมพ์, `[data-theme-pref]` ×3 และ `#btn-logout` บนคอม (Task 5) ปุ่มเหล่านี้ไปโผล่ในแถบบนแทน
  - ซอง 3 ใบใช้ `id` เดิม `budget-{needs,wants,sav}-{text,bar,left}`, `budget-remain-total`, `budget-remain-days` ซองมี `data-env="needs|wants|sav"` และแถบลิ้นซองสีด้านบน (`sky` / `sand` / `mint`)
  - `renderTopExpenses(expenseData)` สร้าง `#spend-stack` (แถบเดียว มี `<i data-cat style="flex:<amount>">` หนึ่งตัวต่อหมวด) และรายการใน `#top-expenses` แต่ละแถว `[data-top-cat]` มีลำดับ หมวด % ยอด ถ้าไม่ใช่จอกว้าง (`matchMedia('(min-width:768px)')` ไม่ match) แสดง 5 แถวแรก และรวมที่เหลือเป็นแถว `[data-top-rest]` ข้อความ `อื่น ๆ N หมวด` สีหมวดไล่เฉดตามซองจาก `bucketMap`
  - `renderExpensePieChart` เลิกถูกเรียกจาก `updateDashboardUI` และ `#expensePieChart` ถูกเอาออกจากหน้า ส่วนตัวฟังก์ชันเก็บไว้ ไม่ลบ
  - `renderRecentList(data)` จัดกลุ่มตามวัน หัวกลุ่ม `[data-day]` ข้อความ `วันนี้` / `เมื่อวาน` / `d เดือนย่อ` (ใช้ `txDay(t)` เทียบกับ `todayString()`)
  - ส่วนพับ: `<details data-fold>` 4 ก้อน ห่อ `#goals-card`, การ์ดแนวโน้มทั้งปี, การ์ดเงินเหลือรายเดือน, `#mom-card` (คง class `hidden` ของ goals/mom ตามตรรกะเดิม) และ `window.syncFolds(isWide: boolean): void` ตั้ง `open` = `isWide` เรียกตอนเริ่มและเมื่อ media query เปลี่ยน
  - `#budget-form` บนมือถือแสดงเป็นแผ่นเลื่อนขึ้นจากล่าง (fixed, `inset-x-0 bottom-0`, มีพื้นหลังจาง) บน `md:` เป็นกล่องกลางจอ ปุ่มและการ submit เหมือนเดิม

- [ ] **Step 1: เขียนเทสต์ที่ fail**

```js
set('filter-year', '2026'); set('filter-month', '0');
stepMonth(-1);
check('OV1 Jan prev -> Dec 2025', $('filter-month').value === '11' && $('filter-year').value === '2025', [$('filter-month').value, $('filter-year').value]);
stepMonth(1);
check('OV1b Dec next -> Jan 2026', $('filter-month').value === '0' && $('filter-year').value === '2026', [$('filter-month').value, $('filter-year').value]);
set('filter-month', 'all'); stepMonth(-1);
check('OV1c all months steps year', $('filter-month').value === 'all' && $('filter-year').value === '2025', $('filter-year').value);
set('filter-year', '2026'); set('filter-month', '0');
const segs = [...document.querySelectorAll('#spend-stack [data-cat]')];
check('OV2 stack has one segment per expense category', segs.length === document.querySelectorAll('#top-expenses [data-top-cat]').length + (document.querySelector('[data-top-rest]') ? Number(document.querySelector('[data-top-rest]').dataset.topRest) : 0), segs.length);
check('OV3 top list ranked with numbers', document.querySelector('#top-expenses [data-top-cat]').textContent.trim().startsWith('1.'), document.querySelector('#top-expenses [data-top-cat]')?.textContent);
const dayHdr = [...document.querySelectorAll('#recent-5-list [data-day]')].map(h => h.textContent.trim());
check('OV4 recent grouped by day, valid headers', dayHdr.length >= 1 && dayHdr.every(h => h === 'วันนี้' || h === 'เมื่อวาน' || /^\d{1,2} \S+$/.test(h)) && new Set(dayHdr).size === dayHdr.length, dayHdr);
syncFolds(false);
check('OV5 folds closed on phone', [...document.querySelectorAll('details[data-fold]')].every(d => !d.open) && document.querySelectorAll('details[data-fold]').length === 4, document.querySelectorAll('details[data-fold]').length);
syncFolds(true);
check('OV5b folds open on desktop', [...document.querySelectorAll('details[data-fold]')].every(d => d.open), null);
check('OV6 no budget -> envelope says not set, has set button', $('budget-wants-text').textContent.includes('ยังไม่ตั้งเป้า') && document.querySelector('[data-env="wants"]') && !/NaN/.test(document.querySelector('[data-env="wants"]').textContent), $('budget-wants-text').textContent);
check('OV7 pie chart removed', !$('expensePieChart'), null);
```

- [ ] **Step 2: รันให้ fail** — OV1–OV7 FAIL
- [ ] **Step 3: ทำตาม Interfaces และลำดับในสเปก** แถบบน → บิลใกล้ครบกำหนด → รวมเหลือใช้ได้ → สามซอง → ตัวเลขสรุปเดือน (`#dash-income` ฯลฯ เป็นแถวตัวเลข ไม่ใช่การ์ด) → ใช้ไปกับอะไร → กระเป๋าเงิน (`#wallet-balances` แถวเลื่อนแนวนอน ปุ่ม `#btn-wallet-mgr` ข้อความ "จัดการ") → ล่าสุด → ส่วนพับ ชื่อเดือนในแถบบนแตะแล้วเปิด `#filter-month`/`#filter-year` (ทำเป็น select โปร่งใสวางทับ หรือใช้ `showPicker()`)
- [ ] **Step 4: รันเทสต์** — `fail=0`
- [ ] **Step 5: Commit** — `"ภาพรวมใหม่ (มือถือ): ซองงบ แถบสัดส่วน เลื่อนเดือน ส่วนพับ"`

---

### Task 5: หน้าภาพรวมบนคอม

**Files:**
- Modify: `public/index.html` (`#tab-overview` เพิ่ม class `md:` สำหรับตาราง 12 คอลัมน์ และแถบบนบนคอม)
- Modify: `public/app.js` (`renderYearlyChart`: แท่งสี `raise`, เดือนที่เลือกเป็น `mint`, เส้นประงบสี `sand` ถ้ามีงบของปีที่แสดง)

**Interfaces:**
- Consumes: โครงจาก Task 4
- Produces: บน `md:` ผังเป็น `ซอง(5) | ใช้ไปกับอะไร(7)` → `กระเป๋า+บิลใกล้ครบกำหนด(12)` → `แนวโน้ม(8) | ล่าสุด(4)` → `เทียบเดือนก่อน(6) | เป้าหมาย(6)` → `เงินเหลือรายเดือน(12)` ส่วนปุ่มในเมนูตัวเลือก (สลับมุมมอง ตั้งงบ พิมพ์) แสดงเป็นแถวในแถบบนด้วย `hidden md:flex` และซ่อนปุ่มเมนูตัวเลือกด้วย `md:hidden` ปุ่มสลับโทนกับปุ่มออกจากระบบบนคอมอยู่ในแถบซ้าย (Task 2) รายการใน "ใช้ไปกับอะไร" แสดงครบทุกหมวด 2 คอลัมน์

- [ ] **Step 1: เพิ่มเทสต์**

```js
const exp = __yearlyDatasets().find(d => d.label === 'รายจ่าย');
check('DK1 yearly expense bars highlight selected month (Jan)', Array.isArray(exp?.backgroundColor) && exp.backgroundColor[0] !== exp.backgroundColor[1] && new Set(exp.backgroundColor.slice(1)).size === 1, exp?.backgroundColor);
```
(เพิ่ม `window.__yearlyDatasets = () => charts['yearly']?.data.datasets` ใน `app.js` ไว้ให้เทสต์ใช้)
- [ ] **Step 2: รันให้ fail** — DK1 FAIL
- [ ] **Step 3: ทำตาม Interfaces**
- [ ] **Step 4: รันเทสต์** — `fail=0` แล้วดูด้วยตาใน `tests/build/index.html` (รัน `python -m http.server 8765 --directory tests/build` แล้วเปิดในเบราว์เซอร์ในแอป) ที่ 1280px ทั้งสองโทน เทียบกับตัวอย่าง "แบบ B บนคอม"
- [ ] **Step 5: Commit** — `"ภาพรวมใหม่ (คอม): ตาราง 12 คอลัมน์ + กราฟรายปีตามธีม"`

---

### Task 6: หน้าจดรายการ

**Files:**
- Modify: `public/index.html:401-463` (`#tab-record`) และเพิ่ม `#picker-sheet` (แผ่นเลือกจากล่าง ใช้ได้หลายที่)
- Modify: `public/app.js` (เพิ่มฟังก์ชันด้านล่าง และเรียก `syncRecordRows()` ใน `resetFormState`, `editItem`, และหลัง `populateCategoryDropdown`)
- Test: `tests/tests.js`

**Interfaces:**
- Consumes: ไอคอน `#i-right` และ token
- Produces:
  - `<select id="type|category|wallet|to-wallet">` เดิมยังอยู่ แต่ซ่อนด้วย class `sr-only` (ไม่ใช่ `hidden` เพื่อให้ฟอร์ม `required` ยังทำงาน)
  - ปุ่มประเภท `[data-type-btn="expense|income|savings|more"]` ปุ่ม `more` เปิดตัวเลือก `refund` / `transfer` และ `window.setRecordType(type: string): void` ตั้ง `#type` แล้วสั่ง `change` และตั้ง `aria-pressed` (ถ้าเป็น refund/transfer ปุ่ม `more` เป็น pressed และป้ายเปลี่ยนเป็นชื่อประเภทนั้น)
  - แถวให้แตะ `[data-row="category|wallet|to-wallet"]` แต่ละแถวแสดงข้อความของ option ที่เลือกอยู่ (`select.selectedOptions[0]?.text`) แถว `to-wallet` แสดงเฉพาะตอน `#to-wallet-group` ไม่ซ่อน
  - `window.openPicker(selectId: string): void` สร้างรายการใน `#picker-sheet` จาก `options` ของ select นั้น (ข้าม option ที่ disabled) แต่ละตัวเป็น `[data-pick="<value>"]` ส่วน `window.pickValue(value)` ตั้งค่า select สั่ง `change` ปิดแผ่น แล้ว `syncRecordRows()` ถ้าเป็นแผ่นของหมวด ท้ายรายการมีปุ่ม "จัดการหมวดหมู่" เรียก `openCategoryManager(type)`
  - `function syncRecordRows(): void` อัปเดตข้อความทุกแถว และ `aria-pressed` ของปุ่มประเภท
  - `function frequentCategories(type: string, days = 60, n = 4): string[]` นับ `allTransactions` ประเภทนั้นที่ `txDay(t) >= todayString() - days` เรียงจากมากไปน้อย ถ้าเท่ากันเรียงตามชื่อ คืนเฉพาะชื่อที่ยังมีใน `categories[type]` ชิปอยู่ใน `#freq-cats` แต่ละตัวเป็น `[data-freq]` แตะแล้ว `pickValue` ของหมวด
  - `#amount` มี `inputmode="decimal"` ตัวใหญ่ กึ่งกลาง และ `#submit-btn` เป็น `bg-mint text-on-mint` เต็มความกว้าง

- [ ] **Step 1: เขียนเทสต์ที่ fail**

```js
switchTab('record'); resetFormState();
setRecordType('income');
check('REC1 type button sets select + repopulates', $('type').value === 'income' && [...$('category').options].some(o => categories.income.includes(o.value)) && document.querySelector('[data-type-btn="income"]').getAttribute('aria-pressed') === 'true', $('type').value);
setRecordType('expense'); openPicker('category');
const picks = [...document.querySelectorAll('#picker-sheet [data-pick]')].map(b => b.dataset.pick);
check('REC2 picker mirrors select options', picks.join() === [...$('category').options].filter(o => !o.disabled).map(o => o.value).join(), picks);
pickValue(picks[1]);
check('REC3 pick writes back + row text', $('category').value === picks[1] && document.querySelector('[data-row="category"]').textContent.includes(picks[1]), [$('category').value, document.querySelector('[data-row="category"]').textContent]);
check('REC4 frequent cats from last 60 days', JSON.stringify(frequentCategories('expense')) === JSON.stringify(/* ค่าจากข้อมูลจำลอง ม.ค. 2026 เรียงตามจำนวนครั้ง */ __expectFreq), frequentCategories('expense'));
const legacy = allTransactions.find(t => !t.wallet);
if (legacy) { editItem(legacy.id); check('REC5 legacy no-wallet row shows Kplus', document.querySelector('[data-row="wallet"]').textContent.includes(walletLabel('Kplus')), document.querySelector('[data-row="wallet"]').textContent); resetFormState(); }
setRecordType('transfer');
check('REC6 transfer shows to-wallet row', !document.querySelector('[data-row="to-wallet"]').closest('.hidden'), null);
setRecordType('expense'); switchTab('overview');
```

(`__expectFreq`: ก่อนเขียนเทสต์ให้นับจาก seed ใน `mock-firestore.js` แล้วใส่ array ตรงๆ ในเทสต์ ถ้าไม่มีรายการที่ไม่มี wallet ให้เพิ่ม 1 รายการใน seed ปี 2024 ซึ่งไม่กระทบตัวเลขเดิม)

- [ ] **Step 2: รันให้ fail** — REC1–REC6 FAIL
- [ ] **Step 3: ทำตาม Interfaces** (ลำดับในหน้า: หัว (ยกเลิก / `#record-title`) → จำนวนเงิน → ปุ่มประเภท → แผงแถว หมวด / จ่ายจาก / โอนไปยัง / วันที่ (`#date`) / หมายเหตุ (`#description`) → ชิปหมวดที่ใช้บ่อย → ปุ่มบันทึก) บน `md:` ฟอร์มกว้างไม่เกิน `max-w-[480px]` กลางจอ
- [ ] **Step 4: รันเทสต์** — `fail=0` (เทสต์เดิมที่ submit ฟอร์ม เช่น A3, A4 ต้องผ่านโดยไม่แก้)
- [ ] **Step 5: Commit** — `"หน้าจดใหม่: ปุ่มประเภท แผ่นเลือก หมวดที่ใช้บ่อย"`

---

### Task 7: บิล ปฏิทิน ค้นหา modal ล็อกอิน และหน้ากำลังโหลด

**Files:**
- Modify: `public/index.html` (`#tab-subs`, `#tab-calendar`, `#tab-search`, `#wallet-modal`, `#cat-modal`, modal อื่น, `#login-overlay`, `#global-loading`)
- Modify: `public/app.js` (`renderSubscriptions`, `renderCalendar`, `openDayDetail`, `renderFullList`, `renderWalletManager`, `renderCategoryManager`, `renderDueBills` เฉพาะ markup)

**Interfaces:**
- Consumes: token, ไอคอน, `span.badge` และสีตามประเภทรายการจาก Task 3, รูปแบบหัวกลุ่มวัน `[data-day]` จาก Task 4
- Produces:
  - **บิล:** เป็นแถวในแผง สถานะใช้ `span.badge` ส่วนปุ่มจ่ายเป็นปุ่มรอง `bg-raise` คง `data-sub-status`, `data-due-sub`, `data-sub-note` และ `data-action` เดิม
  - **ปฏิทิน:** วันนี้มีวง `ring-2 ring-mint` วันที่มีรายการมีจุดหรือยอดเล็ก `text-muted`
  - **ค้นหา:** ผลลัพธ์จัดกลุ่มตาม `[data-day]` แบบเดียวกับ "ล่าสุด" ปุ่ม export CSV/JSON เป็นปุ่มรองในแถวตัวกรอง (หน้านี้ไม่มีเมนูตัวเลือก)
  - **modal:** บนมือถือเป็นแผ่นเลื่อนขึ้นจากล่าง (คงของเดิม `items-end md:items-center`) พื้นเป็น `bg-surface`
  - **ล็อกอินและหน้ากำลังโหลด:** `bg-bg` ชื่อแอปตัวหนังสือล้วน ปุ่มล็อกอินเป็น `bg-mint text-on-mint` ตัวหมุนโหลดเป็นสี `mint`

- [ ] **Step 1: ไม่มีเทสต์ใหม่** (หน้าตาล้วน เทสต์เดิม B2, D1, F2, A1, A2, B4, B5, D2 คลุมพฤติกรรมอยู่แล้ว และ E1–E3 จาก Task 3 คลุมเรื่องอิโมจิ) ให้รันก่อนแก้ — `sh tests/run.sh` ต้องได้ `fail=0`
- [ ] **Step 2: แก้ทีละหน้าตาม Interfaces** รันเทสต์หลังแก้แต่ละหน้า
- [ ] **Step 3: รันเทสต์** — `fail=0`
- [ ] **Step 4: Commit** — `"บิล ปฏิทิน ค้นหา modal ล็อกอิน: หน้าตาใหม่"`

---

### Task 8: ตรวจด้วยตา ตรวจออฟไลน์ และอัปเดตเอกสาร

**Files:**
- Modify: `PROGRESS.md`

- [ ] **Step 1: รันเทสต์ทั้งหมด** — `sh tests/run.sh` ต้องได้ `fail=0` จดจำนวนข้อที่ผ่าน
- [ ] **Step 2: ดูด้วยตา** — เปิด `tests/build/index.html` ผ่าน `python -m http.server 8765 --directory tests/build` ในเบราว์เซอร์ในแอป ดูทั้ง 5 แท็บ และ modal จัดการกระเป๋า/หมวด และฟอร์มตั้งงบ ที่ความกว้าง 390px และ 1280px ทั้งโทนมืดและโทนสว่าง ตรวจว่า:
  - ไม่มีอะไรล้นแนวนอน
  - หมวดชื่อยาว (ที่เพิ่มใน Task 4) ตัดด้วย `…`
  - ปุ่มกลางแถบล่างไม่ทับเนื้อหา
  - เส้นโฟกัสคีย์บอร์ดมองเห็นได้
- [ ] **Step 3: ตรวจความต่างสี** — ใช้สคริปต์ Python สั้นๆ คำนวณ contrast ratio ของ `muted/surface`, `muted/bg`, `mint/surface`, `rose/surface`, `sand/surface`, `on-mint/mint` ทั้งสองโทน ทุกคู่ต้อง ≥ 4.5
- [ ] **Step 4: ตรวจออฟไลน์ (ทำด้วยมือ หลัง deploy เท่านั้น)** — จดไว้ใน PROGRESS ว่าต้องเปิดแอปตอนออนไลน์ 2 ครั้ง เพื่อให้ได้ cache `ledger-v2` แล้วค่อยลองปิดเน็ต (ฟอนต์ต้องขึ้น หรือถ้าไม่ขึ้นก็ต้องตกไปใช้ Noto Sans Thai/system โดยไม่พัง)
- [ ] **Step 5: อัปเดต `PROGRESS.md`** — ย้ายงานนี้จาก "กำลังทำ" ไปไว้ใน "ทำเสร็จแล้ว" พร้อมจำนวนเทสต์ที่ผ่าน และบอกว่ายังไม่ได้ deploy
- [ ] **Step 6: Commit** — `"PROGRESS: หน้าตาใหม่แบบ B เสร็จ (ยังไม่ deploy)"` แล้วรอเจ้าของสั่ง merge/deploy เอง
