import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, getDocs, getDocsFromCache, query, where, serverTimestamp, updateDoc, doc, setDoc, writeBatch } 
from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";

// 2. --- CONFIG ---
const firebaseConfig = {
      apiKey: "AIzaSyBouqA5x3XiOISRx0z0cq4mCOV_UwnvQtY",
  authDomain: "ledger-app-83f7b.firebaseapp.com",
  projectId: "ledger-app-83f7b",
  storageBucket: "ledger-app-83f7b.firebasestorage.app",
  messagingSenderId: "249709513932",
  appId: "1:249709513932:web:d91d53b97c3a01f4ea0669",
  measurementId: "G-BETC3RMGQW"
};

const app = initializeApp(firebaseConfig);
// เก็บข้อมูลไว้ในเครื่อง (IndexedDB): เปิดออฟไลน์ได้ และเขียนออฟไลน์จะเข้าคิวแล้วซิงก์เองเมื่อออนไลน์
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
navigator.serviceWorker?.register('/sw.js').catch(() => {});

// ออฟไลน์: promise ของการเขียนจะค้างจนกว่าจะต่อเน็ตได้ (แต่ข้อมูลเข้าคิวในเครื่องแล้ว) จึงไม่รอ
// shortcut: navigator.onLine เป็น true ตอนต่อ wifi ที่ไม่มีเน็ต → ปุ่มจะค้าง "..." จนเน็ตกลับ, ถ้าเจอบ่อยค่อยเปลี่ยนเป็น timeout
function commit(p) {
    if (navigator.onLine) return p;
    p.catch(e => alert('ซิงก์ข้อมูลไม่สำเร็จ: ' + e.message));
}
// สร้าง id ฝั่งเครื่องก่อน (addDoc ต้องรอ server ถึงจะได้ id)
async function addDocLocal(col, data) {
    const ref = doc(collection(db, col));
    await commit(setDoc(ref, stamp(data)));
    return ref;
}
// ทุกการเขียนต้องติด updatedAt (เวลา server) เพื่อให้ loadData อ่านเฉพาะที่เปลี่ยนได้
const stamp = d => ({ ...d, updatedAt: serverTimestamp() });
const auth = getAuth(app);

// --- 2. DATA ---
const categories = {
    expense: ['Groceries', 'Rentals', 'Insurance', 'Utilities', 'Health', 'Transportation','Education', 'Parents', 'Shopping', 'Gift', 'Game'],
    income: ['Salary', 'Freelance', 'Income', 'ยอดยกมา/ปรับยอด'],
    savings: ['Savings', 'Stocks', 'Crypto', 'Mutual Funds'],
    refund: [],
    transfer: ['โอนเงิน/ย้ายเงิน']
};
categories.refund = [...categories.expense];
const bucketMap = {
    needs: ['Groceries', 'Rentals', 'Insurance', 'Utilities', 'Transportation', 'Education', 'Health', 'Parents' ],
    wants: [ 'Shopping', 'Gift', 'Game'],
    saved: [] // หมวดที่จ่ายจากเงินออมที่เก็บไว้ (ไม่นับเข้างบจำเป็น/ความสุข)
};

const WALLET_LABELS = {
    'Kplus': 'Kplus',
    'TrueMoney': 'TrueMoney',
    'ShopeePay': 'ShopeePay',
    'Paotang': 'เป๋าตัง',
    'KrungsriNext': 'KrungsriNext',
    'ttb': 'ttb',
    'CreditCard': 'บัตรเครดิต',
    'Cash': 'เงินสด',
    'tsb': 'tsb',
    'KKP': 'KKP'
};

let allTransactions = [];
let allSubscriptions = [];
let allBudgets = {};
let charts = {};
let currentBudget = { type: 'fixed', value: 0 };
let currentWalletBalances = {};

window.formatNumberShort = function(num) {
    return parseFloat(num).toLocaleString(undefined, {minimumFractionDigits: 0, maximumFractionDigits: 2});
}
window.formatMoney = function(num) {
    return parseFloat(num).toLocaleString(undefined, {minimumFractionDigits: 0, maximumFractionDigits: 2});
}

function todayString(t = new Date()) {
    return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, '0') + "-" + String(t.getDate()).padStart(2, '0');
}

