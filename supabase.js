/**
 * iRunGas Supplier Onboarding — supabase.js
 * Shared Supabase client + all database helpers.
 *
 * SETUP
 * ─────
 * 1. Create a project at https://supabase.com
 * 2. Run supabase/schema.sql in your SQL Editor.
 * 3. Copy your Project URL and anon key from Settings → API.
 * 4. Replace the two constants below.
 */
'use strict';

/* ── CONFIG ─────────────────────────────────────────────────────── */
const SUPABASE_URL      = 'https://vszxptdigqixybewtgqg.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZzenhwdGRpZ3FpeHliZXd0Z3FnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM2MTcxMTgsImV4cCI6MjA4OTE5MzExOH0.rhu8jCeskqSTdOsRZbhFT2xBbRFe2srttHP44sNHizg';

/* ── CLIENT ─────────────────────────────────────────────────────── */
let _client = null;
function getClient () {
  if (_client) return _client;
  if (typeof window.supabase === 'undefined') {
    console.warn('[iRunGas] Supabase not loaded — mock mode active.');
    return null;
  }
  _client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  return _client;
}

/* ── UTILS ──────────────────────────────────────────────────────── */
const sleep = ms => new Promise(r => setTimeout(r, ms));
function mockId () { return 'MOCK-' + Math.random().toString(36).slice(2, 10).toUpperCase(); }

/* ── SUPPLIER HELPERS ───────────────────────────────────────────── */

/**
 * Insert a full supplier application.
 * @param {Object} data — merged data from all 4 wizard steps
 * @returns {Promise<{success:boolean, id:string|null, error:string|null}>}
 */
async function insertSupplierApplication (data) {
  const db = getClient();

  const payload = {
    /* Step 1 — Business info */
    first_name:           data.first_name,
    last_name:            data.last_name,
    business_name:        data.business_name,
    email:                data.email.toLowerCase(),
    phone:                data.phone,
    lga:                  data.lga,
    address:              data.address,
    years_in_business:    data.years_in_business,
    /* Step 2 — Compliance */
    nmdpra_number:        data.nmdpra_number || null,
    nmdpra_expiry:        data.nmdpra_expiry || null,
    dpr_number:           data.dpr_number || null,
    cac_number:           data.cac_number || null,
    tin_number:           data.tin_number || null,
    cert_fire_safety:     data.cert_fire_safety === 'true',
    cert_env:             data.cert_env === 'true',
    cert_weighing:        data.cert_weighing === 'true',
    cert_trained_staff:   data.cert_trained_staff === 'true',
    /* Step 3 — Operations */
    monthly_volume:       data.monthly_volume || null,
    delivery_radius_km:   data.delivery_radius_km || null,
    delivery_vehicles:    data.delivery_vehicles || null,
    daily_order_capacity: data.daily_order_capacity || null,
    opens_at:             data.opens_at || null,
    closes_at:            data.closes_at || null,
    stock_3kg:            data.stock_3kg === 'true',
    stock_5kg:            data.stock_5kg === 'true',
    stock_12_5kg:         data.stock_12_5kg === 'true',
    stock_25kg:           data.stock_25kg === 'true',
    stock_50kg:           data.stock_50kg === 'true',
    day_mon:              data.day_mon === 'true',
    day_tue:              data.day_tue === 'true',
    day_wed:              data.day_wed === 'true',
    day_thu:              data.day_thu === 'true',
    day_fri:              data.day_fri === 'true',
    day_sat:              data.day_sat === 'true',
    day_sun:              data.day_sun === 'true',
    /* Step 4 — Bank */
    bank_name:            data.bank_name || null,
    bank_account_name:    data.bank_account_name || null,
    bank_account_number:  data.bank_account_number || null,
    bvn_last4:            data.bvn_last4 || null,
    /* Document uploads — metadata only (file stored separately) */
    photo_portrait_name:  data.photo_portrait_name || null,
    photo_portrait_mime:  data.photo_portrait_mime || null,
    photo_portrait_provided: data.photo_portrait_provided || false,
    photo_nmdpra_name:    data.photo_nmdpra_name || null,
    photo_nmdpra_mime:    data.photo_nmdpra_mime || null,
    photo_nmdpra_provided: data.photo_nmdpra_provided || false,
    photo_cac_name:       data.photo_cac_name || null,
    photo_cac_mime:       data.photo_cac_mime || null,
    photo_cac_provided:   data.photo_cac_provided || false,
    /* Meta */
    status:               'pending',
    agreed_terms:         true,
    created_at:           new Date().toISOString(),
    source:               'onboarding_wizard',
  };

  if (!db) {
    console.log('[iRunGas mock] insertSupplierApplication:', payload);
    await sleep(900);
    return { success: true, id: mockId(), error: null };
  }

  const { data: row, error } = await db
    .from('supplier_applications')
    .insert(payload)
    .select('id')
    .single();

  if (error) {
    if (error.code === '23505') return { success: true, id: null, error: null }; // duplicate
    return { success: false, id: null, error: error.message };
  }
  return { success: true, id: row?.id ?? null, error: null };
}

