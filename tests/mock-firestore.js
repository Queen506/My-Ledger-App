// In-memory Firestore stand-in: same call shapes app.js uses. Never touches the real project.
const store = window.__db = {
  transactions: {
    t1: { type: 'income',  category: 'Salary',         amount: 30000, date: '2026-01-05', description: '', wallet: 'Kplus', toWallet: '' },
    t2: { type: 'expense', category: 'Groceries',      amount: 1000,  date: '2026-01-10', description: '<b>bold</b>', wallet: 'Kplus', toWallet: '' },
    t3: { type: 'expense', category: 'Shopping',       amount: 500,   date: '2026-01-11', description: '', wallet: 'Kplus', toWallet: '' },
    t4: { type: 'refund',  category: 'Groceries',      amount: 200,   date: '2026-01-12', description: '', wallet: 'Kplus', toWallet: '' },
    t5: { type: 'savings', category: 'Savings',        amount: 2000,  date: '2026-01-15', description: '', wallet: 'Kplus', toWallet: '' },
    t6: { type: 'savings', category: 'Laptop',         amount: 5000,  date: '2026-01-16', description: '', wallet: 'Kplus', toWallet: '' },
    t7: { type: 'expense', category: 'MedFromSavings', amount: 700,   date: '2026-01-20', description: '', wallet: 'Kplus', toWallet: '' },
    t8: { type: 'expense', category: 'Groceries',      amount: 999,   date: '2025-01-10', description: '', wallet: 'Kplus', toWallet: '' },
    // A8: legacy Google Sheets row stored as ISO with time; local midnight 31 Dec 2025 (= 2025-12-30T17:00Z in Thailand)
    t9: { type: 'expense', category: 'Groceries',      amount: 100,   date: new Date(2025, 11, 31).toISOString(), description: 'A8 iso', wallet: 'ttb', toWallet: '' },
  },
  subscriptions: {
    s1: { title: '<i>Netflix</i>', type: 'expense', category: 'Utilities', amount: '419', wallet: 'Kplus', frequency: 'monthly', month: '', day: '5' },
    s2: { title: 'ค่ารถ', type: 'expense', category: 'Transportation', amount: '15', wallet: 'Cash', frequency: 'daily', month: '', day: '' },
    s3: { title: 'ประกันรถ', type: 'expense', category: 'Insurance', amount: '3000', wallet: 'Kplus', frequency: 'yearly', month: '1', day: '2' },
  },
  budgets: {
    'config-categories': {
      expense: ['Groceries', 'Rentals', 'Insurance', 'Utilities', 'Health', 'Transportation', 'Education', 'Parents', 'Shopping', 'Gift', 'Game', 'Laptop', 'MedFromSavings'],
      income: ['Salary', 'Freelance', 'Income', 'ยอดยกมา/ปรับยอด'],
      savings: ['Savings', 'Stocks', 'Crypto', 'Mutual Funds', 'Laptop'],
      wants: ['Shopping', 'Gift', 'Game'],
      saved: ['MedFromSavings'],
    },
  },
};
let seq = 0;
const clone = o => JSON.parse(JSON.stringify(o));
export const initializeFirestore = () => ({});
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});
export const collection = (db, name) => ({ name });
// doc(collectionRef) = new auto id, like the real SDK
export const doc = (a, name, id) => name === undefined ? { name: a.name, id: 'new' + (++seq) } : { name, id };
export const getDocs = async c => ({ docs: Object.entries(store[c.name]).map(([id, d]) => ({ id, data: () => clone(d) })) });
export const addDoc = async (c, d) => { const id = 'new' + (++seq); store[c.name][id] = clone(d); return { id }; };
// window.__hangWrites: like the real SDK offline, the write lands locally but the promise never resolves
export const setDoc = (r, d) => { store[r.name][r.id] = clone(d); return window.__hangWrites ? new Promise(() => {}) : Promise.resolve(); };
export const updateDoc = async (r, d) => { Object.assign(store[r.name][r.id], clone(d)); };
export const deleteDoc = async r => { delete store[r.name][r.id]; };
export const writeBatch = () => { const ops = []; return { update: (r, d) => ops.push([r, d]), commit: async () => ops.forEach(([r, d]) => updateDoc(r, d)) }; };