// วันที่ของรายการเป็น 'YYYY-MM-DD' ตามเวลาเครื่อง — ใช้ตัวนี้ทุกที่แทน new Date(t.date) / t.date.substring()
// ข้อมูลเก่าจาก Google Sheets อาจเป็น ISO มีเวลา (เช่น 2024-01-15T17:00:00.000Z = 16 ม.ค. เวลาไทย)
function txDay(t) {
    const s = String(t.date || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    if (isNaN(d)) return s.substring(0, 10);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');
}
function txDate(t) {
    const [y, m, d] = txDay(t).split('-').map(Number);
    return new Date(y, m - 1, d);
}

// --- 3. CORE FIREBASE FUNCTIONS ---
// ลดการอ่าน: ปกติขอ server เฉพาะเอกสารที่ updatedAt ใหม่กว่าครั้งก่อน แล้วอ่านทั้งหมดจาก cache ในเครื่อง (ไม่นับค่าอ่าน)
// อ่านเต็มจาก server ครั้งแรกและทุก 7 วัน: เก็บกวาดสิ่งที่แก้/ลบจากที่อื่นโดยไม่มี updatedAt (Firebase Console, migrate.html)
const FULL_SYNC_MS = 7 * 864e5;
const lsNum = k => { try { return +localStorage.getItem(k) || 0; } catch (e) { return 0; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

async function readCollection(name, full) {
    const col = collection(db, name), key = 'syncAt-' + name;
    const since = full ? 0 : lsNum(key);
    let snap = await getDocs(since ? query(col, where('updatedAt', '>=', new Date(since))) : col);
    const fresh = !snap.metadata.fromCache; // false = ออฟไลน์ ได้ของจาก cache
    let max = since;
    snap.docs.forEach(d => { const u = d.data().updatedAt; if (u && u.toMillis) max = Math.max(max, u.toMillis()); });
    if (since) {
        snap = await getDocsFromCache(col); // getDocs ด้านบนอัปเดต cache แล้ว จึงได้ข้อมูลครบล่าสุด
        if (snap.empty) return readCollection(name, true); // cache ถูกล้างแต่ localStorage ยังอยู่
    }
    if (fresh) lsSet(key, max || 1); // 1 = ยังไม่มีเอกสารไหนมี updatedAt
    const docs = snap.docs.filter(d => !d.data().deleted).map(d => {
        const { updatedAt, deleted, ...data } = d.data();
        return { id: d.id, ...data };
    });
    return [docs, fresh];
}

async function loadData() {
    try {
        const full = Date.now() - lsNum('fullSyncAt') > FULL_SYNC_MS;
        const res = await Promise.all(['transactions', 'subscriptions', 'budgets'].map(n => readCollection(n, full)));
        if (full && res.every(r => r[1])) lsSet('fullSyncAt', Date.now());
        allTransactions = res[0][0];
        allSubscriptions = res[1][0];
        allBudgets = {};
        res[2][0].forEach(({ id, ...data }) => { allBudgets[id] = data; });

        // หมวดหมู่ที่ผู้ใช้ตั้งเอง (เก็บไว้ใน budgets/config-categories)
        if (allBudgets['config-categories']) {
            applyCategoryConfig(allBudgets['config-categories']);
            delete allBudgets['config-categories'];
            refreshCategoryDropdowns();
        }
        // กระเป๋าเงินที่ผู้ใช้ตั้งเอง (เก็บไว้ใน budgets/config-wallets)
        if (allBudgets['config-wallets']) {
            applyWalletConfig(allBudgets['config-wallets']);
            delete allBudgets['config-wallets'];
            refreshWalletSelects();
        }
        rebuildSearchCategoryFilter();

        document.getElementById('global-loading').style.display = 'none';
        updateDashboardUI();
        updateSearchUI();
        renderSubscriptions();
    } catch (error) {
        document.getElementById('global-loading').style.display = 'none';
        alert('เกิดข้อผิดพลาดในการโหลดข้อมูล Firebase: ' + error.message);
    }
}

// --- 4. TRANSACTIONS CRUD ---
window.addTransaction = async function(e) {
    e.preventDefault();
    const btn = document.getElementById('submit-btn');
    btn.textContent = 'กำลังบันทึก...';
    btn.disabled = true;

    const form = document.getElementById('transaction-form');
    const editId = form.dataset.editId;

    const formData = {
        type: document.getElementById('type').value,
        category: document.getElementById('type').value === 'transfer' ? 'โอนเงิน/ย้ายเงิน' : document.getElementById('category').value,
        amount: parseFloat(document.getElementById('amount').value),
        date: document.getElementById('date').value,
        description: document.getElementById('description').value,
        wallet: document.getElementById('wallet').value,
        toWallet: document.getElementById('type').value === 'transfer' ? document.getElementById('to-wallet').value : ''
    };

    if(formData.type === 'transfer' && formData.wallet === formData.toWallet) {
        alert("ไม่สามารถโอนเงินเข้ากระเป๋าตัวเองได้ครับ");
        btn.textContent = editId ? 'บันทึกการแก้ไข' : 'บันทึกข้อมูล';
        btn.disabled = false;
        return;
    }

    try {
        if (editId) {
            await commit(updateDoc(doc(db, "transactions", editId), stamp(formData)));
            const index = allTransactions.findIndex(t => t.id === editId);
            if(index > -1) allTransactions[index] = { ...allTransactions[index], ...formData }; // คง subId เดิมไว้
        } else {
            const docRef = await addDocLocal("transactions", formData);
            allTransactions.push({ id: docRef.id, ...formData });
        }

        resetFormState();
        updateDashboardUI();
        updateSearchUI();
        switchTab(editId ? 'search' : 'overview');
    } catch (error) {
        btn.textContent = editId ? 'บันทึกการแก้ไข' : 'บันทึกข้อมูล';
        btn.disabled = false;
        alert('เกิดข้อผิดพลาด: ' + error.message);
    }
};
document.getElementById('transaction-form').addEventListener('submit', window.addTransaction);

window.deleteItem = async function(id) {
    if(confirm('ยืนยันการลบรายการนี้?')) {
        document.getElementById('global-loading').style.display = 'flex';
        try {
            await commit(updateDoc(doc(db, "transactions", id), stamp({ deleted: true }))); // ลบแบบติดธง ให้เครื่องอื่นรู้ผ่าน updatedAt
            allTransactions = allTransactions.filter(t => t.id !== id);
            document.getElementById('global-loading').style.display = 'none';
            updateDashboardUI();
            updateSearchUI();
        } catch (error) {
            document.getElementById('global-loading').style.display = 'none';
            alert('ลบข้อมูลไม่สำเร็จ: ' + error.message);
        }
    }
};

// --- 4.1 WALLET BALANCE ADJUSTMENT ---
window.editWalletBalance = async function(walletName) {
    const current = currentWalletBalances[walletName] || 0;
    const label = walletLabel(walletName);
    const input = prompt(
        `แก้ไขยอดเงินคงเหลือของ "${label}"\nยอดปัจจุบัน: ฿${formatMoney(current)}\n\nกรอกยอดที่ถูกต้อง:`,
        String(Math.round(current * 100) / 100)
    );
    if (input === null) return;

    const newBalance = parseFloat(String(input).replace(/,/g, ''));
    if (isNaN(newBalance)) {
        alert('กรุณากรอกตัวเลขให้ถูกต้องครับ');
        return;
    }

    const diff = Math.round((newBalance - current) * 100) / 100;
    if (diff === 0) return;

    const diffText = (diff > 0 ? '+' : '-') + '฿' + formatMoney(Math.abs(diff));
    if (!confirm(`ปรับยอด ${label} จาก ฿${formatMoney(current)} เป็น ฿${formatMoney(newBalance)}\n(ส่วนต่าง ${diffText})\n\nยืนยัน?`)) return;

    document.getElementById('global-loading').style.display = 'flex';

    // เก็บเป็นรายการ "ปรับยอด" (ค่าติดลบได้) ไม่นับรวมในรายรับ/รายจ่าย
    const formData = {
        type: 'adjust',
        category: 'ยอดยกมา/ปรับยอด',
        amount: diff,
        date: todayString(),
        description: `ปรับยอดกระเป๋า ${label}`,
        wallet: walletName,
        toWallet: ''
    };

    try {
        const docRef = await addDocLocal("transactions", formData);
        allTransactions.push({ id: docRef.id, ...formData });
        document.getElementById('global-loading').style.display = 'none';
        updateDashboardUI();
        updateSearchUI();
    } catch (error) {
        document.getElementById('global-loading').style.display = 'none';
        alert('เกิดข้อผิดพลาด: ' + error.message);
    }
};

// --- 5. BUDGETS CRUD ---
window.saveBudgetSettings = async function(e) {
    e.preventDefault();
    const y = document.getElementById('filter-year').value;
    const m = document.getElementById('filter-month').value;
    if(m === 'all') { alert('กรุณาเลือกเดือนก่อนบันทึกงบประมาณครับ'); return; }

    // ช่วงรอบงบ (ตัดรอบตามวันเงินเดือนเข้า) — เว้นว่างทั้งคู่ = นับตามเดือนปฏิทินเหมือนเดิม
    const startDate = document.getElementById('b-start').value;
    const endDate = document.getElementById('b-end').value;
    if ((startDate && !endDate) || (!startDate && endDate)) { alert('กรุณาระบุวันเริ่มและวันสิ้นสุดของรอบให้ครบ (หรือเว้นว่างทั้งคู่)'); return; }
    if (startDate && endDate && startDate > endDate) { alert('วันเริ่มรอบต้องไม่มากกว่าวันสิ้นสุดรอบครับ'); return; }
    // กันพิมพ์ปีผิด (เช่น 2027 แทน 2026) ซึ่งทำให้ "เหลืออีก N วัน" เพี้ยน
    if (startDate && endDate && (Date.parse(endDate) - Date.parse(startDate)) / 86400000 > 62) { alert('รอบงบยาวเกิน 2 เดือน ลองเช็กปีของวันสิ้นสุดอีกครั้งครับ'); return; }

    const btn = document.getElementById('budget-save-btn');
    btn.textContent = '...'; btn.disabled = true;

    const key = 'B-' + y + '-' + m;
    const formData = {
        needs: { type: document.getElementById('b-needs-type').value, value: parseFloat(document.getElementById('b-needs-val').value) || 0 },
        wants: { type: document.getElementById('b-wants-type').value, value: parseFloat(document.getElementById('b-wants-val').value) || 0 },
        savings: { type: document.getElementById('b-sav-type').value, value: parseFloat(document.getElementById('b-sav-val').value) || 0 }
    };
    if (startDate && endDate) { formData.startDate = startDate; formData.endDate = endDate; }
    if (allBudgets[key]?.closed) formData.closed = allBudgets[key].closed; // แก้งบหลังปิดรอบ ไม่ให้ยอดยกไปหาย

    try {
        await commit(setDoc(doc(db, "budgets", key), stamp(formData)));
        allBudgets[key] = formData;
        btn.textContent = 'บันทึกงบของเดือนนี้'; 
        btn.disabled = false;
        window.toggleBudgetForm();
        updateDashboardUI();
    } catch (error) {
        btn.textContent = 'บันทึกงบของเดือนนี้'; 
        btn.disabled = false;
        alert('เกิดข้อผิดพลาด: ' + error.message);
    }
};

// ปิดรอบงบ: แบ่งงบที่เหลือเป็นเงินออม (สร้างรายการออม ลงวันจบรอบ) กับยกไปเพิ่มงบรอบหน้า (เก็บใน closed.carry)
window.closeBudgetCycle = async function(key, left, endDate) {
    const save = Math.round((parseFloat(document.getElementById('close-save').value) || 0) * 100) / 100;
    if (save < 0 || save > left) { alert(`ยอดออมต้องอยู่ระหว่าง ฿0 ถึง ฿${formatMoney(left)}`); return; }
    const carry = Math.round((left - save) * 100) / 100;
    const category = document.getElementById('close-cat').value;
    const wallet = document.getElementById('close-wallet').value;
    if (!confirm(`ปิดรอบงบ\nออม ฿${formatMoney(save)} (${category}, ${walletLabel(wallet)})\nยกไปเพิ่มงบรอบหน้า ฿${formatMoney(carry)}\n\nยืนยัน?`)) return;
    document.getElementById('global-loading').style.display = 'flex';
    try {
        const closed = { saved: save, carry };
        if (save > 0) {
            const data = { type: 'savings', category, amount: save, date: endDate, description: 'ปิดรอบงบ', wallet, toWallet: '' };
            const ref = await addDocLocal('transactions', data);
            allTransactions.push({ id: ref.id, ...data });
            closed.txId = ref.id; // ไว้ให้ยกเลิกปิดรอบลบรายการที่ถูกตัว
        }
        await commit(updateDoc(doc(db, 'budgets', key), stamp({ closed })));
        allBudgets[key].closed = closed;
        document.getElementById('global-loading').style.display = 'none';
        updateDashboardUI();
        updateSearchUI();
    } catch (error) {
        document.getElementById('global-loading').style.display = 'none';
        alert('ปิดรอบไม่สำเร็จ: ' + error.message);
    }
};

// ยกเลิกปิดรอบ: ลบรายการออมของการปิดรอบ (แบบติดธง) และลบยอดยกไป แล้วกล่องปิดรอบจะกลับมา
// รอบที่ปิดก่อนมี txId จับรายการจากคำอธิบาย "ปิดรอบงบ" + วันจบรอบแทน
window.undoCloseBudgetCycle = async function(key, endDate) {
    const b = allBudgets[key];
    if (!b?.closed) return;
    const tx = allTransactions.find(t => t.id === b.closed.txId)
        || allTransactions.find(t => t.type === 'savings' && t.description === 'ปิดรอบงบ' && txDay(t) === endDate);
    if (!confirm(`ยกเลิกปิดรอบนี้?
${tx ? `จะลบรายการออม ฿${formatMoney(tx.amount)} (${tx.category})` : 'ไม่พบรายการออมของการปิดรอบ (อาจลบหรือแก้คำอธิบายไปแล้ว)'}
และเอายอดยกไปรอบหน้า ฿${formatMoney(b.closed.carry)} ออก`)) return;
    document.getElementById('global-loading').style.display = 'flex';
    try {
        if (tx) {
            await commit(updateDoc(doc(db, 'transactions', tx.id), stamp({ deleted: true })));
            allTransactions = allTransactions.filter(t => t.id !== tx.id);
        }
        const { closed, ...rest } = b;
        await commit(setDoc(doc(db, 'budgets', key), stamp(rest)));
        allBudgets[key] = rest;
        document.getElementById('global-loading').style.display = 'none';
        updateDashboardUI();
        updateSearchUI();
    } catch (error) {
        document.getElementById('global-loading').style.display = 'none';
        alert('ยกเลิกปิดรอบไม่สำเร็จ: ' + error.message);
    }
};

window.toggleBudgetForm = function() {
    const form = document.getElementById('budget-form');
    if (form.classList.contains('hidden')) {
        form.classList.remove('hidden');
        
        const y = document.getElementById('filter-year').value;
        const m = document.getElementById('filter-month').value;
        
        const key = 'B-' + y + '-' + m;

        // เดือนที่ยังไม่ตั้งงบ: ดึงค่าจากงบเดือนล่าสุดก่อนหน้า (ย้อนไม่เกิน 24 เดือน)
        let prev = null, prevGap = 0;
        for (let i = 1; !allBudgets[key] && i <= 24 && !prev; i++) {
            const d = new Date(parseInt(y), parseInt(m) - i, 1);
            prev = allBudgets['B-' + d.getFullYear() + '-' + d.getMonth()] || null;
            prevGap = i;
        }

        let b = allBudgets[key] || prev || {
            needs: {type: 'fixed', value: ''}, wants: {type: 'fixed', value: ''}, savings: {type: 'fixed', value: ''}
        };
        
        document.getElementById('b-needs-type').value = b.needs.type;
        document.getElementById('b-needs-val').value = b.needs.value;
        document.getElementById('b-wants-type').value = b.wants.type;
        document.getElementById('b-wants-val').value = b.wants.value;
        document.getElementById('b-sav-type').value = b.savings.type;
        document.getElementById('b-sav-val').value = b.savings.value;

        // รอบงบ: งบเก่าที่ไม่มีช่วงวันที่ปล่อยว่าง (นับตามเดือนปฏิทินเหมือนเดิม) / เดือนที่ยังไม่เคยตั้ง แนะนำ 27 -> 26 เดือนถัดไป
        const fmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        // เลื่อนวันที่ไป n เดือน โดยวันที่ไม่ล้นเดือน (เช่น 31 -> 30)
        const shift = (ds, n) => { const p = ds.split('-').map(Number); const last = new Date(p[0], p[1] - 1 + n + 1, 0).getDate(); return fmt(new Date(p[0], p[1] - 1 + n, Math.min(p[2], last))); };
        if (allBudgets[key]) {
            document.getElementById('b-start').value = b.startDate || '';
            document.getElementById('b-end').value = b.endDate || '';
        } else if (prev && prev.startDate && prev.endDate) {
            document.getElementById('b-start').value = shift(prev.startDate, prevGap);
            document.getElementById('b-end').value = shift(prev.endDate, prevGap);
        } else {
            document.getElementById('b-start').value = fmt(new Date(parseInt(y), parseInt(m), 27));
            document.getElementById('b-end').value = fmt(new Date(parseInt(y), parseInt(m) + 1, 26));
        }
    } else {
        form.classList.add('hidden');
    }
}

// --- 6. SUBSCRIPTIONS CRUD ---
const MONTH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

// แสดง/ซ่อนช่องเดือน-วัน ตามความถี่ที่เลือก
function toggleSubFrequencyFields() {
    const f = document.getElementById('sub-frequency').value;
    document.getElementById('sub-month-group').classList.toggle('hidden', f !== 'yearly');
    document.getElementById('sub-day-group').classList.toggle('hidden', f === 'daily');
    document.getElementById('sub-day').required = (f !== 'daily');
    document.getElementById('sub-day-label').textContent = f === 'yearly' ? 'วันที่ (1-31)' : 'จ่ายทุกวันที่ (1-31)';
}
document.getElementById('sub-frequency').addEventListener('change', toggleSubFrequencyFields);

// ข้อความบอกรอบการจ่าย (รองรับบิลเก่าที่ไม่มี frequency)
function getSubScheduleText(sub) {
    const f = sub.frequency || 'monthly';
    if (f === 'daily') return 'จ่ายทุกวัน';
    if (f === 'yearly') return `จ่ายทุกปี วันที่ ${sub.day} ${MONTH_SHORT[parseInt(sub.month)] || ''}`;
    return `จ่ายทุกวันที่ ${sub.day} ของเดือน`;
}
document.getElementById('sub-form').addEventListener('submit', async function(e) {
    e.preventDefault();
    const btn = document.getElementById('sub-submit-btn');
    const originalText = btn.textContent;
    btn.textContent = 'กำลังบันทึก...';
    btn.disabled = true;

    const form = document.getElementById('sub-form');
    const editId = form.dataset.editId;

    const frequency = document.getElementById('sub-frequency').value;
const formData = {
    title: document.getElementById('sub-title').value,
    type: document.getElementById('sub-type').value,
    category: document.getElementById('sub-category').value,
    amount: document.getElementById('sub-amount').value,
    wallet: document.getElementById('sub-wallet').value,
    frequency: frequency,
    month: frequency === 'yearly' ? document.getElementById('sub-month').value : '',
    day: frequency === 'daily' ? '' : document.getElementById('sub-day').value,
    note: document.getElementById('sub-note').value.trim()
};

    try {
        if(editId) {
            const old = allSubscriptions.find(s => s.id === editId);
            if (old && old.title !== formData.title) await backfillSubId(old);
            await commit(updateDoc(doc(db, "subscriptions", editId), stamp(formData)));
            const index = allSubscriptions.findIndex(s => s.id === editId);
            if(index > -1) allSubscriptions[index] = { id: editId, ...formData };
        } else {
            const docRef = await addDocLocal("subscriptions", formData);
            allSubscriptions.push({ id: docRef.id, ...formData });
        }
        btn.textContent = originalText; 
        btn.disabled = false;
        resetSubForm();
        renderSubscriptions();
    } catch (error) {
        btn.textContent = originalText; 
        btn.disabled = false;
        alert('เกิดข้อผิดพลาด: ' + error.message);
    }
});

// ก่อนเปลี่ยนชื่อบิล: รายการจ่ายเก่าที่จับคู่ด้วยหมายเหตุ "บิลประจำ: <ชื่อเดิม>" ได้ subId ไป จะได้ยังนับว่าจ่ายแล้ว
// ถ้ามีบิลอื่นชื่อเดิมซ้ำ ไม่เติม เพราะไม่รู้ว่ารายการเป็นของบิลไหน
async function backfillSubId(sub) {
    if (allSubscriptions.some(s => s.id !== sub.id && s.title === sub.title)) return;
    const txs = allTransactions.filter(t => !t.subId && t.description === `บิลประจำ: ${sub.title}`);
    for (let i = 0; i < txs.length; i += 400) {
        const batch = writeBatch(db);
        txs.slice(i, i + 400).forEach(t => batch.update(doc(db, 'transactions', t.id), stamp({ subId: sub.id })));
        await commit(batch.commit());
    }
    txs.forEach(t => { t.subId = sub.id; });
}

window.deleteSubscription = async function(id) {
    if(confirm('ยืนยันการลบบิลประจำนี้? (ข้อมูลบัญชีที่เคยบันทึกไปแล้วจะไม่หาย)')) {
        document.getElementById('global-loading').style.display = 'flex';
        try {
            await commit(updateDoc(doc(db, "subscriptions", id), stamp({ deleted: true }))); // ลบแบบติดธง
            allSubscriptions = allSubscriptions.filter(s => s.id !== id);
            document.getElementById('global-loading').style.display = 'none';
            renderSubscriptions();
        } catch (error) {
            document.getElementById('global-loading').style.display = 'none';
            alert('ลบข้อมูลไม่สำเร็จ: ' + error.message);
        }
    }
};

// รายการที่จ่ายบิลนี้แล้วในรอบปัจจุบัน (รายวัน = วันนี้, รายเดือน = เดือนนี้, รายปี = ปีนี้)
// รายการเก่าที่ไม่มี subId จับคู่จากหมายเหตุ "บิลประจำ: <ชื่อ>" แทน
function subPaidInPeriod(sub) {
    const f = sub.frequency || 'monthly';
    const len = f === 'daily' ? 10 : (f === 'yearly' ? 4 : 7);
    const now = todayString().substring(0, len);
    return allTransactions.filter(t =>
        (t.subId ? t.subId === sub.id : t.description === `บิลประจำ: ${sub.title}`) && txDay(t).substring(0, len) === now);
}

// วันครบกำหนดของบิลรายเดือน/รายปีในรอบปัจจุบัน (เดือนนี้ / ปีนี้)
function subDueDate(sub) {
    const today = new Date();
    const targetMonth = sub.frequency === 'yearly' ? parseInt(sub.month) : today.getMonth();
    // กันกรณีวันที่ 31 แต่เดือนนั้นมีแค่ 30 วัน (ไม่ให้ข้ามไปเดือนถัดไป)
    const lastDay = new Date(today.getFullYear(), targetMonth + 1, 0).getDate();
    return new Date(today.getFullYear(), targetMonth, Math.min(parseInt(sub.day), lastDay));
}

// ติ๊กกัน/ไม่กันบิลออกจาก "ใช้ได้วันละ" แยกตามรอบงบ (เก็บในเครื่องนี้)
window.toggleBillReserve = function(budgetKey, subId, reserve) {
    const k = 'billSkip-' + budgetKey;
    const skip = JSON.parse(localStorage.getItem(k) || '[]').filter(id => id !== subId);
    if (!reserve) skip.push(subId);
    localStorage.setItem(k, JSON.stringify(skip));
    updateDashboardUI();
};

// กล่องบนหน้าภาพรวม: บิลที่ยังไม่จ่ายในรอบนี้ และครบกำหนดภายใน DUE_SOON_DAYS วัน (รวมที่เลยกำหนดแล้ว)
const DUE_SOON_DAYS = 3;
function renderDueBills() {
    const box = document.getElementById('due-bills');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = allSubscriptions
        .filter(sub => (sub.frequency || 'monthly') !== 'daily')
        .map(sub => ({ sub, days: Math.round((subDueDate(sub) - today) / 86400000) }))
        .filter(x => !isNaN(x.days) && x.days <= DUE_SOON_DAYS && !subPaidInPeriod(x.sub).length)
        .sort((a, b) => a.days - b.days);
    box.classList.toggle('hidden', !due.length);
    box.innerHTML = !due.length ? '' : `
        <h3 class="flex items-center gap-2 text-sm font-semibold text-sand mb-2 px-1"><svg class="ic ic-sm"><use href="#i-clock"/></svg>บิลใกล้ครบกำหนด</h3>
        <div class="space-y-1.5">${due.map(({ sub, days }) => {
            const when = days < 0 ? `<span class="text-rose">เลยกำหนด ${-days} วัน</span>`
                : days === 0 ? '<span class="text-rose">ครบกำหนดวันนี้</span>'
                : days === 1 ? 'ครบกำหนดพรุ่งนี้' : `อีก ${days} วัน`;
            return `
            <div class="bg-surface px-3 py-2 rounded-xl flex items-center justify-between gap-2" data-due-sub="${escHtml(sub.id)}">
                <div class="min-w-0">
                    <div class="font-medium text-ink truncate">${escHtml(sub.title)} <span class="text-muted font-normal num">฿${formatMoney(sub.amount)}</span></div>
                    <div class="text-xs text-muted">${when} (${subDueDate(sub).getDate()} ${MONTH_SHORT[subDueDate(sub).getMonth()]})</div>
                </div>
                <button type="button" onclick="window.paySubscription('${sub.id}')" class="shrink-0 bg-raise hover:bg-line text-ink font-medium px-3.5 min-h-[36px] rounded-lg text-sm">จ่ายบิล</button>
            </div>`;
        }).join('')}</div>`;
}

window.paySubscription = async function(id) {
    const sub = allSubscriptions.find(s => s.id === id);
    if(!sub) return;

    const paid = subPaidInPeriod(sub);
    const isDaily = (sub.frequency || 'monthly') === 'daily';
    let msg = `ยืนยันการเพิ่มรายการ: ${sub.title} (฿${formatMoney(sub.amount)})?`;
    if (paid.length && isDaily) msg += `\n(วันนี้บันทึกไปแล้ว ${paid.length} ครั้ง)`;
    else if (paid.length) msg = `⚠️ บิล "${sub.title}" จ่ายแล้ว${sub.frequency === 'yearly' ? 'ปีนี้' : 'เดือนนี้'} (วันที่ ${txDay(paid[0])})\n\nต้องการบันทึกซ้ำอีกครั้ง?`;

    if(confirm(msg)) {
        document.getElementById('global-loading').style.display = 'flex';
        
        const today = new Date();
const payDate = (sub.frequency || 'monthly') === 'daily' ? today : subDueDate(sub);
const formattedDate = payDate.getFullYear() + "-" + 
                      String(payDate.getMonth() + 1).padStart(2, '0') + "-" + 
                      String(payDate.getDate()).padStart(2, '0');

const formData = {
    type: sub.type,
    category: sub.category,
    amount: parseFloat(sub.amount),
    date: formattedDate,
    description: `บิลประจำ: ${sub.title}`,
    wallet: sub.wallet || 'Kplus',
    toWallet: '',
    subId: sub.id
};

        try {
            const docRef = await addDocLocal("transactions", formData);
            allTransactions.push({ id: docRef.id, ...formData });
            document.getElementById('global-loading').style.display = 'none';
            updateDashboardUI();
            updateSearchUI();
            renderSubscriptions(); // สถานะบนการ์ดแทน alert แจ้งสำเร็จ (บิลรายวันกดหลายรอบจะได้ไม่ต้องปิด popup ทุกครั้ง)
        } catch (error) {
            document.getElementById('global-loading').style.display = 'none';
            alert('เกิดข้อผิดพลาด: ' + error.message);
        }
    }
};

window.editSubscription = function(id) {
    const sub = allSubscriptions.find(s => String(s.id) === String(id));
    if(!sub) return;

    document.getElementById('sub-title').value = sub.title;
    document.getElementById('sub-type').value = sub.type;
    populateSubCategoryDropdown(sub.category);
    document.getElementById('sub-amount').value = sub.amount;
    selectWallet('sub-wallet', sub.wallet || 'Kplus');
document.getElementById('sub-frequency').value = sub.frequency || 'monthly';
document.getElementById('sub-month').value = sub.month !== undefined && sub.month !== '' ? sub.month : '0';
toggleSubFrequencyFields();
document.getElementById('sub-day').value = sub.day || '';
document.getElementById('sub-note').value = sub.note || '';

    document.getElementById('sub-form-title').textContent = 'แก้ไขบิลประจำ';
    const form = document.getElementById('sub-form');
    form.dataset.editId = id;

    const btn = document.getElementById('sub-submit-btn');
    btn.textContent = 'อัปเดตบิลประจำ';
    btn.classList.remove('bg-mint', 'hover:bg-mint');
    btn.classList.add('bg-sand', 'hover:bg-sand/90');

    document.getElementById('sub-cancel-btn').classList.remove('hidden');
    document.getElementById('sub-form-title').scrollIntoView({ behavior: 'smooth' });
}

window.resetSubForm = function() { 
    document.getElementById('sub-form').reset();
    delete document.getElementById('sub-form').dataset.editId;
    
    document.getElementById('sub-form-title').textContent = 'เพิ่มบิลประจำใหม่';
    const btn = document.getElementById('sub-submit-btn');
    btn.textContent = 'บันทึกรายการประจำ';
    btn.classList.add('bg-mint', 'hover:bg-mint');
    btn.classList.remove('bg-sand', 'hover:bg-sand/90');
    
    document.getElementById('sub-cancel-btn').classList.add('hidden');
    refreshWalletSelects();
    populateSubCategoryDropdown();
    toggleSubFrequencyFields();
}

// --- DASHBOARD & UI FUNCTIONS ---
let dashMode = 'month';
try { dashMode = localStorage.getItem('dashMode') === 'cycle' ? 'cycle' : 'month'; } catch (e) {}
// ===== โทนสี (ตามเครื่อง / สว่าง / มืด) — applyTheme อยู่ใน <head> ของ index.html =====
function css(name) {
    return `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--' + name + '-rgb').trim()})`;
}
function cssA(name, a) {
    return `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--' + name + '-rgb').trim()} / ${a})`;
}
function applyChartTheme() {
    if (!window.Chart) return;
    Chart.defaults.color = css('muted');
    Chart.defaults.borderColor = css('line');
    Chart.defaults.font.family = "'Anuphan', 'Noto Sans Thai', system-ui, sans-serif";
}
function themePref() {
    try { return localStorage.getItem('theme') || 'system'; } catch (e) { return 'system'; }
}
function syncThemeSwitch() {
    const pref = themePref();
    document.querySelectorAll('[data-theme-pref]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themePref === pref)));
}
window.setTheme = function(pref) {
    if (!['system', 'light', 'dark'].includes(pref)) pref = 'system';
    try { localStorage.setItem('theme', pref); } catch (e) {}
    applyTheme(pref);
    applyChartTheme();
    syncThemeSwitch();
    if (allTransactions.length > 0) updateDashboardUI();
};
applyChartTheme();
if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (themePref() !== 'system') return;
    applyTheme('system'); applyChartTheme();
    if (allTransactions.length > 0) updateDashboardUI();
});

// ===== แถบบนหน้าภาพรวม =====
// ลูกศรเลื่อนเดือน (ข้ามปีได้) / ถ้าเลือก "ทุกเดือน" จะเลื่อนทีละปี — เขียนค่ากลับเข้า select เดิมแล้วสั่ง change
window.stepMonth = function(delta) {
    const mSel = document.getElementById('filter-month'), ySel = document.getElementById('filter-year');
    const years = [...ySel.options].map(o => o.value);
    let y = parseInt(ySel.value), m = mSel.value;
    if (m === 'all') y += delta;
    else {
        let mi = parseInt(m) + delta;
        if (mi < 0) { mi = 11; y--; } else if (mi > 11) { mi = 0; y++; }
        m = String(mi);
    }
    if (!years.includes(String(y))) return;
    const yChanged = String(y) !== ySel.value;
    ySel.value = String(y); mSel.value = m;
    (yChanged ? ySel : mSel).dispatchEvent(new Event('change'));
    if (yChanged && m !== 'all') mSel.dispatchEvent(new Event('change'));
};
window.toggleDashMenu = function() {
    const menu = document.getElementById('dash-menu');
    const open = !menu.classList.contains('open');
    menu.classList.toggle('open', open);
    document.getElementById('btn-dash-menu').setAttribute('aria-expanded', String(open));
};
window.closeDashMenu = function() {
    document.getElementById('dash-menu').classList.remove('open');
    document.getElementById('btn-dash-menu').setAttribute('aria-expanded', 'false');
};
document.addEventListener('click', e => {
    const menu = document.getElementById('dash-menu');
    if (menu && menu.classList.contains('open') && !menu.contains(e.target) && !e.target.closest('#btn-dash-menu')) closeDashMenu();
});
// ส่วนรองของหน้าภาพรวม: มือถือพับไว้ คอมกางไว้
window.syncFolds = function(wide) {
    document.querySelectorAll('details[data-fold]').forEach(d => { d.open = !!wide; });
};
if (window.matchMedia) matchMedia('(min-width: 768px)').addEventListener('change', e => {
    syncFolds(e.matches);
    if (allTransactions.length > 0) updateDashboardUI();
});

window.setDashMode = function(mode) {
    dashMode = mode === 'cycle' ? 'cycle' : 'month';
    try { localStorage.setItem('dashMode', dashMode); } catch (e) {}
    updateDashboardUI();
};

function updateDashboardUI() {
    renderDueBills();
    const selectedYear = parseInt(document.getElementById('filter-year').value);
    const selectedMonth = document.getElementById('filter-month').value; 

    // โหมดมุมมอง: เดือนปฏิทิน หรือ รอบงบ (ตัดรอบตามวันเงินเดือน) — ใช้กับช่องสรุป กราฟ และรายการ
    const cycleBudget = selectedMonth === 'all' ? null : allBudgets['B-' + selectedYear + '-' + selectedMonth];
    const cycleAvailable = !!(cycleBudget && cycleBudget.startDate && cycleBudget.endDate);
    const useCycle = dashMode === 'cycle' && cycleAvailable;

    const modeWrap = document.getElementById('dash-mode-wrap');
    if (modeWrap) {
        modeWrap.classList.toggle('hidden', selectedMonth === 'all');
        const activeCls = ['bg-raise', 'text-ink', 'font-semibold'];
        const idleCls = ['text-muted'];
        const bm = document.getElementById('dash-mode-month'), bc = document.getElementById('dash-mode-cycle');
        [[bm, !useCycle], [bc, useCycle]].forEach(([el, on]) => {
            activeCls.forEach(c => el.classList.toggle(c, on));
            idleCls.forEach(c => el.classList.toggle(c, !on));
        });
        const lbl = document.getElementById('dash-mode-label');
        const shortNames = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
        const fs = ds => { const p = ds.split('-'); return parseInt(p[2]) + ' ' + shortNames[parseInt(p[1]) - 1]; };
        if (useCycle) lbl.textContent = `${fs(cycleBudget.startDate)} - ${fs(cycleBudget.endDate)}`;
        else if (dashMode === 'cycle' && !cycleAvailable) lbl.textContent = 'ยังไม่ได้ตั้งรอบงบของเดือนนี้ (แสดงตามเดือนปฏิทิน)';
        else lbl.textContent = '1 - สิ้นเดือน';
    }

    const dashData = allTransactions.filter(t => {
        if (useCycle) {
            const ds = txDay(t);
            return ds >= cycleBudget.startDate && ds <= cycleBudget.endDate;
        }
        const d = txDate(t);
        const matchesYear = d.getFullYear() === selectedYear;
        const matchesMonth = selectedMonth === 'all' || d.getMonth().toString() === selectedMonth;
        return matchesYear && matchesMonth;
    });

    const { inc, exp, sav } = sumTotals(dashData);

    document.getElementById('dash-income').innerText = formatNumberShort(inc);
    document.getElementById('dash-expense').innerText = formatNumberShort(exp);
    document.getElementById('dash-savings').innerText = formatNumberShort(sav);
    const left = document.getElementById('dash-leftover');
    left.innerText = formatNumberShort(inc - exp - sav);
    left.className = 'font-semibold truncate ' + (inc - exp - sav < 0 ? 'text-rose' : 'text-ink');

    const walletBalances = {};
    Object.keys(WALLET_LABELS).forEach(w => { walletBalances[w] = 0; });

    allTransactions.forEach(t => {
        const v = parseFloat(t.amount);
        const w = t.wallet || 'Kplus';
        const toW = t.toWallet || '';
        // เงินออมหมวดเป้าหมาย (ของชิ้นใหญ่ ฯลฯ) = แค่ "กันเงินไว้" เงินยังอยู่ในกระเป๋าจริง จึงไม่หักยอดกระเป๋า
        // ไปหักตอนซื้อจริง (รายจ่าย) ครั้งเดียว -> ไม่หักซ้ำ และบันทึกย้อนหลังได้โดยยอดกระเป๋าไม่เพี้ยน
        if (t.type === 'savings' && isGoalSavingsCat(t.category)) return;
        
        if(walletBalances[w] === undefined) walletBalances[w] = 0;

        if(t.type === 'income' || t.type === 'refund' || t.type === 'adjust') {
            walletBalances[w] += v;
        } else if(t.type === 'expense' || t.type === 'savings') {
            walletBalances[w] -= v;
        } else if(t.type === 'transfer') {
            walletBalances[w] -= v; 
            if(toW) {
                if(walletBalances[toW] === undefined) walletBalances[toW] = 0;
                walletBalances[toW] += v;
            }
        }
    });

    currentWalletBalances = walletBalances;

    // กระเป๋าที่ลบไปแล้วแต่ยังมียอดค้าง: ยังแสดงไว้ เงินจะได้ไม่หายจากสายตา
    const shownWallets = Object.keys(walletBalances).filter(w => WALLET_LABELS[w] || Math.abs(walletBalances[w]) > 0.005);
    document.getElementById('wallet-balances').innerHTML = shownWallets.map(walletName => {
        const isCredit = walletName === 'CreditCard';
        const balance = walletBalances[walletName];
        const displayColor = balance < 0 ? (isCredit ? 'text-sand' : 'text-rose') : 'text-ink';
        const label = walletLabel(walletName);
        
        return `
        <div class="shrink-0 min-w-[136px] md:min-w-0 bg-surface rounded-xl pl-3.5 pr-1.5 py-2">
            <span class="block text-xs text-muted truncate">${label}</span>
            <div class="flex items-center justify-between gap-1">
                <b class="num font-semibold ${displayColor}">฿${formatMoney(balance)}</b>
                <button type="button" onclick="window.editWalletBalance('${walletName}')" class="w-8 h-8 grid place-items-center rounded-lg text-muted hover:bg-raise" title="ปรับยอด" aria-label="ปรับยอด ${label}"><svg class="ic ic-sm"><use href="#i-edit"/></svg></button>
            </div>
        </div>
        `;
    }).join('');

    const y = document.getElementById('filter-year').value;
    const m = document.getElementById('filter-month').value;
    
    if (m === 'all') {
         document.getElementById('budget-display-container').classList.add('hidden');
         document.getElementById('budget-alert').classList.remove('hidden');
         document.getElementById('budget-toggle-btn').classList.add('hidden');
         document.getElementById('budget-month-label').textContent = '';
    } else {
         document.getElementById('budget-display-container').classList.remove('hidden');
         document.getElementById('budget-alert').classList.add('hidden');
         document.getElementById('budget-toggle-btn').classList.remove('hidden');
         
         const monthNames = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
         const key = 'B-' + y + '-' + m;
         let b = allBudgets[key] || {
             needs: {type: 'fixed', value: 0}, wants: {type: 'fixed', value: 0}, savings: {type: 'fixed', value: 0}
         };

         // ถ้าตั้งช่วงรอบไว้ ใช้ช่วงนั้น (ตัดรอบวันเงินเดือน) / ถ้าไม่ตั้ง ใช้เดือนปฏิทินเหมือนเดิม
         const hasCycle = !!(b.startDate && b.endDate);
         const fmtShort = ds => { const p = ds.split('-'); return parseInt(p[2]) + ' ' + monthNames[parseInt(p[1]) - 1]; };
         document.getElementById('budget-month-label').textContent = hasCycle
             ? `(${fmtShort(b.startDate)} - ${fmtShort(b.endDate)})`
             : `(รอบ ${monthNames[parseInt(m)]} ${y})`;
         const budgetData = hasCycle
             ? allTransactions.filter(t => { const ds = txDay(t); return ds >= b.startDate && ds <= b.endDate; })
             : dashData;
         let budInc = 0;
         budgetData.forEach(t => { if (t.type === 'income') budInc += parseFloat(t.amount); });

         let actualNeeds = 0, actualWants = 0, actualSav = 0;
         budgetData.forEach(t => {
             let val = parseFloat(t.amount);
             // หมวด "ใช้เงินออม": ไม่นับเข้างบ (เงินถูกนับเป็นเงินออมไปแล้ว)
             if ((t.type === 'expense' || t.type === 'refund') && bucketMap.saved.includes(t.category)) return;
             if (t.type === 'expense') {
                 if (bucketMap.needs.includes(t.category)) actualNeeds += val;
                 else if (bucketMap.wants.includes(t.category)) actualWants += val;
                 else actualNeeds += val;
             } else if (t.type === 'refund') { 
                 if (bucketMap.needs.includes(t.category)) actualNeeds -= val;
                 else if (bucketMap.wants.includes(t.category)) actualWants -= val;
                 else actualNeeds -= val;
             } else if (t.type === 'savings') {
                 if (!isGoalSavingsCat(t.category)) actualSav += val;
             }
         });

         const updateBar = (idPrefix, actual, type, val, incTotal, isSavings) => {
             let target = type === 'percent' ? incTotal * (val / 100) : val;
             let textEl = document.getElementById(`budget-${idPrefix}-text`);
             let barEl = document.getElementById(`budget-${idPrefix}-bar`);
             
             let displayActual = Math.max(0, actual);
             let leftEl = document.getElementById(`budget-${idPrefix}-left`);
             const envColor = { needs: 'bg-sky', wants: 'bg-sand', sav: 'bg-mint' }[idPrefix];
             if (leftEl) {
                 const remain = target - displayActual;
                 if (target <= 0) {
                     leftEl.innerHTML = '<button type="button" onclick="toggleBudgetForm()" class="text-sm font-medium text-mint">ตั้งงบ</button>';
                     leftEl.className = '';
                 } else if (isSavings) {
                     leftEl.textContent = remain > 0 ? `ขาดอีก ฿${remain.toLocaleString()}` : `ครบเป้า ฿${target.toLocaleString()}`;
                     leftEl.className = 'text-base font-semibold num ' + (remain > 0 ? 'text-muted' : 'text-mint');
                 } else {
                     leftEl.textContent = remain >= 0 ? `฿${remain.toLocaleString()}` : `เกิน ฿${Math.abs(remain).toLocaleString()}`;
                     leftEl.className = 'text-2xl font-semibold num ' + (remain >= 0 ? 'text-ink' : 'text-rose');
                 }
             }

             if (target > 0) {
                 textEl.innerText = `${isSavings ? 'ออมแล้ว' : 'ใช้'} ฿${displayActual.toLocaleString()} / ${isSavings ? 'เป้า' : 'งบ'} ฿${target.toLocaleString()}`;
                 let p = (displayActual / target) * 100;
                 const over = !isSavings && p > 100;
                 if(p > 100) p = 100;
                 barEl.style.width = `${p}%`;
                 barEl.className = 'h-2 rounded-full transition-all duration-500 ' + (over ? 'bg-rose' : envColor);
             } else {
                 textEl.innerText = `${isSavings ? 'ออมแล้ว' : 'ใช้'} ฿${displayActual.toLocaleString()} / ยังไม่ตั้งเป้า`;
                 barEl.style.width = '0%';
                 barEl.className = 'h-2 rounded-full transition-all';
             }
             return target;
         };

         const needsTarget = updateBar('needs', actualNeeds, b.needs.type, b.needs.value, budInc, false);
         const wantsTarget = updateBar('wants', actualWants, b.wants.type, b.wants.value, budInc, false);
         updateBar('sav', actualSav, b.savings.type, b.savings.value, budInc, true);

         // สรุปคงเหลือรวม (จำเป็น + ความสุข + ยกมาจากรอบก่อนที่ปิดแล้ว) และจำนวนวันที่เหลือในรอบ
         const prevKey = m === '0' ? `B-${parseInt(y) - 1}-11` : `B-${y}-${parseInt(m) - 1}`;
         const prevB = allBudgets[prevKey];
         const carry = prevB?.closed?.carry || 0;
         const totalTarget = needsTarget + wantsTarget + carry;
         const totalRemain = totalTarget - (Math.max(0, actualNeeds) + Math.max(0, actualWants));
         const remainEl = document.getElementById('budget-remain-total');
         const daysEl = document.getElementById('budget-remain-days');
         if (remainEl.nextElementSibling) remainEl.nextElementSibling.classList.toggle('hidden', !(totalTarget > 0));
         if (totalTarget > 0) {
             remainEl.textContent = (totalRemain < 0 ? '-' : '') + '฿' + Math.abs(totalRemain).toLocaleString(undefined, {maximumFractionDigits: 2});
             remainEl.className = 'text-3xl font-semibold num ' + (totalRemain >= 0 ? 'text-ink' : 'text-rose');
         } else {
             remainEl.textContent = 'ยังไม่ได้ตั้งงบเดือนนี้';
             remainEl.className = 'text-xl font-semibold text-muted';
         }
         let daysText = '';
         let billsHtml = '';
         let rEnd = null;
         if (hasCycle) rEnd = b.endDate;
         else rEnd = y + '-' + String(parseInt(m) + 1).padStart(2, '0') + '-' + String(new Date(parseInt(y), parseInt(m) + 1, 0).getDate()).padStart(2, '0');
         const rStart = hasCycle ? b.startDate : y + '-' + String(parseInt(m) + 1).padStart(2, '0') + '-01';
         const todayStr = todayString();
         let closeHtml = '';
         if (todayStr > rEnd) {
             daysText = 'จบรอบแล้ว';
             const left = Math.max(0, Math.round(totalRemain * 100) / 100);
             if (b.closed) {
                 daysText += ` · ปิดรอบแล้ว: ออม ฿${formatMoney(b.closed.saved)}, ยกไปรอบหน้า ฿${formatMoney(b.closed.carry)}`;
                 closeHtml = `<button type="button" data-undo-close onclick="undoCloseBudgetCycle('${key}', '${rEnd}')" class="mt-1 text-sm text-muted underline min-h-[32px]">ยกเลิกปิดรอบ</button>`;
             }
             else if (totalTarget > 0) closeHtml = `
                 <details data-close-cycle class="mt-2 bg-surface rounded-xl px-3 py-2">
                     <summary class="text-sm font-medium text-mint cursor-pointer select-none">ปิดรอบงบ (เหลือ <span class="num">฿${formatMoney(left)}</span>)</summary>
                     <div class="mt-2 space-y-2 text-sm">
                         <label class="flex items-center gap-2">ออม ฿<input id="close-save" type="number" inputmode="decimal" min="0" max="${left}" step="0.01" value="${left}" class="w-32 px-3 py-2 bg-bg border border-line rounded-lg outline-none num"
                             oninput="document.getElementById('close-carry').textContent = formatMoney(Math.max(0, ${left} - (parseFloat(this.value) || 0)))"></label>
                         <div class="flex gap-2">
                             <select id="close-cat" aria-label="หมวดเงินออม" class="flex-1 min-w-0 px-3 py-2 bg-bg border border-line rounded-lg">${categories.savings.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('')}</select>
                             <select id="close-wallet" aria-label="กระเป๋าเงิน" class="flex-1 min-w-0 px-3 py-2 bg-bg border border-line rounded-lg">${Object.entries(WALLET_LABELS).map(([k, l]) => `<option value="${escHtml(k)}">${escHtml(l)}</option>`).join('')}</select>
                         </div>
                         <p class="text-muted">ยกไปเพิ่มงบรอบหน้า <span class="num">฿<span id="close-carry">0</span></span></p>
                         <button type="button" onclick="closeBudgetCycle('${key}', ${left}, '${rEnd}')" class="bg-mint text-on-mint font-semibold px-4 min-h-[40px] rounded-lg hover:bg-mint/90">ยืนยันปิดรอบ</button>
                     </div>
                 </details>`;
         }
         else if (todayStr >= rStart) {
             const toUTC = s => { const p = s.split('-'); return Date.UTC(parseInt(p[0]), parseInt(p[1]) - 1, parseInt(p[2])); };
             const daysLeft = Math.round((toUTC(rEnd) - toUTC(todayStr)) / 86400000) + 1;
             // บิลรายจ่ายที่ยังไม่จ่าย และครบกำหนดในรอบนี้ (รวมที่เลยกำหนด) กันออกจากเงินใช้ต่อวัน ผู้ใช้ติ๊กไม่กันได้รายรอบ
             // shortcut: subDueDate/subPaidInPeriod ดูแค่เดือนปฏิทินปัจจุบัน ถ้ารอบคร่อมเดือนและวันนี้ยังอยู่เดือนแรก บิลของเดือนถัดไปจะไม่ถูกกัน, แก้ถ้าต้องการความแม่นช่วงต้นรอบ
             const skip = JSON.parse(localStorage.getItem('billSkip-' + key) || '[]');
             const bills = allSubscriptions
                 .filter(s => (s.frequency || 'monthly') !== 'daily' && (s.type || 'expense') === 'expense' && !bucketMap.saved.includes(s.category) && !subPaidInPeriod(s).length)
                 .map(s => ({ s, due: subDueDate(s) }))
                 .filter(({ due }) => { const ds = todayString(due); return ds >= rStart && ds <= rEnd; })
                 .sort((a, b) => a.due - b.due);
             const reserved = bills.reduce((n, { s }) => n + (skip.includes(s.id) ? 0 : parseFloat(s.amount) || 0), 0);
             const avail = totalRemain - reserved;
             daysText = `เหลืออีก ${daysLeft} วัน`;
             if (carry) daysText += ` (รวมยกมา ฿${formatMoney(carry)})`;
             if (totalTarget > 0 && avail > 0) daysText += `, ใช้ได้วันละ ฿${Math.floor(avail / daysLeft).toLocaleString()}`;
             else if (totalTarget > 0 && totalRemain > 0) daysText += ', เงินที่เหลือไม่พอจ่ายบิล';
             const needsAvail = needsTarget - Math.max(0, actualNeeds) - bills.reduce((n, { s }) => n + (!skip.includes(s.id) && bucketMap.needs.includes(s.category) ? parseFloat(s.amount) || 0 : 0), 0);
             if (needsTarget > 0 && needsAvail > 0) document.getElementById('budget-needs-text').innerText += ` · วันละ ฿${Math.floor(needsAvail / daysLeft).toLocaleString()}`;
             if (totalTarget > 0 && bills.length) {
                 const wasOpen = document.querySelector('#budget-bills details[data-bills]')?.open ? ' open' : '';
                 billsHtml = `<details data-bills${wasOpen}><summary class="text-sm text-muted cursor-pointer select-none">กันไว้จ่ายบิล <span class="num">฿${formatMoney(reserved)}</span></summary>
                     <div class="mt-1.5 space-y-1">${bills.map(({ s, due }) => `
                     <label class="flex items-center gap-2 text-sm min-h-[32px] ${skip.includes(s.id) ? 'text-muted line-through' : 'text-ink'}" data-reserve-sub="${escHtml(s.id)}">
                         <input type="checkbox" ${skip.includes(s.id) ? '' : 'checked'} onchange="toggleBillReserve('${key}', '${escHtml(s.id)}', this.checked)">
                         <span class="flex-1 truncate">${escHtml(s.title)} <span class="text-muted">(${due.getDate()} ${MONTH_SHORT[due.getMonth()]})</span></span>
                         <span class="num">฿${formatMoney(s.amount)}</span>
                     </label>`).join('')}</div></details>`;
             }
         } else daysText = 'ยังไม่เริ่มรอบ';
         daysEl.textContent = daysText;
         // เตือนเฉพาะตอนดูรอบปัจจุบัน: รอบก่อนจบแล้วแต่ยังไม่ปิด
         const prevEnd = prevB?.endDate || todayString(new Date(parseInt(y), parseInt(m), 0));
         const remind = prevB && !prevB.closed && prevEnd < todayStr && todayStr >= rStart && todayStr <= rEnd && ((prevB.needs?.value || 0) + (prevB.wants?.value || 0) > 0)
             ? `<button type="button" data-close-remind onclick="stepMonth(-1)" class="mt-1 text-sm text-sand">รอบก่อนยังไม่ได้ปิด แตะเพื่อปิดรอบ ›</button>` : '';
         document.getElementById('budget-bills').innerHTML = billsHtml + closeHtml + remind;
    }

    const netExpenseMap = {};
    dashData.forEach(t => {
        if ((t.type === 'expense' || t.type === 'refund') && bucketMap.saved.includes(t.category)) return;
        if (t.type === 'expense') {
            netExpenseMap[t.category] = (netExpenseMap[t.category] || 0) + parseFloat(t.amount);
        } else if (t.type === 'refund') {
            netExpenseMap[t.category] = (netExpenseMap[t.category] || 0) - parseFloat(t.amount);
        }
    });
    
    const netExpenseData = Object.keys(netExpenseMap)
        .filter(cat => netExpenseMap[cat] > 0)
        .map(cat => ({ category: cat, amount: netExpenseMap[cat] }));

    renderTopExpenses(netExpenseData);
    renderRecentList(dashData);
    renderGoals();

    const yearlyData = allTransactions.filter(t => txDate(t).getFullYear() === selectedYear);
    document.getElementById('chart-year-label').textContent = `(${selectedYear})`;
    renderYearlyChart(yearlyData);
    renderLeftoverTable(yearlyData, selectedYear);
    renderMonthCompare(selectedYear, selectedMonth);
}

// ยอดรวม รายรับ/รายจ่าย/ออม ใช้กฎเดียวกันทุกหน้า: หมวด "ใช้เงินออม" ไม่นับเป็นรายจ่าย, เงินออมเป้าหมายไม่นับเป็นเงินออมรายเดือน
// raw = true: นับทุกรายการตามที่แสดง (ใช้ตอนผู้ใช้กรองหมวด/กลุ่มเอง)
function sumTotals(list, raw = false) {
    let inc = 0, exp = 0, sav = 0;
    list.forEach(t => {
        const v = parseFloat(t.amount);
        if (!raw && (t.type === 'expense' || t.type === 'refund') && bucketMap.saved.includes(t.category)) return;
        if (t.type === 'income') inc += v;
        else if (t.type === 'expense') exp += v;
        else if (t.type === 'refund') exp -= v;
        else if (t.type === 'savings' && (raw || !isGoalSavingsCat(t.category))) sav += v;
    });
    return { inc, exp, sav };
}

// การ์ดเป้าหมายเงินออม: จับคู่หมวด "เงินออม" กับหมวด "รายจ่าย" ที่ชื่อตรงกัน (นับรวมทุกช่วงเวลา)
// หมวดเงินออมที่เป็น "เป้าหมายซื้อของ" (ชื่อตรงกับหมวดรายจ่าย) แยกออกจากงบรายเดือน
function isGoalSavingsCat(c) {
    return categories.savings.includes(c) && categories.expense.includes(c);
}

// ตั้ง/ล้างยอดเป้าและวันที่ของเป้าหมาย (i = ลำดับใน renderGoals)
window.saveGoalTarget = async function(i, clear) {
    const name = categories.savings.filter(c => categories.expense.includes(c))[i];
    if (!name) return;
    const before = snapshotCategoryConfig();
    if (clear) delete goalTargets[name];
    else {
        const target = Math.round((parseFloat(document.getElementById('goal-target-' + i).value) || 0) * 100) / 100;
        const date = document.getElementById('goal-date-' + i).value;
        if (!(target > 0)) { alert('กรุณาใส่ยอดเป้ามากกว่า 0 ครับ'); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { alert('กรุณาเลือกวันที่อยากได้ครับ'); return; }
        goalTargets[name] = { target, date };
    }
    await commitCategoryChange(before);
};

function renderGoals() {
    const card = document.getElementById('goals-card');
    const list = document.getElementById('goals-list');
    if (!card || !list) return;
    const names = categories.savings.filter(c => categories.expense.includes(c));
    if (names.length === 0) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');

    let totalHeld = 0;
    list.innerHTML = names.map((name, i) => {
        let saved = 0, spent = 0;
        allTransactions.forEach(t => {
            if (t.category !== name) return;
            const v = parseFloat(t.amount);
            if (t.type === 'savings') saved += v;
            else if (t.type === 'expense') spent += v;
            else if (t.type === 'refund') spent -= v;
        });
        const remain = saved - spent;
        totalHeld += Math.max(0, remain);
        const over = remain < 0;
        const g = goalTargets[name];
        // มีเป้า: แถบ = ยอดที่มีอยู่ / เป้า / ไม่มีเป้า: แถบ = ใช้ไป / เก็บแล้ว เหมือนเดิม
        const pct = g ? Math.min(100, Math.max(0, remain / g.target * 100)) : saved > 0 ? Math.min(100, Math.max(0, spent / saved * 100)) : 0;
        let plan = '';
        if (g) {
            const need = Math.round((g.target - Math.max(0, remain)) * 100) / 100;
            const [ty, tm, td] = g.date.split('-').map(Number);
            const [ny, nm, nd] = todayString().split('-').map(Number);
            // นับเดือนที่ยังออมได้ รวมเดือนนี้ (ถึงวันครบกำหนดในเดือนสุดท้ายนับด้วย)
            const months = Math.max(1, (ty - ny) * 12 + (tm - nm) + (td >= nd ? 1 : 0));
            const when = `${td} ${MONTH_SHORT[tm - 1]} ${ty + 543}`;
            plan = need <= 0 ? `<span class="text-mint">ครบเป้า ฿${formatMoney(g.target)} แล้ว</span>`
                : g.date < todayString() ? `<span class="text-rose">เลยกำหนด ${when} ขาดอีก ฿${formatMoney(need)}</span>`
                : `ต้องออมเดือนละ <span class="num text-ink">฿${formatMoney(Math.ceil(need / months))}</span> อีก ${months} เดือน (ถึง ${when})`;
        }
        return `
        <div class="p-3 bg-bg rounded-xl border border-line">
            <div class="flex justify-between items-center mb-1">
                <span class="text-xs font-bold text-ink truncate pr-2">${escHtml(name)}</span>
                <span class="text-xs font-bold shrink-0 ${over ? 'text-rose' : 'text-mint'}">${over ? 'ใช้เกิน ฿' + formatMoney(Math.abs(remain)) : 'คงเหลือ ฿' + formatMoney(remain)}</span>
            </div>
            <div class="w-full bg-raise rounded-full h-2 overflow-hidden">
                <div class="h-2 rounded-full ${over ? 'bg-rose' : 'bg-mint'}" style="width: ${over ? 100 : pct}%"></div>
            </div>
            <div class="flex justify-between text-xs text-muted mt-1">
                <span>เก็บแล้ว ฿${formatMoney(saved)}</span>
                <span>${g ? `เป้า ฿${formatMoney(g.target)}` : `ใช้ไป ฿${formatMoney(spent)}`}</span>
            </div>
            ${plan ? `<p class="text-xs text-muted mt-1" data-goal-plan>${plan}</p>` : ''}
            <details class="mt-1" data-goal-form="${i}">
                <summary class="text-xs text-mint cursor-pointer select-none min-h-[28px] flex items-center">${g ? 'แก้เป้า' : 'ตั้งยอดเป้าและวันที่'}</summary>
                <div class="flex flex-wrap items-center gap-2 mt-1 text-sm">
                    <input id="goal-target-${i}" type="number" inputmode="decimal" min="0" step="0.01" value="${g ? g.target : ''}" placeholder="ยอดเป้า ฿" aria-label="ยอดเป้า" class="w-28 px-3 py-2 bg-surface border border-line rounded-lg outline-none num">
                    <input id="goal-date-${i}" type="date" value="${g ? g.date : ''}" aria-label="วันที่อยากได้" class="px-3 py-2 bg-surface border border-line rounded-lg outline-none">
                    <button type="button" onclick="saveGoalTarget(${i})" class="bg-mint text-on-mint font-semibold px-3 min-h-[36px] rounded-lg">บันทึก</button>
                    ${g ? `<button type="button" onclick="saveGoalTarget(${i}, true)" class="text-muted underline min-h-[36px]">ล้างเป้า</button>` : ''}
                </div>
            </details>
        </div>`;
    }).join('');
    const heldEl = document.getElementById('goals-held');
    if (heldEl) heldEl.textContent = '฿' + formatMoney(totalHeld);
}

// สีหมวด: โทนของซองที่หมวดนั้นอยู่ (ความสุข = ทราย, ใช้เงินออม = เทา, ที่เหลือ = จำเป็น ฟ้า) ไล่ความเข้มตามลำดับในซอง
function categoryShade(cat, rankInBucket) {
    const tone = (bucketMap.wants || []).includes(cat) ? 'sand' : (bucketMap.saved || []).includes(cat) ? 'muted' : 'sky';
    const alpha = Math.max(0.35, 1 - rankInBucket * 0.18);
    return `rgb(var(--${tone}-rgb) / ${alpha})`;
}
let topExpandAll = false;
window.toggleTopExpenses = function() { topExpandAll = !topExpandAll; updateDashboardUI(); };
const isWide = () => !!window.matchMedia && matchMedia('(min-width: 768px)').matches;

function renderTopExpenses(expenseData) {
    const container = document.getElementById('top-expenses');
    const stack = document.getElementById('spend-stack');
    if(expenseData.length === 0) {
        stack.innerHTML = '';
        container.innerHTML = '<p class="text-sm text-muted text-center py-4">ยังไม่มีรายจ่ายในช่วงนี้</p>';
        return;
    }

    const catMap = {};
    expenseData.forEach(t => {
        catMap[t.category] = (catMap[t.category] || 0) + parseFloat(t.amount);
    });
    const sortedCats = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
    const total = sortedCats.reduce((s, [, v]) => s + v, 0);
    const seen = {};
    const shaded = sortedCats.map(([cat, amt]) => {
        const tone = (bucketMap.wants || []).includes(cat) ? 'w' : (bucketMap.saved || []).includes(cat) ? 's' : 'n';
        seen[tone] = (seen[tone] || 0) + 1;
        return { cat, amt, color: categoryShade(cat, seen[tone] - 1) };
    });

    stack.innerHTML = shaded.map(x => `<i data-cat="${escHtml(x.cat)}" style="flex:${x.amt};background:${x.color}"></i>`).join('');

    const limit = isWide() || topExpandAll ? shaded.length : 5;
    const shown = shaded.slice(0, limit), rest = shaded.slice(limit);
    const pct = v => total > 0 ? Math.round(v / total * 100) : 0;
    container.innerHTML = shown.map((x, i) => `
        <div data-top-cat="${escHtml(x.cat)}" class="flex items-center gap-3 py-2.5">
            <span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${x.color}"></span>
            <span class="flex-1 min-w-0 truncate">${i + 1}. ${escHtml(x.cat)}</span>
            <span class="text-xs text-muted num">${pct(x.amt)}%</span>
            <span class="font-semibold num">฿${formatMoney(x.amt)}</span>
        </div>`).join('') + (rest.length ? `
        <button type="button" data-top-rest="${rest.length}" onclick="toggleTopExpenses()" class="w-full flex items-center gap-3 py-2.5 text-left">
            <span class="w-2.5 h-2.5 rounded-sm shrink-0 bg-raise"></span>
            <span class="flex-1 min-w-0 truncate text-muted">อื่น ๆ ${rest.length} หมวด</span>
            <span class="text-xs text-muted num">${pct(rest.reduce((s, x) => s + x.amt, 0))}%</span>
            <span class="font-semibold num">฿${formatMoney(rest.reduce((s, x) => s + x.amt, 0))}</span>
        </button>` : '') + (topExpandAll && !isWide() && shaded.length > 5 ? `
        <button type="button" onclick="toggleTopExpenses()" class="w-full py-2.5 text-sm text-mint font-medium">แสดงน้อยลง</button>` : '');
}

// หัวกลุ่มวันของรายการ: วันนี้ / เมื่อวาน / 5 ม.ค.
function dayHeading(ds) {
    const today = todayString();
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yest = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0');
    if (ds === today) return 'วันนี้';
    if (ds === yest) return 'เมื่อวาน';
    const p = ds.split('-');
    return `${parseInt(p[2])} ${MONTH_SHORT[parseInt(p[1]) - 1]}`;
}
// สีและเครื่องหมายของยอด ตามประเภทรายการ
function amountStyle(t) {
    const v = parseFloat(t.amount);
    if (t.type === 'income' || t.type === 'refund') return { cls: 'text-mint', sign: '+', val: v };
    if (t.type === 'savings') return { cls: 'text-sky', sign: '', val: v };
    if (t.type === 'transfer') return { cls: 'text-muted', sign: '', val: v };
    if (t.type === 'adjust') return { cls: v >= 0 ? 'text-mint' : 'text-rose', sign: v >= 0 ? '+' : '−', val: Math.abs(v) };
    return { cls: 'text-ink', sign: '−', val: v };
}

function renderRecentList(data) {
    const container = document.getElementById('recent-5-list');
    const sorted = [...data].sort((a, b) => txDay(b) < txDay(a) ? -1 : txDay(b) > txDay(a) ? 1 : 0).slice(0, 5);

    if (sorted.length === 0) {
        container.innerHTML = '<p class="text-sm text-muted text-center py-4">ยังไม่มีรายการในช่วงนี้</p>';
        return;
    }

    let lastDay = '';
    container.innerHTML = sorted.map(t => {
        const ds = txDay(t);
        const head = ds !== lastDay ? `<div data-day class="text-xs text-muted pt-3 pb-1">${dayHeading(ds)}</div>` : '';
        lastDay = ds;
        const a = amountStyle(t);
        const title = t.description || t.category;
        const meta = t.type === 'transfer'
            ? `${walletLabel(t.wallet || 'Kplus')} → ${walletLabel(t.toWallet || '')}`
            : t.description ? `${t.category}, ${walletLabel(t.wallet || 'Kplus')}` : walletLabel(t.wallet || 'Kplus');
        return `${head}
        <div class="flex items-center justify-between gap-3 py-2 border-b border-line last:border-0">
            <div class="min-w-0">
                <p class="truncate">${escHtml(title)}</p>
                <p class="text-xs text-muted truncate">${escHtml(meta)}</p>
            </div>
            <span class="font-semibold num shrink-0 ${a.cls}">${a.sign}฿${formatMoney(a.val)}</span>
        </div>`;
    }).join('');
}

function updateSearchUI() {
    const listYear = document.getElementById('list-year').value;
    const listMonth = document.getElementById('list-month').value;
    const listCat = document.getElementById('list-category').value;
    const listSearch = document.getElementById('list-search').value.toLowerCase();
    const listWallet = document.getElementById('list-wallet').value;
    const listBucket = document.getElementById('list-bucket').value;
    const monthToVal = document.getElementById('list-month-to').value;
    const dayFromRaw = document.getElementById('list-day-from').value;
    const dayToRaw = document.getElementById('list-day-to').value;
    const dayFrom = dayFromRaw !== '' ? parseInt(dayFromRaw) : null;
    const dayTo = dayToRaw !== '' ? parseInt(dayToRaw) : null;

    const listData = allTransactions.filter(t => {
        const d = txDate(t);
        if (listYear !== 'all' && d.getFullYear() !== parseInt(listYear)) return false;
        let matchMonth = true, matchDay = true;
        if (listMonth === 'all') {
            // ไม่ได้เลือกเดือน: กรองเฉพาะวันที่ (ถ้าระบุ) ของทุกเดือน
            if (dayFrom !== null || dayTo !== null) {
                const lo = dayFrom !== null ? dayFrom : 1;
                const hi = dayTo !== null ? dayTo : (dayFrom !== null ? dayFrom : 31);
                matchDay = d.getDate() >= Math.min(lo, hi) && d.getDate() <= Math.max(lo, hi);
            }
        } else {
            // กรองเป็นช่วงต่อเนื่อง: (เดือนเริ่ม, วันเริ่ม) ถึง (เดือนสิ้นสุด, วันสิ้นสุด)
            const mFrom = parseInt(listMonth);
            const mTo = monthToVal === '' ? mFrom : parseInt(monthToVal);
            const startM = Math.min(mFrom, mTo), endM = Math.max(mFrom, mTo);
            const startD = dayFrom !== null ? dayFrom : 1;
            // ช่วงหลายเดือน: ถ้าไม่ระบุวันสิ้นสุด = สิ้นเดือนสุดท้าย / เดือนเดียว: ไม่ระบุ = วันเดียวกับวันเริ่ม
            const endD = dayTo !== null ? dayTo : (monthToVal === '' && dayFrom !== null ? dayFrom : 31);
            const key = d.getMonth() * 100 + d.getDate();
            matchMonth = key >= startM * 100 + startD && key <= endM * 100 + endD;
        }
        const matchCat = listCat === 'all' || t.category === listCat;
        const desc = t.description ? t.description.toLowerCase() : "";
        const title = t.category.toLowerCase();
        const matchSearch = !listSearch || desc.includes(listSearch) || title.includes(listSearch);
        const matchWallet = listWallet === 'all' || (t.wallet || 'Kplus') === listWallet || t.toWallet === listWallet;

        let matchBucket = true;
        if (listBucket !== 'all') {
            // แบ่งกลุ่มเหมือนแถบงบประมาณ: รายจ่าย/คืนเงินที่ไม่อยู่ใน "ความสุข" นับเป็น "จำเป็น"
            let bucket = null;
            if (t.type === 'savings') bucket = 'savings';
            else if (t.type === 'expense' || t.type === 'refund') bucket = bucketMap.saved.includes(t.category) ? 'saved' : (bucketMap.wants.includes(t.category) ? 'wants' : 'needs');
            matchBucket = bucket === listBucket;
        }

        return matchMonth && matchDay && matchBucket && matchCat && matchSearch && matchWallet;
    });

    // ไม่ได้กรองหมวด/กลุ่ม: ใช้กฎเดียวกับหน้าสรุป / กรองเอง: รวมทุกรายการที่แสดง
    const { inc: searchInc, exp: searchExp, sav: searchSav } = sumTotals(listData, listCat !== 'all' || listBucket !== 'all');

    document.getElementById('search-count').innerText = `${listData.length} รายการ`;
    document.getElementById('search-sum-inc').innerText = '+' + formatNumberShort(searchInc);
    document.getElementById('search-sum-exp').innerText = '-' + formatNumberShort(searchExp);
    document.getElementById('search-sum-sav').innerText = 'ออม ' + formatNumberShort(searchSav); 

    lastSearchList = listData;
    renderFullList(listData);
}
let lastSearchList = [];

function downloadFile(name, text, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

window.exportCSV = function() {
    if (!lastSearchList.length) { alert('ไม่มีรายการให้ส่งออกครับ'); return; }
    const typeLabel = { income: 'รายรับ', expense: 'รายจ่าย', savings: 'เงินออม', refund: 'คืนเงิน', transfer: 'โอน', adjust: 'ปรับยอด' };
    const cell = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const rows = [...lastSearchList].sort((a, b) => txDay(a).localeCompare(txDay(b))).map(t =>
        [txDay(t), typeLabel[t.type] || t.type, t.category, walletLabel(t.wallet) || '', walletLabel(t.toWallet) || '', t.amount, t.description].map(cell).join(','));
    const header = ['วันที่', 'ประเภท', 'หมวดหมู่', 'กระเป๋า', 'กระเป๋าปลายทาง', 'จำนวนเงิน', 'หมายเหตุ'].map(cell).join(',');
    // ﻿ (BOM) ให้ Excel อ่านภาษาไทยถูก
    downloadFile(`ledger-${todayString()}.csv`, '﻿' + [header, ...rows].join('\r\n'), 'text/csv;charset=utf-8');
};

// รูปแบบเดียวกับที่ migrate.html รับ -> ใช้กู้ข้อมูลกลับได้
window.exportBackup = function() {
    const backup = {
        exportedAt: new Date().toISOString(),
        transactions: allTransactions,
        subscriptions: allSubscriptions,
        budgets: { ...allBudgets, 'config-categories': snapshotCategoryConfig(), 'config-wallets': snapshotWalletConfig() }
    };
    downloadFile(`ledger-backup-${todayString()}.json`, JSON.stringify(backup, null, 2), 'application/json');
};

function renderFullList(data) {
    const container = document.getElementById('full-transactions-list');
    const sorted = [...data].sort((a, b) => new Date(b.date) - new Date(a.date));
    
    if (sorted.length === 0) {
        container.innerHTML = '<div class="text-center text-muted py-10 text-sm">ไม่พบรายการที่ตรงกับเงื่อนไข</div>';
        return;
    }

    container.innerHTML = sorted.map(t => {
        let amountColor = 'text-rose', sign = '-฿';
        let amountText = formatMoney(t.amount);
        if (t.type === 'income') { amountColor = 'text-mint'; sign = '+฿'; }
        else if (t.type === 'savings') { amountColor = 'text-ink'; sign = 'ออม ฿'; }
        else if (t.type === 'refund') { amountColor = 'text-mint'; sign = 'คืนเงิน ฿'; } 
        else if (t.type === 'transfer') { amountColor = 'text-muted'; sign = 'โอน ฿'; }
        else if (t.type === 'adjust') {
            const v = parseFloat(t.amount);
            amountColor = v >= 0 ? 'text-mint' : 'text-rose';
            sign = v >= 0 ? 'ปรับยอด +฿' : 'ปรับยอด -฿';
            amountText = formatMoney(Math.abs(v));
        }

        const d = txDate(t);
        const dateStr = `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth()+1).toString().padStart(2, '0')}/${d.getFullYear()}`;

        let walletInfo = '';
        if (t.type === 'transfer') {
            walletInfo = `${walletLabel(t.wallet) || ''} → ${walletLabel(t.toWallet) || ''}`;
        } else if (t.wallet) {
            walletInfo = walletLabel(t.wallet);
        }

        const editBtn = t.type === 'adjust' ? '' :
            `<button type="button" onclick="window.editItem('${t.id}')" class="text-xs bg-sand/10 text-sand px-3 py-1 rounded-md hover:bg-sand/10 transition-colors cursor-pointer pointer-events-auto">แก้ไข</button>`;

        return `
        <div class="p-3 bg-surface hover:bg-bg transition-colors relative group border-b border-line">
            <div class="flex justify-between items-start mb-1">
                <div class="font-bold text-ink text-sm truncate pr-2">${escHtml(t.category)}</div>
                <div class="font-bold ${amountColor} text-sm shrink-0">${sign}${amountText}</div>
            </div>
            
            <div class="flex justify-between items-center w-full"> 
                <div class="text-xs text-muted flex-1 min-w-0 pr-2"> 
                    ${dateStr} ${walletInfo ? '• ' + walletInfo : ''} <br>
                    <span class="text-muted truncate block">${escHtml(t.description)}</span>
                </div>
                
                <div class="flex gap-2 shrink-0"> 
                    ${editBtn}
                    <button type="button" onclick="window.deleteItem('${t.id}')" class="text-xs bg-rose/10 text-rose px-3 py-1 rounded-md hover:bg-rose/10 transition-colors cursor-pointer pointer-events-auto">ลบ</button>
                </div>
            </div>
        </div>
    `}).join('');
}

function renderExpensePieChart(expenseData) {
    const ctx = document.getElementById('expensePieChart').getContext('2d');
    if(charts['expensePie']) charts['expensePie'].destroy();

    const map = {};
    expenseData.forEach(t => { map[t.category] = (map[t.category] || 0) + parseFloat(t.amount); });
    
    const colors = ['#fca5a5', '#93c5fd', '#86efac', '#fde047', '#d8b4fe', '#fdba74', '#fda4af', '#a7f3d0', '#fef08a', '#c4b5fd', '#f9a8d4'];

    charts['expensePie'] = new Chart(ctx, {
        type: 'pie',
        data: {
            labels: Object.keys(map).length > 0 ? Object.keys(map) : ['ไม่มีข้อมูล'],
            datasets: [{
                data: Object.keys(map).length > 0 ? Object.values(map) : [1],
                backgroundColor: Object.keys(map).length > 0 ? Object.keys(map).map((_, i) => colors[i % colors.length]) : ['#f1f5f9'],
                borderWidth: 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { enabled: Object.keys(map).length > 0 }
            }
        }
    });
}

// เงินเหลือของแต่ละเดือน (รายรับ − รายจ่าย − เงินออม ใช้ sumTotals ตัวเดียวกับช่องสรุป) และยอดสะสมตั้งแต่ต้นปี
function renderLeftoverTable(yearData, year) {
    document.getElementById('leftover-year-label').textContent = `(${year} • ตามเดือนปฏิทิน)`;
    const byMonth = Array.from({ length: 12 }, () => []);
    yearData.forEach(t => byMonth[txDate(t).getMonth()].push(t));
    const now = new Date();
    const color = v => v < 0 ? 'text-rose' : 'text-ink';
    let running = 0;
    const rows = byMonth.map((list, m) => {
        if (!list.length) return '';
        const { inc, exp, sav } = sumTotals(list);
        const left = inc - exp - sav;
        running += left;
        const isNow = year === now.getFullYear() && m === now.getMonth();
        return `<tr class="border-b border-line ${isNow ? 'bg-mint/10' : ''}" data-leftover-month="${m}">
            <td class="py-1.5 pl-1">${MONTH_SHORT[m]}${isNow ? ' <span class="text-[9px] text-mint">(เดือนนี้)</span>' : ''}</td>
            <td class="py-1.5 text-right text-muted hidden sm:table-cell">${formatMoney(inc)}</td>
            <td class="py-1.5 text-right text-muted hidden sm:table-cell">${formatMoney(exp)}</td>
            <td class="py-1.5 text-right text-muted hidden sm:table-cell">${formatMoney(sav)}</td>
            <td class="py-1.5 text-right font-semibold ${color(left)}">${formatMoney(left)}</td>
            <td class="py-1.5 pr-1 text-right text-muted ${running < 0 ? 'text-rose' : ''}">${formatMoney(running)}</td>
        </tr>`;
    }).join('');
    document.getElementById('leftover-table').innerHTML = !rows
        ? '<div class="text-center text-muted text-xs py-4">ยังไม่มีรายการในปีนี้</div>'
        : `<table class="w-full text-xs">
            <thead><tr class="text-xs text-muted border-b border-line">
                <th class="text-left font-medium pb-1.5 pl-1">เดือน</th>
                <th class="text-right font-medium pb-1.5 hidden sm:table-cell">รายรับ</th>
                <th class="text-right font-medium pb-1.5 hidden sm:table-cell">รายจ่าย</th>
                <th class="text-right font-medium pb-1.5 hidden sm:table-cell">เงินออม</th>
                <th class="text-right font-medium pb-1.5">เงินเหลือ</th>
                <th class="text-right font-medium pb-1.5 pr-1">สะสม</th>
            </tr></thead>
            <tbody>${rows}</tbody>
            <tfoot><tr class="font-bold">
                <td class="pt-2 pl-1" colspan="1">รวมทั้งปี</td>
                <td class="hidden sm:table-cell" colspan="3"></td>
                <td id="leftover-year-total" class="pt-2 text-right ${color(running)}">${formatMoney(running)}</td>
                <td></td>
            </tr></tfoot>
        </table>`;
}

// --- รายงานเทียบเดือนต่อเดือน (ตามเดือนปฏิทิน) ---
function txInMonth(y, m) {
    return allTransactions.filter(t => { const d = txDate(t); return d.getFullYear() === y && d.getMonth() === m; });
}
// รายจ่ายสุทธิแยกหมวด (รายจ่าย − คืนเงิน) ไม่นับหมวด "จ่ายจากเงินเก็บ" เหมือนรายงานพิมพ์
function expenseByCategory(list) {
    const map = {};
    list.forEach(t => {
        if (bucketMap.saved.includes(t.category)) return;
        const v = parseFloat(t.amount);
        if (t.type === 'expense') map[t.category] = (map[t.category] || 0) + v;
        else if (t.type === 'refund') map[t.category] = (map[t.category] || 0) - v;
    });
    return map;
}
const prevMonthOf = (y, m) => m === 0 ? [y - 1, 11] : [y, m - 1];
let momTrendCat = null;

function renderMonthCompare(year, monthStr) {
    const card = document.getElementById('mom-card');
    if (monthStr === 'all') { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    const m = parseInt(monthStr);
    const [py, pm] = prevMonthOf(year, m);
    document.getElementById('mom-label').textContent = `(${MONTH_SHORT[m]} ${year} เทียบ ${MONTH_SHORT[pm]} ${py})`;

    const cur = txInMonth(year, m), prev = txInMonth(py, pm);
    const a = sumTotals(cur), b = sumTotals(prev);
    const pct = (now, before) => before > 0 ? ((now - before) / before * 100) : null;
    // upGood: ค่าที่เพิ่มขึ้นแล้วดี (รายรับ เงินออม เงินเหลือ) / รายจ่ายเพิ่มขึ้น = ไม่ดี
    const change = (now, before, upGood) => {
        const d = now - before;
        if (Math.abs(d) < 0.005) return '<span class="text-muted">เท่าเดิม</span>';
        const good = (d > 0) === upGood;
        const p = pct(now, before);
        return `<span class="${good ? 'text-mint' : 'text-rose'}">${d > 0 ? '+' : '−'}${formatMoney(Math.abs(d))}${p === null ? '' : ` (${Math.abs(p).toFixed(0)}%)`}</span>`;
    };
    const tile = (label, now, before, upGood, key) => `
        <div class="bg-bg p-2.5 rounded-xl" data-mom-tile="${key}">
            <div class="text-xs text-muted">${label}</div>
            <div class="text-sm font-bold text-ink">฿${formatMoney(now)}</div>
            <div class="text-xs font-semibold">${change(now, before, upGood)}</div>
            <div class="text-[9px] text-muted">เดือนก่อน ฿${formatMoney(before)}</div>
        </div>`;
    document.getElementById('mom-summary').innerHTML =
        tile('รายรับ', a.inc, b.inc, true, 'inc') +
        tile('รายจ่าย', a.exp, b.exp, false, 'exp') +
        tile('เงินออม', a.sav, b.sav, true, 'sav') +
        tile('เงินเหลือ', a.inc - a.exp - a.sav, b.inc - b.exp - b.sav, true, 'left');

    const ca = expenseByCategory(cur), cb = expenseByCategory(prev);
    const rows = [...new Set([...Object.keys(ca), ...Object.keys(cb)])]
        .map(c => ({ c, now: ca[c] || 0, before: cb[c] || 0 }))
        .filter(r => Math.abs(r.now) > 0.005 || Math.abs(r.before) > 0.005)
        .sort((x, y) => Math.abs(y.now - y.before) - Math.abs(x.now - x.before));
    const table = document.getElementById('mom-table');
    if (!rows.length) {
        table.innerHTML = '<div class="text-center text-muted text-xs py-4">ยังไม่มีรายจ่ายในสองเดือนนี้</div>';
    } else {
        table.innerHTML = `<table class="w-full text-xs">
            <thead><tr class="text-xs text-muted border-b border-line">
                <th class="text-left font-medium pb-1.5 pl-1">หมวด</th>
                <th class="text-right font-medium pb-1.5">เดือนก่อน</th>
                <th class="text-right font-medium pb-1.5">เดือนนี้</th>
                <th class="text-right font-medium pb-1.5 pr-1">เปลี่ยน</th>
            </tr></thead>
            <tbody>${rows.map(r => {
                const isNew = r.before <= 0.005 && r.now > 0;
                const ch = isNew ? '<span class="text-rose">ใหม่</span>' : change(r.now, r.before, false);
                return `<tr class="border-b border-line cursor-pointer hover:bg-bg ${r.c === momTrendCat ? 'bg-mint/10' : ''}" data-mom-cat="${escHtml(r.c)}">
                    <td class="py-1.5 pl-1 truncate max-w-[110px]">${escHtml(r.c)}</td>
                    <td class="py-1.5 text-right text-muted">${formatMoney(r.before)}</td>
                    <td class="py-1.5 text-right font-semibold text-ink">${formatMoney(r.now)}</td>
                    <td class="py-1.5 pr-1 text-right text-xs font-semibold whitespace-nowrap">${ch}</td>
                </tr>`;
            }).join('')}</tbody>
        </table>`;
    }
    renderMomTrend(year, m);
}

// แนวโน้ม 6 เดือนของหมวดที่เลือก (สิ้นสุดที่เดือนที่เลือก)
function renderMomTrend(year, m) {
    const box = document.getElementById('mom-trend');
    if (charts['momTrend']) { charts['momTrend'].destroy(); delete charts['momTrend']; }
    if (!momTrendCat) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const labels = [], values = [];
    let y = year, mm = m;
    for (let i = 0; i < 6; i++) {
        labels.unshift(`${MONTH_SHORT[mm]} ${String(y).slice(2)}`);
        values.unshift(expenseByCategory(txInMonth(y, mm))[momTrendCat] || 0);
        [y, mm] = prevMonthOf(y, mm);
    }
    const avg = values.reduce((s, v) => s + v, 0) / 6;
    document.getElementById('mom-trend-title').innerHTML =
        `${escHtml(momTrendCat)} <span class="text-muted font-normal">• เฉลี่ย 6 เดือน ฿${formatMoney(avg)}/เดือน</span>`;
    box.dataset.values = values.join(',');
    if (typeof Chart === 'undefined') return;
    charts['momTrend'] = new Chart(document.getElementById('momTrendChart').getContext('2d'), {
        type: 'bar',
        data: { labels, datasets: [{ label: momTrendCat, data: values, backgroundColor: (bucketMap.wants || []).includes(momTrendCat) ? css('sand') : css('sky'), borderRadius: 4, barPercentage: 0.5 }] },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' ฿' + formatMoney(c.parsed.y) } } },
            scales: {
                y: { beginAtZero: true, grid: { color: css('line') }, ticks: { font: { size: 12 }, callback: v => v.toLocaleString() } },
                x: { grid: { display: false }, ticks: { font: { size: 12 } } }
            }
        }
    });
}
document.getElementById('mom-table').addEventListener('click', e => {
    const row = e.target.closest('tr[data-mom-cat]');
    if (!row) return;
    momTrendCat = momTrendCat === row.dataset.momCat ? null : row.dataset.momCat; // แตะซ้ำ = ปิด
    renderMonthCompare(parseInt(document.getElementById('filter-year').value), document.getElementById('filter-month').value);
});

window.__yearlyDatasets = () => charts['yearly']?.data.datasets; // ให้เทสต์อ่านสีกราฟได้
function renderYearlyChart(data) {
    const ctx = document.getElementById('yearlyChart').getContext('2d');
    if (charts['yearly']) charts['yearly'].destroy();

    const months = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
    const inc = new Array(12).fill(0);
    const exp = new Array(12).fill(0);

    data.forEach(t => {
        const m = txDate(t).getMonth();
        const v = parseFloat(t.amount);
        if(t.type === 'income') inc[m] += v;
        else if(t.type === 'expense' && !bucketMap.saved.includes(t.category)) exp[m] += v;
        else if(t.type === 'refund' && !bucketMap.saved.includes(t.category)) exp[m] -= v;
    });

    // เดือนที่เลือกเป็นสีหลัก เดือนอื่นสีจาง / เส้นประ = งบ (จำเป็น + ความสุข) ของเดือนที่ตั้งงบไว้
    const selM = document.getElementById('filter-month').value;
    const selIdx = selM === 'all' ? -1 : parseInt(selM);
    const year = document.getElementById('filter-year').value;
    const tgt = (part, m) => !part ? 0 : (part.type === 'percent' ? inc[m] * (parseFloat(part.value) || 0) / 100 : (parseFloat(part.value) || 0));
    const budgetLine = months.map((_, m) => {
        const b = allBudgets['B-' + year + '-' + m];
        const v = b ? tgt(b.needs, m) + tgt(b.wants, m) : 0;
        return v > 0 ? v : null;
    });
    charts['yearly'] = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: MONTH_SHORT,
            datasets: [
                {
                    type: 'line',
                    label: 'รายรับ',
                    data: inc,
                    borderColor: cssA('mint', 0.7),
                    backgroundColor: cssA('mint', 0.7),
                    borderWidth: 2,
                    pointRadius: 2.5,
                    tension: 0.3,
                    order: 1
                },
                {
                    label: 'รายจ่าย',
                    data: exp,
                    backgroundColor: exp.map((_, i) => i === selIdx ? css('mint') : cssA('muted', 0.4)),
                    borderRadius: 4,
                    barPercentage: 0.6,
                    order: 2
                },
                ...(budgetLine.some(v => v !== null) ? [{
                    type: 'line',
                    label: 'งบ',
                    data: budgetLine,
                    borderColor: css('sand'),
                    backgroundColor: css('sand'),
                    borderDash: [5, 4],
                    borderWidth: 1.5,
                    pointRadius: 0,
                    stepped: 'middle',
                    spanGaps: false,
                    order: 0
                }] : [])
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { 
                    beginAtZero: true, 
                    grid: { color: css('line') },
                    ticks: {
                        font: { size: 12 },
                        callback: function(value) { return value.toLocaleString(); }
                    }
                },
                x: { 
                    grid: { display: false },
                    ticks: { font: { size: 12 } }
                }
            },
            plugins: {
                legend: { 
                    position: 'top', 
                    align: 'end',
                    labels: { boxWidth: 10, font: { size: 12 } }
                }
            }
        }
    });
}