/**
 * Fetch all supplier applications (admin only).
 * @returns {Promise<{data: Array, error: string|null}>}
 */
async function fetchAllApplications () {
  const db = getClient();
  if (!db) {
    // Return mock data in dev
    await sleep(600);
    return { data: _mockApplications(), error: null };
  }
  const { data, error } = await db
    .from('supplier_applications')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) return { data: [], error: error.message };
  return { data: data || [], error: null };
}

/**
 * Update status of a supplier application.
 * @param {string} id
 * @param {'approved'|'rejected'|'pending'} status
 * @param {string} [note]
 * @returns {Promise<{success:boolean, error:string|null}>}
 */
async function updateApplicationStatus (id, status, note = '') {
  const db = getClient();
  if (!db) {
    await sleep(400);
    return { success: true, error: null };
  }
  const { error } = await db
    .from('supplier_applications')
    .update({ status, admin_note: note, reviewed_at: new Date().toISOString() })
    .eq('id', id);

  if (error) return { success: false, error: error.message };
  return { success: true, error: null };
}

/* ── MOCK DATA (dev / no-credentials fallback) ──────────────────── */
function _mockApplications () {
  const lgas = ['Surulere','Oshodi-Isolo','Kosofe','Agege','Mushin','Ikeja'];
  const statuses = ['pending','pending','pending','approved','rejected'];
  const banks = ['GTBank','Access Bank','Zenith Bank','First Bank','UBA'];
  const names = [
    ['Musa','Suleiman','Musa Gas Supplies'],
    ['Chukwuemeka','Obi','Obi Gas & Supplies Ltd'],
    ['Fatima','Aliyu','Fatima LPG Hub'],
    ['Taiwo','Adeyemi','Adeyemi Gas Co.'],
    ['Ibrahim','Hassan','Northern Gas Delivery'],
    ['Grace','Okonkwo','GraceGas Nigeria'],
  ];
  return names.map(([fn, ln, biz], i) => ({
    id: `mock-${i + 1}`,
    first_name: fn, last_name: ln, business_name: biz,
    email: `${fn.toLowerCase()}@example.com`,
    phone: `080${Math.floor(1e9 + Math.random() * 9e9).toString().slice(0,9)}`,
    lga: lgas[i % lgas.length],
    address: `${i + 1} Sample Street, Lagos`,
    years_in_business: ['1-3','3-5','5-10'][i % 3],
    nmdpra_number: `NMD-2024-${1000 + i}`,
    nmdpra_expiry: '2026-12-31',
    cac_number: `RC ${100000 + i}`,
    monthly_volume: ['50-200','200-500','500-1000'][i % 3],
    delivery_radius_km: ['2-5','5-10'][i % 2],
    delivery_vehicles: ['1','2-3'][i % 2],
    daily_order_capacity: ['5-15','15-30'][i % 2],
    bank_name: banks[i % banks.length],
    bank_account_name: `${fn.toUpperCase()} ${ln.toUpperCase()}`,
    bank_account_number: `0${Math.floor(1e9 + Math.random() * 9e9)}`.slice(0,10),
    bvn_last4: String(Math.floor(1000 + Math.random() * 9000)),
    photo_portrait_provided: i % 3 !== 0,
    photo_nmdpra_provided: i % 2 === 0,
    photo_cac_provided: i % 4 !== 1,
    status: statuses[i % statuses.length],
    admin_note: '',
    created_at: new Date(Date.now() - i * 86400000).toISOString(),
    source: 'onboarding_wizard',
  }));
}

/* ── EXPOSE ─────────────────────────────────────────────────────── */
window.IRG = window.IRG || {};
window.IRG.db = {
  insertSupplierApplication,
  fetchAllApplications,
  updateApplicationStatus,
};