// --- 8. CALENDAR LOGIC ---
let calendarDate = new Date();

window.changeCalendarMonth = function(delta) {
    calendarDate.setDate(1); // กันวันที่ 29-31 ทำให้ข้ามเดือน
    calendarDate.setMonth(calendarDate.getMonth() + delta);
    renderCalendar();
}

function renderCalendar() {
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();
    const monthNames = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
    document.getElementById('calendar-month-label').textContent = `${monthNames[month]} ${year}`;

    const dayData = {};
    const monthTx = [];
    allTransactions.forEach(t => {
        const d = txDate(t);
        if (d.getFullYear() === year && d.getMonth() === month) {
            monthTx.push(t);
            const day = d.getDate();
            if (!dayData[day]) dayData[day] = { income: 0, expense: 0, savings: 0, refund: 0 };
            const v = parseFloat(t.amount);
            if (t.type === 'income') dayData[day].income += v;
            else if (t.type === 'expense') dayData[day].expense += v;
            else if (t.type === 'savings') dayData[day].savings += v;
            else if (t.type === 'refund') dayData[day].refund += v;
        }
    });

    const { inc: mInc, exp: mExp, sav: mSav } = sumTotals(monthTx);
document.getElementById('cal-sum-inc').textContent = formatNumberShort(mInc);
document.getElementById('cal-sum-exp').textContent = formatNumberShort(mExp);
document.getElementById('cal-sum-sav').textContent = formatNumberShort(mSav);

    const firstDayOfWeek = new Date(year, month, 1).getDay(); 
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = new Date();

    let html = '';
    for (let i = 0; i < firstDayOfWeek; i++) {
        html += `<div class="h-[72px]"></div>`;
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const info = dayData[day];
        const isToday = today.getFullYear() === year && today.getMonth() === month && today.getDate() === day;
        const dow = new Date(year, month, day).getDay();
        const numColor = dow === 0 ? 'text-rose' : (isToday ? 'text-mint' : 'text-muted');

        let lines = '';
        if (info) {
            const netAmount = (info.income + info.refund) - (info.expense + info.savings);
            const typesPresent = [info.income, info.expense, info.savings, info.refund].filter(v => v > 0).length;

            if (info.income > 0) lines += `<div class="text-mint">${formatMoney(info.income)}</div>`;
            if (info.expense > 0) lines += `<div class="text-rose">${formatMoney(info.expense)}</div>`;
            if (info.savings > 0) lines += `<div class="text-sky">${formatMoney(info.savings)}</div>`;
            if (info.refund > 0) lines += `<div class="text-mint">${formatMoney(info.refund)}</div>`;

            if (typesPresent > 1) {
                const sign = netAmount < 0 ? '-' : '+';
                lines += `<div class="text-ink font-bold border-t border-line mt-0.5 pt-0.5">${sign}${formatMoney(Math.abs(netAmount))}</div>`;
            }
        }

        html += `
        <div onclick="window.openDayDetail(${year}, ${month}, ${day})" class="h-[72px] p-1 rounded-lg cursor-pointer hover:bg-bg ${isToday ? 'ring-2 ring-mint' : ''} flex flex-col">
            <div class="text-xs font-bold ${numColor} px-0.5">${day}</div>
            <div class="flex-1 flex flex-col justify-end items-end text-xs leading-tight font-semibold px-0.5">
                ${lines}
            </div>
        </div>`;
    }

    document.getElementById('calendar-grid').innerHTML = html;
    document.getElementById('calendar-day-detail').classList.add('hidden');
}

window.openDayDetail = function(year, month, day) {
    const targetDateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayTransactions = allTransactions.filter(t => txDay(t) === targetDateStr);

    const panel = document.getElementById('calendar-day-detail');
    const title = document.getElementById('calendar-day-title');
    const list = document.getElementById('calendar-day-list');

    title.textContent = `รายการวันที่ ${day}/${month + 1}/${year} (${dayTransactions.length} รายการ)`;

    if (dayTransactions.length === 0) {
        list.innerHTML = '<p class="text-xs text-muted text-center py-4">ไม่มีรายการในวันนี้</p>';
    } else {
        list.innerHTML = dayTransactions.map(t => {
            let amountColor = 'text-rose', sign = '-฿';
            let amountText = formatMoney(t.amount);
            if (t.type === 'income') { amountColor = 'text-mint'; sign = '+฿'; }
            else if (t.type === 'savings') { amountColor = 'text-sky'; sign = 'ออม ฿'; }
            else if (t.type === 'refund') { amountColor = 'text-mint'; sign = 'คืนเงิน ฿'; }
            else if (t.type === 'transfer') { amountColor = 'text-muted'; sign = 'โอน ฿'; }
            else if (t.type === 'adjust') {
                const v = parseFloat(t.amount);
                amountColor = v >= 0 ? 'text-mint' : 'text-rose';
                sign = v >= 0 ? 'ปรับยอด +฿' : 'ปรับยอด -฿';
                amountText = formatMoney(Math.abs(v));
            }

            let walletInfo = walletLabel(t.wallet) || '';
            if (t.type === 'transfer') {
                walletInfo = `${walletLabel(t.wallet) || ''} → ${walletLabel(t.toWallet) || ''}`;
            }

            const editBtn = t.type === 'adjust' ? '' :
                `<button type="button" onclick="window.editItem('${t.id}')" class="text-xs bg-sand/10 text-sand px-2 py-1 rounded-md hover:bg-sand/10">แก้ไข</button>`;

            return `
            <div class="flex justify-between items-center py-2 border-b border-line last:border-0">
                <div class="flex flex-col overflow-hidden">
                    <span class="text-xs font-bold text-ink truncate">${escHtml(t.category)}</span>
                    <span class="text-xs text-muted truncate">${escHtml(walletInfo)} ${t.description ? '• ' + escHtml(t.description) : ''}</span>
                </div>
                <div class="flex items-center gap-2 shrink-0 pl-2">
                    <span class="text-xs font-bold ${amountColor}">${sign}${amountText}</span>
                    ${editBtn}
                </div>
            </div>`;
        }).join('');
    }

    panel.classList.remove('hidden');
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

window.switchTab = function(tabName) {  
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('block'));
    
    document.getElementById(`tab-${tabName}`).classList.remove('hidden');
    document.getElementById(`tab-${tabName}`).classList.add('block');

    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('nav-on', b.dataset.target === `tab-${tabName}`));

    if(allTransactions.length > 0 && tabName === 'overview') updateDashboardUI();
    if(tabName === 'subs') renderSubscriptions();
    if(tabName === 'calendar') renderCalendar(); 
}

// ===== หน้าจดรายการ: ปุ่มประเภท + แผ่นเลือก (เขียนค่ากลับเข้า <select> เดิม แล้วสั่ง change) =====
const TYPE_LABELS = { refund: 'คืนเงิน', transfer: 'โอนข้ามกระเป๋า' };
window.setRecordType = function(type) {
    const sel = document.getElementById('type');
    sel.value = type;
    sel.dispatchEvent(new Event('change')); // populateCategoryDropdown -> syncRecordRows
    if (!TYPE_LABELS[type]) document.getElementById('type-more').classList.add('hidden');
    syncRecordRows();
};
window.toggleTypeMore = function() {
    document.getElementById('type-more').classList.toggle('hidden');
};
// หมวดที่ใช้บ่อย: นับรายการประเภทนี้ในช่วง days วันล่าสุด มากไปน้อย (เท่ากันเรียงตามชื่อ) เฉพาะหมวดที่ยังมีอยู่
window.frequentCategories = function(type, days = 60, n = 4) {
    const d = new Date(); d.setDate(d.getDate() - days);
    const cutoff = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const count = {};
    allTransactions.forEach(t => {
        if (t.type === type && txDay(t) >= cutoff) count[t.category] = (count[t.category] || 0) + 1;
    });
    return Object.keys(count)
        .filter(c => (categories[type] || []).includes(c))
        .sort((a, b) => count[b] - count[a] || a.localeCompare(b))
        .slice(0, n);
};
function syncRecordRows() {
    const type = document.getElementById('type').value;
    document.querySelectorAll('[data-type-btn]').forEach(b => {
        const t = b.dataset.typeBtn;
        b.setAttribute('aria-pressed', String(t === type || (t === 'more' && !!TYPE_LABELS[type])));
    });
    const moreLbl = document.getElementById('type-more-label');
    if (moreLbl) moreLbl.textContent = TYPE_LABELS[type] || 'อื่น ๆ';
    document.querySelectorAll('[data-row]').forEach(row => {
        const sel = document.getElementById(row.dataset.row);
        row.querySelector('[data-row-val]').textContent = sel?.selectedOptions[0]?.text || 'เลือก';
    });
    const box = document.getElementById('freq-cats');
    if (!box) return;
    const cat = document.getElementById('category').value;
    const freq = type === 'transfer' ? [] : frequentCategories(type);
    box.innerHTML = freq.map(c => `<button type="button" class="chip" data-freq="${escHtml(c)}" aria-pressed="${c === cat}" onclick="pickCategory(this.dataset.freq)">${escHtml(c)}</button>`).join('');
}
const PICKER_TITLES = { category: 'เลือกหมวด', wallet: 'เลือกกระเป๋าเงิน', 'to-wallet': 'โอนไปยังกระเป๋า' };
let pickerFor = null;
window.openPicker = function(selectId) {
    pickerFor = selectId;
    const sel = document.getElementById(selectId);
    document.getElementById('picker-title').textContent = selectId === 'wallet' && document.getElementById('type').value === 'transfer' ? 'โอนจากกระเป๋า' : PICKER_TITLES[selectId];
    document.getElementById('picker-list').innerHTML = [...sel.options].filter(o => !o.disabled).map(o => `
        <button type="button" class="pick" role="option" data-pick="${escHtml(o.value)}" aria-selected="${o.value === sel.value}" onclick="pickValue(this.dataset.pick)">
            <span class="truncate">${escHtml(o.text)}</span>${o.value === sel.value ? '<svg class="ic ic-sm"><use href="#i-check"/></svg>' : ''}
        </button>`).join('');
    document.getElementById('picker-foot').innerHTML = selectId === 'category'
        ? `<button type="button" class="w-full min-h-[44px] text-sm text-mint font-medium" onclick="closePicker(); openCategoryManager(document.getElementById('type').value)">จัดการหมวดหมู่</button>`
        : `<button type="button" class="w-full min-h-[44px] text-sm text-mint font-medium" onclick="closePicker(); openWalletManager()">จัดการกระเป๋าเงิน</button>`;
    document.getElementById('picker-sheet').classList.remove('hidden');
};
window.closePicker = function() {
    document.getElementById('picker-sheet').classList.add('hidden');
};
window.pickValue = function(value) {
    const sel = document.getElementById(pickerFor);
    if (sel) { sel.value = value; sel.dispatchEvent(new Event('change')); }
    closePicker();
    syncRecordRows();
};
window.pickCategory = function(value) {
    pickerFor = 'category';
    pickValue(value);
};

window.resetFormState = function() { 
    document.getElementById('transaction-form').reset();
    document.getElementById('date').value = todayString();
    
    const form = document.getElementById('transaction-form');
    delete form.dataset.editId;
    
    const btn = document.getElementById('submit-btn');
    btn.textContent = 'บันทึกข้อมูล';
    btn.disabled = false;
    btn.classList.add('bg-mint', 'hover:bg-mint/90');
    btn.classList.remove('bg-sand', 'hover:bg-sand/90');
    document.getElementById('type-more').classList.add('hidden');
    
    document.getElementById('cancel-btn').classList.add('hidden');
    document.getElementById('record-title').textContent = 'บันทึกรายการ';
    document.getElementById('form-subtitle').innerHTML = 'บันทึกรายการใหม่';

    // populateCategoryDropdown จะจัดการสลับช่องหมวดหมู่ / กระเป๋าปลายทาง ให้เอง
    populateCategoryDropdown();
    
    refreshWalletSelects(); // เอาตัวเลือก "(ลบแล้ว)" ที่เพิ่มตอนแก้ไขออก
    document.getElementById('wallet').value = defaultWallet();
    document.getElementById('to-wallet').value = defaultWallet();
    syncRecordRows();
}

window.editItem = function(id) { 
    try {
        const item = allTransactions.find(t => String(t.id) === String(id));
        if(!item) return alert('ไม่พบข้อมูลรายการนี้ในระบบ');
        
        switchTab('record');
        document.getElementById('type').value = item.type;
        populateCategoryDropdown(item.category);
        document.getElementById('amount').value = item.amount;
        if(item.date) document.getElementById('date').value = txDay(item);
        document.getElementById('description').value = item.description || '';
        
        selectWallet('wallet', item.wallet || 'Kplus');
        selectWallet('to-wallet', item.toWallet || defaultWallet());

        document.getElementById('record-title').textContent = 'แก้ไขรายการ';
        document.getElementById('form-subtitle').innerHTML = 'แก้ไขข้อมูล';
        
        const form = document.getElementById('transaction-form');
        form.dataset.editId = id; 
        
        const btn = document.getElementById('submit-btn');
        btn.textContent = 'บันทึกการแก้ไข';
        btn.classList.replace('bg-mint', 'bg-sand');
        btn.classList.replace('hover:bg-mint/90', 'hover:bg-sand/90');
        syncRecordRows();

        document.getElementById('cancel-btn').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
        alert('เกิดข้อผิดพลาดในการเตรียมแก้ไขข้อมูล: ' + error.message);
    }
}

function renderSubscriptions() {
    renderDueBills();
    const container = document.getElementById('subs-list');
    if(allSubscriptions.length === 0) {
        container.innerHTML = '<div class="text-center p-6 bg-surface rounded-2xl border border-line text-muted text-sm">ยังไม่มีบิลประจำ<br>เพิ่มบิลใหม่ได้จากฟอร์มด้านล่าง</div>';
        return;
    }

    container.innerHTML = allSubscriptions.map(sub => {
        let amountColor = 'text-ink';
        if (sub.type === 'income') { amountColor = 'text-mint'; }
        else if (sub.type === 'savings') { amountColor = 'text-sky'; }

        const paid = subPaidInPeriod(sub);
        const f = sub.frequency || 'monthly';
        let status;
        if (f === 'daily') status = paid.length
            ? `<span class="badge badge-ok">วันนี้บันทึกแล้ว ${paid.length} ครั้ง (฿${formatMoney(paid.reduce((s, t) => s + parseFloat(t.amount), 0))})</span>`
            : '<span class="badge">วันนี้ยังไม่ได้บันทึก</span>';
        else status = paid.length
            ? `<span class="badge badge-ok">จ่ายแล้ว${f === 'yearly' ? 'ปีนี้' : 'เดือนนี้'} (${txDay(paid[0]).substring(8, 10)}/${txDay(paid[0]).substring(5, 7)})</span>`
            : `<span class="badge badge-warn">ยังไม่จ่าย${f === 'yearly' ? 'ปีนี้' : 'เดือนนี้'}</span>`;

        return `
        <div class="p-4 bg-surface rounded-2xl border border-line">
            <div class="flex justify-between items-start mb-3">
                <div>
                    <div class="font-bold text-ink text-sm">${escHtml(sub.title)}</div>
                    <div class="text-xs text-muted mt-0.5">หมวดหมู่: ${escHtml(sub.category)} • ${getSubScheduleText(sub)}</div>
<div class="text-xs text-muted">กระเป๋า: ${walletLabel(sub.wallet || 'Kplus')}</div>
                    ${sub.note ? `<div class="text-xs text-muted mt-0.5 break-words" data-sub-note>${escHtml(sub.note)}</div>` : ''}
                    <div class="text-xs font-semibold mt-0.5" data-sub-status>${status}</div>
                </div>
                <div class="font-bold ${amountColor}">฿${formatMoney(sub.amount)}</div>
            </div>
            
            <div class="flex gap-2">
                <button onclick="window.paySubscription('${sub.id}')" class="flex-1 bg-mint/10 hover:bg-mint/10 text-mint font-bold py-2 rounded-lg text-xs transition-colors flex justify-center items-center gap-1">
                    ${(sub.frequency || 'monthly') === 'daily' ? 'บันทึกจ่ายวันนี้' : ((sub.frequency || 'monthly') === 'yearly' ? 'บันทึกจ่ายปีนี้' : 'บันทึกจ่ายเดือนนี้')}
                </button>
                <div class="flex gap-1 shrink-0">
                    <button onclick="window.editSubscription('${sub.id}')" class="bg-raise hover:bg-raise text-muted px-3 py-2 rounded-lg text-xs transition-colors" aria-label="แก้ไขบิล"><svg class="ic ic-sm"><use href="#i-edit"/></svg></button>
                    <button onclick="window.deleteSubscription('${sub.id}')" class="bg-rose/10 hover:bg-rose/10 text-rose px-3 py-2 rounded-lg text-xs transition-colors" aria-label="ลบบิล"><svg class="ic ic-sm"><use href="#i-trash"/></svg></button>
                </div>
            </div>
        </div>
        `;
    }).join('');
}

// ==========================================
// --- CATEGORY MANAGER (แก้ไขหมวดหมู่เองได้) ---
const SYSTEM_CAT = 'ยอดยกมา/ปรับยอด'; // ใช้โดยระบบปรับยอด ห้ามแก้/ลบ
let goalTargets = {}; // เป้าหมาย: { ชื่อหมวด: { target, date } } เก็บใน config-categories.goals
let catMgrType = 'expense';

function rebuildDerivedCategories() {
    categories.refund = [...categories.expense];
    bucketMap.needs = categories.expense.filter(c => !bucketMap.wants.includes(c) && !bucketMap.saved.includes(c));
}
rebuildDerivedCategories();

function applyCategoryConfig(cfg) {
    ['expense', 'income', 'savings'].forEach(k => {
        if (Array.isArray(cfg[k]) && cfg[k].length) categories[k] = [...cfg[k]];
    });
    if (!categories.income.includes(SYSTEM_CAT)) categories.income.push(SYSTEM_CAT);
    if (Array.isArray(cfg.wants)) bucketMap.wants = cfg.wants.filter(c => categories.expense.includes(c));
    bucketMap.saved = Array.isArray(cfg.saved) ? cfg.saved.filter(c => categories.expense.includes(c)) : [];
    goalTargets = cfg.goals && typeof cfg.goals === 'object' ? JSON.parse(JSON.stringify(cfg.goals)) : {};
    rebuildDerivedCategories();
}

function snapshotCategoryConfig() {
    return JSON.parse(JSON.stringify({
        expense: categories.expense, income: categories.income, savings: categories.savings, wants: bucketMap.wants, saved: bucketMap.saved, goals: goalTargets
    }));
}

async function saveCategoryConfig() {
    await commit(setDoc(doc(db, "budgets", "config-categories"), stamp(snapshotCategoryConfig())));
}

function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function rebuildSearchCategoryFilter() {
    const sel = document.getElementById('list-category');
    const cur = sel.value;
    sel.innerHTML = '<option value="all">ทุกหมวดหมู่</option>';
    // รวมหมวดที่ยังมีในรายการเก่าด้วย (กรณีหมวดถูกลบไปแล้ว)
    const names = new Set([
        ...categories.income, ...categories.expense, ...categories.savings,
        ...allTransactions.filter(t => t.type !== 'transfer').map(t => t.category).filter(Boolean)
    ]);
    names.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        sel.appendChild(opt);
    });
    sel.value = [...sel.options].some(o => o.value === cur) ? cur : 'all';
}

function refreshCategoryDropdowns() {
    populateCategoryDropdown(document.getElementById('category').value || null);
    populateSubCategoryDropdown(document.getElementById('sub-category').value || null);
}

async function propagateCategoryRename(type, oldName, newName) {
    const types = type === 'expense' ? ['expense', 'refund'] : [type];
    const ops = [
        ...allTransactions.filter(t => types.includes(t.type) && t.category === oldName).map(x => ['transactions', x]),
        ...allSubscriptions.filter(x => types.includes(x.type) && x.category === oldName).map(x => ['subscriptions', x])
    ];
    for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach(([col, x]) => batch.update(doc(db, col, x.id), stamp({ category: newName })));
        await commit(batch.commit());
    }
    ops.forEach(([, x]) => { x.category = newName; });
}

async function commitCategoryChange(before, extra) {
    const loading = document.getElementById('global-loading');
    loading.style.display = 'flex';
    try {
        await saveCategoryConfig();
    } catch (error) {
        applyCategoryConfig(before); // บันทึกไม่สำเร็จ: ย้อนกลับ
        loading.style.display = 'none';
        alert('บันทึกหมวดหมู่ไม่สำเร็จ: ' + error.message);
        renderCategoryManager();
        return;
    }
    try {
        if (extra) await extra();
    } catch (error) {
        alert('อัปเดตรายการเก่าไม่สำเร็จบางส่วน: ' + error.message);
    }
    loading.style.display = 'none';
    refreshCategoryDropdowns();
    rebuildSearchCategoryFilter();
    updateDashboardUI();
    updateSearchUI();
    renderSubscriptions();
    renderCategoryManager();
}

function renderCategoryManager() {
    const t = catMgrType;
    ['expense', 'income', 'savings'].forEach(k => {
        const b = document.getElementById('cat-tab-' + k);
        b.className = 'py-1.5 rounded-lg text-xs font-semibold ' + (k === t ? 'bg-surface text-mint' : 'text-muted');
    });
    document.getElementById('cat-new-bucket').classList.toggle('hidden', t !== 'expense');
    document.getElementById('cat-hint').textContent = t === 'expense'
        ? 'เลือกกลุ่มของแต่ละหมวด (จำเป็น/ความสุข/ใช้เงินออม) เพื่อใช้คิดงบประมาณ • "ใช้เงินออม" = ไม่นับเข้างบ ใช้กับของชิ้นใหญ่ที่เก็บเงินออมไว้ซื้อ • หมวดของ "คืนเงิน" ใช้ชุดเดียวกับรายจ่าย • เปลี่ยนชื่อจะอัปเดตรายการเก่าให้ด้วย • การลบไม่ลบรายการเก่า'
        : 'เปลี่ยนชื่อจะอัปเดตรายการเก่าให้ด้วย • การลบหมวดไม่ลบรายการเก่า';

    document.getElementById('cat-list').innerHTML = categories[t].map((name, i) => {
        const locked = name === SYSTEM_CAT;
        const bucket = t === 'expense'
            ? `<select data-action="bucket" data-idx="${i}" class="px-1.5 py-1 bg-bg border border-line rounded-lg text-xs outline-none">
                   <option value="needs" ${(bucketMap.wants.includes(name) || bucketMap.saved.includes(name)) ? '' : 'selected'}>จำเป็น</option>
                   <option value="wants" ${bucketMap.wants.includes(name) ? 'selected' : ''}>ความสุข</option>
                   <option value="saved" ${bucketMap.saved.includes(name) ? 'selected' : ''}>ใช้เงินออม</option>
               </select>` : '';
        const actions = locked
            ? '<span class="text-xs text-muted">ระบบ</span>'
            : `<button type="button" data-action="rename" data-idx="${i}" class="text-xs bg-sand/10 text-sand px-2.5 py-1 rounded-md hover:bg-sand/10">แก้ชื่อ</button>
               <button type="button" data-action="delete" data-idx="${i}" class="text-xs bg-rose/10 text-rose px-2.5 py-1 rounded-md hover:bg-rose/10">ลบ</button>`;
        return `<div class="flex items-center justify-between gap-2 py-2">
            <span class="text-sm text-ink truncate flex-1 min-w-0">${escHtml(name)}</span>
            <div class="flex items-center gap-1.5 shrink-0">${bucket}${actions}</div>
        </div>`;
    }).join('');
}

window.openCategoryManager = function(type) {
    catMgrType = ['expense', 'income', 'savings'].includes(type) ? type : 'expense';
    document.getElementById('cat-modal').classList.remove('hidden');
    renderCategoryManager();
};
window.closeCategoryManager = function() {
    document.getElementById('cat-modal').classList.add('hidden');
};
window.setCategoryManagerType = function(type) {
    catMgrType = type;
    renderCategoryManager();
};

window.addCategoryFromModal = async function() {
    const input = document.getElementById('cat-new-name');
    const name = input.value.trim();
    const t = catMgrType;
    if (!name) return;
    if (categories[t].includes(name)) { alert('มีหมวดหมู่นี้อยู่แล้วครับ'); return; }
    const before = snapshotCategoryConfig();
    categories[t].push(name);
    if (t === 'expense' && document.getElementById('cat-new-bucket').value === 'wants') bucketMap.wants.push(name);
    if (t === 'expense' && document.getElementById('cat-new-bucket').value === 'saved') bucketMap.saved.push(name);
    rebuildDerivedCategories();
    input.value = '';
    await commitCategoryChange(before);
};

async function renameCategory(idx) {
    const t = catMgrType;
    const oldName = categories[t][idx];
    if (oldName === SYSTEM_CAT) return;
    const input = prompt(`เปลี่ยนชื่อหมวดหมู่ "${oldName}" เป็น:\n(รายการเก่าที่ใช้หมวดนี้จะถูกเปลี่ยนชื่อตามด้วย)`, oldName);
    if (input === null) return;
    const newName = input.trim();
    if (!newName || newName === oldName) return;
    if (categories[t].includes(newName)) { alert('มีหมวดหมู่นี้อยู่แล้วครับ'); return; }
    // หมวดเป้าหมาย (ชื่อตรงกันทั้งเงินออมและรายจ่าย): ต้องเปลี่ยนชื่อทั้งคู่ ไม่งั้นยอดกระเป๋าย้อนหลังจะเปลี่ยน
    const pair = isGoalSavingsCat(oldName) && (t === 'expense' || t === 'savings') ? (t === 'expense' ? 'savings' : 'expense') : null;
    if (pair && categories[pair].includes(newName)) { alert(`มีหมวด "${newName}" อยู่แล้วในอีกฝั่งของเป้าหมายครับ`); return; }
    const before = snapshotCategoryConfig();
    categories[t][idx] = newName;
    if (pair) categories[pair] = categories[pair].map(c => c === oldName ? newName : c);
    bucketMap.wants = bucketMap.wants.map(c => c === oldName ? newName : c);
    bucketMap.saved = bucketMap.saved.map(c => c === oldName ? newName : c);
    if (pair && goalTargets[oldName]) { goalTargets[newName] = goalTargets[oldName]; delete goalTargets[oldName]; }
    rebuildDerivedCategories();
    await commitCategoryChange(before, async () => {
        await propagateCategoryRename(t, oldName, newName);
        if (pair) await propagateCategoryRename(pair, oldName, newName);
    });
}

async function deleteCategory(idx) {
    const t = catMgrType;
    const name = categories[t][idx];
    if (name === SYSTEM_CAT) return;
    if (categories[t].length <= 1) { alert('ต้องเหลืออย่างน้อย 1 หมวดหมู่ครับ'); return; }
    if (!confirm(`ลบหมวดหมู่ "${name}" ออกจากตัวเลือก?\n(รายการเก่าที่ใช้หมวดนี้จะยังอยู่ ไม่ถูกลบ)`)) return;
    // ลบฝั่งใดฝั่งหนึ่งของหมวดเป้าหมาย: เงินออมเก่าของหมวดนี้จะกลับไปหักยอดกระเป๋า
    if (isGoalSavingsCat(name) && allTransactions.some(x => x.type === 'savings' && x.category === name)
        && !confirm(`⚠️ "${name}" เป็นหมวดเป้าหมาย ถ้าลบ เงินออมที่เคยเก็บในหมวดนี้จะถูกหักออกจากยอดกระเป๋า (ยอดกระเป๋าจะลดลง)\n\nยืนยันลบ?`)) return;
    const before = snapshotCategoryConfig();
    categories[t].splice(idx, 1);
    bucketMap.wants = bucketMap.wants.filter(c => c !== name);
    bucketMap.saved = bucketMap.saved.filter(c => c !== name);
    rebuildDerivedCategories();
    await commitCategoryChange(before);
}

async function changeCategoryBucket(idx, bucket) {
    const name = categories.expense[idx];
    const before = snapshotCategoryConfig();
    bucketMap.wants = bucketMap.wants.filter(c => c !== name);
    bucketMap.saved = bucketMap.saved.filter(c => c !== name);
    if (bucket === 'wants') bucketMap.wants.push(name);
    if (bucket === 'saved') bucketMap.saved.push(name);
    rebuildDerivedCategories();
    await commitCategoryChange(before);
}

document.getElementById('cat-list').addEventListener('click', e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const idx = parseInt(btn.dataset.idx);
    if (btn.dataset.action === 'rename') renameCategory(idx);
    else if (btn.dataset.action === 'delete') deleteCategory(idx);
});
document.getElementById('cat-list').addEventListener('change', e => {
    const sel = e.target.closest('select[data-action="bucket"]');
    if (sel) changeCategoryBucket(parseInt(sel.dataset.idx), sel.value);
});
document.getElementById('cat-new-name').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); window.addCategoryFromModal(); }
});

// ==========================================
// --- WALLET MANAGER (เพิ่ม/แก้ชื่อ/ลบกระเป๋าเงิน) ---
// key ของกระเป๋าไม่เปลี่ยน (รายการเก่าอ้างด้วย key) เปลี่ยนได้แค่ชื่อที่แสดง
// ชื่อของกระเป๋าที่ลบไปแล้ว: เก็บไว้แสดงในรายการเก่า (ไม่งั้นจะเห็นเป็น key เช่น w_abc)
const REMOVED_WALLETS = {};
function walletLabel(key) {
    return WALLET_LABELS[key] || REMOVED_WALLETS[key] || key;
}
function snapshotWalletConfig() {
    return { list: Object.entries(WALLET_LABELS).map(([key, label]) => ({ key, label })), removed: { ...REMOVED_WALLETS } };
}
function applyWalletConfig(cfg) {
    if (!Array.isArray(cfg.list) || !cfg.list.length) return;
    Object.keys(WALLET_LABELS).forEach(k => delete WALLET_LABELS[k]);
    cfg.list.forEach(w => { WALLET_LABELS[w.key] = w.label; });
    Object.keys(REMOVED_WALLETS).forEach(k => delete REMOVED_WALLETS[k]);
    Object.assign(REMOVED_WALLETS, cfg.removed || {});
}
function defaultWallet() {
    return Object.keys(WALLET_LABELS)[0];
}
// เลือกกระเป๋าใน select ถ้าเป็นกระเป๋าที่ลบไปแล้ว เพิ่มเป็นตัวเลือกชั่วคราว ข้อมูลตอนแก้ไขจะได้ไม่เปลี่ยนเอง
function selectWallet(id, key) {
    const sel = document.getElementById(id);
    if (![...sel.options].some(o => o.value === key)) {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = (walletLabel(key)) + ' (ลบแล้ว)';
        sel.appendChild(opt);
    }
    sel.value = key;
}
function refreshWalletSelects() {
    ['wallet', 'to-wallet', 'sub-wallet', 'list-wallet'].forEach(id => {
        const sel = document.getElementById(id);
        const current = sel.value;
        sel.innerHTML = id === 'list-wallet' ? '<option value="all">ทุกกระเป๋าเงิน</option>' : '';
        Object.entries(WALLET_LABELS).forEach(([key, label]) => {
            const opt = document.createElement('option');
            opt.value = key;
            opt.textContent = label;
            sel.appendChild(opt);
        });
        if ([...sel.options].some(o => o.value === current)) sel.value = current;
    });
}
function renderWalletManager() {
    const entries = Object.entries(WALLET_LABELS);
    const arrow = (dir, key, off) => `<button type="button" data-action="${dir}" data-key="${escHtml(key)}" ${off ? 'disabled' : ''} class="text-xs bg-raise text-muted w-6 h-6 rounded-md hover:bg-raise disabled:opacity-30">${dir === 'up' ? '↑' : '↓'}</button>`;
    document.getElementById('wallet-list').innerHTML = entries.map(([key, label], i) => `
        <div class="flex items-center justify-between gap-2 py-2">
            <div class="flex gap-0.5 shrink-0">${arrow('up', key, i === 0)}${arrow('down', key, i === entries.length - 1)}</div>
            <span class="text-sm text-ink truncate flex-1 min-w-0">${escHtml(label)}</span>
            <div class="flex items-center gap-1.5 shrink-0">
                <span class="text-xs text-muted">฿${formatMoney(currentWalletBalances[key] || 0)}</span>
                <button type="button" data-action="rename" data-key="${escHtml(key)}" class="text-xs bg-sand/10 text-sand px-2.5 py-1 rounded-md hover:bg-sand/10">แก้ชื่อ</button>
                <button type="button" data-action="delete" data-key="${escHtml(key)}" class="text-xs bg-rose/10 text-rose px-2.5 py-1 rounded-md hover:bg-rose/10">ลบ</button>
            </div>
        </div>`).join('');
}
async function commitWalletChange(before) {
    const loading = document.getElementById('global-loading');
    loading.style.display = 'flex';
    try {
        await commit(setDoc(doc(db, "budgets", "config-wallets"), stamp(snapshotWalletConfig())));
    } catch (error) {
        applyWalletConfig(before); // บันทึกไม่สำเร็จ: ย้อนกลับ
        alert('บันทึกกระเป๋าเงินไม่สำเร็จ: ' + error.message);
    }
    loading.style.display = 'none';
    refreshWalletSelects();
    updateDashboardUI();
    updateSearchUI();
    renderSubscriptions();
    renderWalletManager();
}
const walletLabelTaken = name => Object.values(WALLET_LABELS).includes(name);

window.openWalletManager = function() {
    document.getElementById('wallet-modal').classList.remove('hidden');
    renderWalletManager();
};
window.closeWalletManager = function() {
    document.getElementById('wallet-modal').classList.add('hidden');
};
window.addWalletFromModal = async function() {
    const input = document.getElementById('wallet-new-name');
    const name = input.value.trim();
    if (!name) return;
    if (walletLabelTaken(name)) { alert('มีกระเป๋าชื่อนี้อยู่แล้วครับ'); return; }
    const before = snapshotWalletConfig();
    WALLET_LABELS['w_' + Date.now().toString(36)] = name;
    input.value = '';
    await commitWalletChange(before);
};
async function renameWallet(key) {
    const input = prompt(`เปลี่ยนชื่อกระเป๋า "${WALLET_LABELS[key]}" เป็น:`, WALLET_LABELS[key]);
    if (input === null) return;
    const name = input.trim();
    if (!name || name === WALLET_LABELS[key]) return;
    if (walletLabelTaken(name)) { alert('มีกระเป๋าชื่อนี้อยู่แล้วครับ'); return; }
    const before = snapshotWalletConfig();
    WALLET_LABELS[key] = name;
    await commitWalletChange(before);
}
async function deleteWallet(key) {
    if (Object.keys(WALLET_LABELS).length <= 1) { alert('ต้องเหลืออย่างน้อย 1 กระเป๋าครับ'); return; }
    const label = WALLET_LABELS[key];
    const bal = currentWalletBalances[key] || 0;
    const subs = allSubscriptions.filter(s => (s.wallet || 'Kplus') === key).length;
    let msg = `ลบกระเป๋า "${label}" ออกจากตัวเลือก?\n(รายการเก่าที่ใช้กระเป๋านี้จะยังอยู่ ไม่ถูกลบ)`;
    if (Math.abs(bal) > 0.005) msg += `\n\n⚠️ ยังมียอดคงเหลือ ฿${formatMoney(bal)} จะยังแสดงในยอดคงเหลือจนกว่าจะโอนออกหรือปรับยอดเป็น 0`;
    if (subs) msg += `\n\n⚠️ มีบิลประจำ ${subs} รายการที่ใช้กระเป๋านี้ (ยังจ่ายได้ตามเดิม แต่ควรแก้ไขบิลให้ใช้กระเป๋าอื่น)`;
    if (!confirm(msg)) return;
    const before = snapshotWalletConfig();
    REMOVED_WALLETS[key] = label;
    delete WALLET_LABELS[key];
    await commitWalletChange(before);
}
document.getElementById('wallet-list').addEventListener('click', e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    if (btn.dataset.action === 'rename') renameWallet(btn.dataset.key);
    else if (btn.dataset.action === 'delete') deleteWallet(btn.dataset.key);
    else moveWallet(btn.dataset.key, btn.dataset.action === 'up' ? -1 : 1);
});
// เรียงลำดับกระเป๋า: ลำดับใน WALLET_LABELS คือลำดับที่แสดงทุกที่ (ยอดคงเหลือ, dropdown)
async function moveWallet(key, dir) {
    const entries = Object.entries(WALLET_LABELS);
    const i = entries.findIndex(([k]) => k === key), j = i + dir;
    if (i < 0 || j < 0 || j >= entries.length) return;
    [entries[i], entries[j]] = [entries[j], entries[i]];
    const before = snapshotWalletConfig();
    applyWalletConfig({ list: entries.map(([k, label]) => ({ key: k, label })), removed: before.removed });
    await commitWalletChange(before);
}
document.getElementById('wallet-new-name').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); window.addWalletFromModal(); }
});

// ==========================================
function populateCategoryDropdown(preselectedCategory = null) {
    const type = document.getElementById('type').value;
    const catSelect = document.getElementById('category');
    catSelect.innerHTML = '';
    if (categories[type]) {
        categories[type].forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            catSelect.appendChild(opt);
        });
    }
    if(preselectedCategory) {
        // หมวดเก่าที่ถูกลบออกจากรายการแล้ว: คงไว้เป็นตัวเลือกเพื่อไม่ให้ข้อมูลหายตอนแก้ไข
        if (![...catSelect.options].some(o => o.value === preselectedCategory)) {
            const opt = document.createElement('option');
            opt.value = preselectedCategory;
            opt.textContent = preselectedCategory;
            catSelect.appendChild(opt);
        }
        catSelect.value = preselectedCategory;
    }

    // สลับการแสดงผลตามประเภท: ถ้าเป็น "โอนเงินข้ามกระเป๋า" ให้ซ่อนหมวดหมู่ แล้วแสดงช่องเลือกกระเป๋าปลายทาง
    const isTransfer = type === 'transfer';
    catSelect.parentElement.classList.toggle('hidden', isTransfer);
    catSelect.required = !isTransfer;
    document.getElementById('to-wallet-group').classList.toggle('hidden', !isTransfer);
    document.getElementById('wallet-label').textContent = isTransfer ? 'โอนจาก' : 'จ่ายจาก';
    syncRecordRows();
}

function populateSubCategoryDropdown(preselectedCategory = null) {
    const type = document.getElementById('sub-type').value;
    const catSelect = document.getElementById('sub-category');
    catSelect.innerHTML = '';
    if (categories[type]) {
        categories[type].forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            catSelect.appendChild(opt);
        });
    }
    if(preselectedCategory) {
        // หมวดเก่าที่ถูกลบออกจากรายการแล้ว: คงไว้เป็นตัวเลือกเพื่อไม่ให้ข้อมูลหายตอนแก้ไข
        if (![...catSelect.options].some(o => o.value === preselectedCategory)) {
            const opt = document.createElement('option');
            opt.value = preselectedCategory;
            opt.textContent = preselectedCategory;
            catSelect.appendChild(opt);
        }
        catSelect.value = preselectedCategory;
    }
}

// ผูก Event Listener เมื่อมีการเปลี่ยนประเภท (รายรับ/รายจ่าย/เงินออม)
document.getElementById('type').addEventListener('change', () => populateCategoryDropdown());
document.getElementById('sub-type').addEventListener('change', () => populateSubCategoryDropdown());

function initFilters() {
    const yearSelect = document.getElementById('filter-year');
    const currentYear = new Date().getFullYear();
    const listYearSelect = document.getElementById('list-year');
    for (let y = currentYear - 2; y <= currentYear + 1; y++) {
        [yearSelect, listYearSelect].forEach(sel => {
            const opt = document.createElement('option');
            opt.value = y;
            opt.textContent = y;
            if (y === currentYear) opt.selected = true;
            sel.appendChild(opt);
        });
    }

    rebuildSearchCategoryFilter();
    refreshWalletSelects();
    document.getElementById('list-wallet').addEventListener('change', updateSearchUI);

    document.getElementById('filter-year').addEventListener('change', updateDashboardUI);
    document.getElementById('list-year').addEventListener('change', updateSearchUI);
    document.getElementById('filter-month').addEventListener('change', updateDashboardUI);
    document.getElementById('list-month').addEventListener('change', updateSearchUI);
    document.getElementById('list-category').addEventListener('change', updateSearchUI);
    document.getElementById('list-bucket').addEventListener('change', updateSearchUI);
    document.getElementById('list-month-to').addEventListener('change', updateSearchUI);
    document.getElementById('list-day-from').addEventListener('input', updateSearchUI);
    document.getElementById('list-day-to').addEventListener('input', updateSearchUI);
    document.getElementById('list-search').addEventListener('input', updateSearchUI);
}
// ตรวจสอบสถานะการล็อกอิน
onAuthStateChanged(auth, async (user) => {
    if (user) {
        // ล็อกอินแล้ว -> ซ่อนหน้าล็อกอิน และโหลดข้อมูลจาก Firestore
        document.getElementById('login-overlay').classList.add('hidden');
        document.getElementById('global-loading').style.display = 'flex';
        await loadData(); 
    } else {
        // ยังไม่ได้ล็อกอิน -> แสดงหน้าล็อกอิน
        document.getElementById('login-overlay').classList.remove('hidden');
        document.getElementById('global-loading').style.display = 'none';
    }
});

// จัดการปุ่มกดล็อกอิน
document.getElementById('btn-login').addEventListener('click', async () => {
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    const btn = document.getElementById('btn-login');
    const err = document.getElementById('login-error');
    
    btn.textContent = 'กำลังตรวจสอบ...';
    btn.disabled = true;
    err.classList.add('hidden');

    try {
        await signInWithEmailAndPassword(auth, email, password);
        // สำเร็จ: onAuthStateChanged จะทำงานต่อเอง
    } catch (error) {
        btn.textContent = 'เข้าสู่ระบบ';
        btn.disabled = false;
        err.textContent = 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
        err.classList.remove('hidden');
    }
});
window.logout = async function() {
    if (!confirm('ออกจากระบบ?')) return;
    try {
        await signOut(auth);
        location.reload(); // ล้างข้อมูลที่ค้างในหน้า + รีเซ็ตฟอร์มล็อกอิน
    } catch (error) {
        alert('ออกจากระบบไม่สำเร็จ: ' + error.message);
    }
};

//report
window.printMonthlyReport = function() {
    const y = parseInt(document.getElementById('filter-year').value);
    const m = document.getElementById('filter-month').value;
    if (m === 'all') { alert('กรุณาเลือกเดือนที่ต้องการพิมพ์รายงานก่อนครับ'); return; }
    const mi = parseInt(m);
    const monthFull = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

    const data = allTransactions
        .filter(t => { const d = txDate(t); return d.getFullYear() === y && d.getMonth() === mi; })
        .sort((a, b) => new Date(a.date) - new Date(b.date));

    const { inc, exp, sav } = sumTotals(data);
    const catMap = {};
    data.forEach(t => {
        if (bucketMap.saved.includes(t.category)) return;
        const v = parseFloat(t.amount);
        if (t.type === 'expense') catMap[t.category] = (catMap[t.category] || 0) + v;
        else if (t.type === 'refund') catMap[t.category] = (catMap[t.category] || 0) - v;
    });
    const catRows = Object.entries(catMap).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1])
        .map(([c, v]) => `<tr><td>${esc(c)}</td><td class="r">${formatMoney(v)}</td><td class="r">${exp > 0 ? (v / exp * 100).toFixed(1) : 0}%</td></tr>`).join('');

    const typeLabel = { income: 'รายรับ', expense: 'รายจ่าย', savings: 'เงินออม', refund: 'คืนเงิน', transfer: 'โอน', adjust: 'ปรับยอด' };
    const txRows = data.map(t => {
        const d = txDate(t);
        const dateStr = `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
        let wallet = walletLabel(t.wallet) || '';
        if (t.type === 'transfer') wallet += ' → ' + (walletLabel(t.toWallet) || '');
        const cls = (t.type === 'income' || t.type === 'refund') ? 'g' : (t.type === 'expense' ? 'rd' : '');
        return `<tr><td>${dateStr}</td><td>${typeLabel[t.type] || t.type}</td><td>${esc(t.category)}</td><td>${esc(wallet)}</td><td>${esc(t.description)}</td><td class="r ${cls}">${formatMoney(t.amount)}</td></tr>`;
    }).join('');

    const html = `<!doctype html><html lang="th"><head><meta charset="UTF-8"><title>รายงาน ${monthFull[mi]} ${y}</title>
    <link href="https://fonts.googleapis.com/css2?family=Prompt:wght@300;400;600&display=swap" rel="stylesheet">
    <style>
      body{font-family:'Prompt',sans-serif;color:#1e293b;margin:24px;font-size:12px}
      h1{font-size:20px;margin:0 0 4px} h2{font-size:14px;margin:20px 0 6px}
      .sum{display:flex;gap:12px;margin:12px 0}
      .box{flex:1;border:1px solid #cbd5e1;border-radius:8px;padding:10px;text-align:center}
      .box b{display:block;font-size:16px;margin-top:4px}
      table{width:100%;border-collapse:collapse} th,td{border-bottom:1px solid #e2e8f0;padding:5px 6px;text-align:left}
      th{background:#f1f5f9} .r{text-align:right} .g{color:#16a34a} .rd{color:#dc2626}
      @media print{body{margin:10mm} tr{page-break-inside:avoid}}
    </style></head><body>
    <h1>รายงานรายรับ-รายจ่าย</h1>
    <div>ประจำเดือน ${monthFull[mi]} ${y} • ${data.length} รายการ</div>
    <div class="sum">
      <div class="box">รายรับรวม<b class="g">${formatMoney(inc)}</b></div>
      <div class="box">รายจ่ายรวม<b class="rd">${formatMoney(exp)}</b></div>
      <div class="box">เงินออมรวม<b>${formatMoney(sav)}</b></div>
      <div class="box">เงินเหลือ<b>${formatMoney(inc - exp - sav)}</b></div>
    </div>
    <h2>สรุปรายจ่ายแยกหมวดหมู่</h2>
    <table><tr><th>หมวดหมู่</th><th class="r">จำนวนเงิน</th><th class="r">สัดส่วน</th></tr>${catRows || '<tr><td colspan="3">ไม่มีข้อมูล</td></tr>'}</table>
    <h2>รายการทั้งหมด</h2>
    <table><tr><th>วันที่</th><th>ประเภท</th><th>หมวดหมู่</th><th>กระเป๋า</th><th>หมายเหตุ</th><th class="r">จำนวนเงิน</th></tr>${txRows || '<tr><td colspan="6">ไม่มีรายการ</td></tr>'}</table>
    </body></html>`;

    const w = window.open('', '_blank');
    if (!w) { alert('เบราว์เซอร์บล็อกป๊อปอัป กรุณาอนุญาตป๊อปอัปแล้วลองใหม่ครับ'); return; }
    w.document.write(html);
    w.document.close();
    w.onload = () => setTimeout(() => w.print(), 400);
};

// ส่วนของ window.onload
window.onload = function() {
    document.getElementById('date').value = todayString(); // valueAsDate ใช้วันที่ UTC (ช่วง 00:00-07:00 จะได้เมื่อวาน)
    initFilters(); 
    // เติมตัวเลือกหมวดหมู่ตั้งแต่เริ่ม (เดิมช่องหมวดหมู่ของบิลประจำจะว่างจนกว่าจะเปลี่ยนประเภท)
    populateCategoryDropdown();
    populateSubCategoryDropdown();
    toggleSubFrequencyFields();
    // ไม่ต้องเรียก loadData() ตรงนี้แล้ว เพราะ onAuthStateChanged จะจัดการให้
    switchTab('overview');
    syncThemeSwitch();
    syncFolds(isWide());
};