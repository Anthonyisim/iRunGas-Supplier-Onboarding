/**
 * iRunGas — admin.js
 * Supplier admin dashboard:
 *  • Password gate (change ADMIN_PASSWORD before deploying)
 *  • Table with live search, status filter, LGA filter
 *  • Slide-out detail drawer with full supplier profile
 *  • Approve / Reject / Reset status with admin notes
 *  • CSV export
 *  • Analytics view with stats cards + LGA/volume breakdowns
 */
;(function () {
  'use strict';

  /* ── CONFIG ───────────────────────────────────────────────────── */
  // IMPORTANT: Change this before deploying!
  // For production, use Supabase Auth (row-level security) instead.
  const ADMIN_PASSWORD  = 'Msc2015@irungas';
  const SESSION_KEY     = 'irg_admin_session';

  /* ── STATE ────────────────────────────────────────────────────── */
  let allSuppliers = [];
  let filtered     = [];
  let statusFilter = 'all';
  let currentId    = null;

  /* ── AUTH ─────────────────────────────────────────────────────── */
  window.adminAuth = {
    login () {
      const pass = document.getElementById('adminPass')?.value?.trim() || '';
      const err  = document.getElementById('loginErr');
      if (pass === ADMIN_PASSWORD) {
        sessionStorage.setItem(SESSION_KEY, '1');
        document.getElementById('loginGate').style.display = 'none';
        document.getElementById('adminShell').style.display = 'flex';
        admin.init();
      } else {
        if (err) err.textContent = 'Incorrect password.';
        document.getElementById('adminPass').value = '';
        document.getElementById('adminPass').focus();
      }
    },
    logout () {
      sessionStorage.removeItem(SESSION_KEY);
      location.reload();
    },
    check () {
      if (sessionStorage.getItem(SESSION_KEY) === '1') {
        document.getElementById('loginGate').style.display = 'none';
        document.getElementById('adminShell').style.display = 'flex';
        admin.init();
      }
    },
  };

  /* ── HELPERS ──────────────────────────────────────────────────── */
  const $   = id => document.getElementById(id);
  const fmt = dt => dt ? new Date(dt).toLocaleDateString('en-NG', { day:'2-digit', month:'short', year:'numeric' }) : '—';
  function initials (row) {
    return ((row.first_name?.[0] || '') + (row.last_name?.[0] || '')).toUpperCase() || '?';
  }
  function fullName (row) { return `${row.first_name || ''} ${row.last_name || ''}`.trim(); }

  function statusBadge (status) {
    const map = { pending:'pending', approved:'approved', rejected:'rejected' };
    const s = map[status] || 'pending';
    return `<span class="status-badge" data-status="${s}">${s}</span>`;
  }

  /* ── NAV TABS ─────────────────────────────────────────────────── */
  function initNav () {
    document.querySelectorAll('.adm-nav-link').forEach(link => {
      link.addEventListener('click', e => {
        e.preventDefault();
        document.querySelectorAll('.adm-nav-link').forEach(l => l.classList.remove('active'));
        document.querySelectorAll('.adm-view').forEach(v => v.classList.remove('active'));
        link.classList.add('active');
        const view = $(`view-${link.dataset.view}`);
        if (view) {
          view.classList.add('active');
          if (link.dataset.view === 'stats') admin.buildStats();
        }
      });
    });
    // Allow Enter on login
    document.getElementById('adminPass')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') adminAuth.login();
    });
  }

  /* ── LOAD DATA ─────────────────────────────────────────────────── */
  admin.loadSuppliers = async function () {
    setTableLoading(true);
    const { data, error } = await window.IRG.db.fetchAllApplications();
    if (error) {
      setTableLoading(false);
      showTableError('Failed to load suppliers: ' + error);
      return;
    }
    allSuppliers = data || [];
    admin.filter();
    updateCounts();
    setTableLoading(false);
  };

  /* ── FILTER & SEARCH ──────────────────────────────────────────── */
  admin.filter = function () {
    const q   = ($('searchInput')?.value || '').toLowerCase().trim();
    const lga = $('lgaFilter')?.value || '';

    filtered = allSuppliers.filter(s => {
      const matchStatus = statusFilter === 'all' || s.status === statusFilter;
      const matchLga    = !lga || s.lga === lga;
      const matchQ      = !q || [
        fullName(s), s.business_name, s.email, s.phone,
        s.nmdpra_number, s.lga, s.cac_number,
      ].some(f => f?.toLowerCase().includes(q));
      return matchStatus && matchLga && matchQ;
    });

    renderTable(filtered);
    $('supplierCount').textContent = `${filtered.length} supplier${filtered.length !== 1 ? 's' : ''} shown`;
  };

  admin.setStatusFilter = function (status, btn) {
    statusFilter = status;
    document.querySelectorAll('.ftab').forEach(t => t.classList.remove('active'));
    if (btn) btn.classList.add('active');
    admin.filter();
  };

  /* ── COUNTS ───────────────────────────────────────────────────── */
  function updateCounts () {
    const counts = { all: allSuppliers.length, pending: 0, approved: 0, rejected: 0 };
    allSuppliers.forEach(s => { if (counts[s.status] !== undefined) counts[s.status]++; });
    Object.entries(counts).forEach(([k, v]) => {
      const el = $(`count-${k}`);
      if (el) el.textContent = v;
    });
    const badge = $('navBadge');
    if (badge) badge.textContent = counts.pending;
  }

  /* ── TABLE ────────────────────────────────────────────────────── */
  function setTableLoading (loading) {
    const tbody = $('supplierTableBody');
    if (!tbody) return;
    if (loading) {
      tbody.innerHTML = `<tr class="adm-loading-row"><td colspan="7"><div class="adm-loading">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" class="spin-svg">
          <circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="2" stroke-dasharray="28 16" stroke-linecap="round"/>
        </svg>Loading suppliers…</div></td></tr>`;
    }
  }
  function showTableError (msg) {
    const tbody = $('supplierTableBody');
    if (tbody) tbody.innerHTML = `<tr class="empty-row"><td colspan="7" style="text-align:center;padding:48px;color:#DC2626;font-size:14px">${msg}</td></tr>`;
  }

  function renderTable (rows) {
    const tbody = $('supplierTableBody');
    if (!tbody) return;

    if (!rows.length) {
      tbody.innerHTML = `<tr class="empty-row"><td colspan="7">
        <div class="empty-state">
          <svg width="40" height="40" viewBox="0 0 40 40" fill="none"><rect x="4" y="8" width="32" height="28" rx="3" stroke="currentColor" stroke-width="1.5"/><path d="M4 16h32M14 8v8M26 8v8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          <p>No suppliers match your current filters.</p>
        </div>
      </td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(s => `
      <tr onclick="admin.openDetail('${s.id}')">
        <td>
          <div class="supplier-cell">
            <div class="supplier-avatar">${initials(s)}</div>
            <div>
              <div class="supplier-cell-name">${esc(fullName(s))}</div>
              <div class="supplier-cell-email">${esc(s.email || '')}</div>
            </div>
          </div>
        </td>
        <td>${esc(s.lga || '—')}</td>
        <td>${esc(s.nmdpra_number || '—')}</td>
        <td>${esc(s.monthly_volume || '—')}</td>
        <td>${fmt(s.created_at)}</td>
        <td>${statusBadge(s.status)}</td>
        <td><button class="table-action-btn" onclick="event.stopPropagation();admin.openDetail('${s.id}')">Review →</button></td>
      </tr>`).join('');
  }

  function esc (str) {
    return String(str)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  /* ── DETAIL DRAWER ────────────────────────────────────────────── */
  admin.openDetail = function (id) {
    const s = allSuppliers.find(x => x.id === id);
    if (!s) return;
    currentId = id;

    // Header
    $('ddName').textContent    = fullName(s);
    $('ddBusiness').textContent = s.business_name || '';
    const statusBadgeEl = $('ddStatus');
    if (statusBadgeEl) { statusBadgeEl.textContent = s.status || 'pending'; statusBadgeEl.setAttribute('data-status', s.status || 'pending'); }

    // Build body
    const cylinders = ['3kg','5kg','12_5kg','25kg','50kg'].filter(c => s[`stock_${c}`]).map(c => c.replace('_','.')).join(', ');
    const opDays = ['mon','tue','wed','thu','fri','sat','sun'].filter(d => s[`day_${d}`]).map(d => d[0].toUpperCase() + d.slice(1)).join(', ');

    $('ddBody').innerHTML = `
      <div>
        <div class="dd-section-title">Document Verification</div>
        <div class="dd-fields">
          <div>
            <div class="dd-field-label">Owner Photo</div>
            <div class="dd-field-val">${s.photo_portrait_provided ? '<span style="color:#1D7A55;font-weight:700">✓ Uploaded</span>' : '<span style="color:#D97706">Not uploaded</span>'}</div>
          </div>
          <div>
            <div class="dd-field-label">NMDPRA Licence</div>
            <div class="dd-field-val">${s.photo_nmdpra_provided ? '<span style="color:#1D7A55;font-weight:700">✓ Uploaded</span>' : '<span style="color:#D97706">Not uploaded</span>'}</div>
          </div>
          <div>
            <div class="dd-field-label">CAC Certificate</div>
            <div class="dd-field-val">${s.photo_cac_provided ? '<span style="color:#1D7A55;font-weight:700">✓ Uploaded</span>' : '<span style="color:#D97706">Not uploaded</span>'}</div>
          </div>
        </div>
      </div>
      <div>
        <div class="dd-section-title">Contact</div>
        <div class="dd-fields">
          <div><div class="dd-field-label">Email</div><div class="dd-field-val">${esc(s.email||'—')}</div></div>
          <div><div class="dd-field-label">Phone</div><div class="dd-field-val">${esc(s.phone||'—')}</div></div>
          <div><div class="dd-field-label">LGA</div><div class="dd-field-val">${esc(s.lga||'—')}</div></div>
          <div><div class="dd-field-label">Address</div><div class="dd-field-val">${esc(s.address||'—')}</div></div>
          <div><div class="dd-field-label">Experience</div><div class="dd-field-val">${esc(s.years_in_business||'—')}</div></div>
          <div><div class="dd-field-label">Applied</div><div class="dd-field-val">${fmt(s.created_at)}</div></div>
        </div>
      </div>
      <div>
        <div class="dd-section-title">Licence &amp; Compliance</div>
        <div class="dd-fields">
          <div><div class="dd-field-label">NMDPRA No.</div><div class="dd-field-val">${esc(s.nmdpra_number||'—')}</div></div>
          <div><div class="dd-field-label">Expiry</div><div class="dd-field-val">${esc(s.nmdpra_expiry||'—')}</div></div>
          <div><div class="dd-field-label">CAC No.</div><div class="dd-field-val">${esc(s.cac_number||'—')}</div></div>
          <div><div class="dd-field-label">DPR No.</div><div class="dd-field-val">${esc(s.dpr_number||'—')}</div></div>
          <div><div class="dd-field-label">TIN</div><div class="dd-field-val">${esc(s.tin_number||'—')}</div></div>
          <div><div class="dd-field-label">Certs</div><div class="dd-field-val" style="font-size:12px">${[s.cert_fire_safety&&'Fire',s.cert_env&&'Env',s.cert_weighing&&'Weighing',s.cert_trained_staff&&'Staff'].filter(Boolean).join(', ')||'None'}</div></div>
        </div>
      </div>
      <div>
        <div class="dd-section-title">Operations</div>
        <div class="dd-fields">
          <div><div class="dd-field-label">Monthly volume</div><div class="dd-field-val">${esc(s.monthly_volume||'—')}</div></div>
          <div><div class="dd-field-label">Delivery radius</div><div class="dd-field-val">${esc(s.delivery_radius_km||'—')} km</div></div>
          <div><div class="dd-field-label">Vehicles</div><div class="dd-field-val">${esc(s.delivery_vehicles||'—')}</div></div>
          <div><div class="dd-field-label">Daily capacity</div><div class="dd-field-val">${esc(s.daily_order_capacity||'—')} orders</div></div>
          <div><div class="dd-field-label">Cylinder sizes</div><div class="dd-field-val">${esc(cylinders||'—')}</div></div>
          <div><div class="dd-field-label">Hours</div><div class="dd-field-val">${esc(s.opens_at||'—')} – ${esc(s.closes_at||'—')}</div></div>
          <div style="grid-column:span 2"><div class="dd-field-label">Operating days</div><div class="dd-field-val">${esc(opDays||'—')}</div></div>
        </div>
      </div>
      <div>
        <div class="dd-section-title">Bank Details</div>
        <div class="dd-fields">
          <div><div class="dd-field-label">Bank</div><div class="dd-field-val">${esc(s.bank_name||'—')}</div></div>
          <div><div class="dd-field-label">Account name</div><div class="dd-field-val">${esc(s.bank_account_name||'—')}</div></div>
          <div><div class="dd-field-label">Account no.</div><div class="dd-field-val">${esc(s.bank_account_number||'—')}</div></div>
          <div><div class="dd-field-label">BVN (last 4)</div><div class="dd-field-val">••••${esc(s.bvn_last4||'')}</div></div>
        </div>
      </div>
      <div class="dd-note-area">
        <div class="dd-section-title">Admin notes</div>
        <textarea id="adminNoteArea" placeholder="Add internal notes about this supplier…" rows="3">${esc(s.admin_note||'')}</textarea>
      </div>`;

    // Actions
    const actEl = $('ddActions');
    let actHtml = '';
    if (s.status === 'pending') {
      actHtml = `<div class="dd-actions-row">
        <button class="btn-approve" onclick="admin.setStatus('${id}','approved')">✓ Approve</button>
        <button class="btn-reject" onclick="admin.setStatus('${id}','rejected')">✗ Reject</button>
      </div>`;
    } else {
      actHtml = `<div class="dd-actions-row">
        <button class="btn-${s.status === 'approved' ? 'reject' : 'approve'}"
          onclick="admin.setStatus('${id}','${s.status === 'approved' ? 'rejected' : 'approved'}')">
          ${s.status === 'approved' ? '✗ Reject' : '✓ Approve'}
        </button>
        <button class="btn-reset-status" onclick="admin.setStatus('${id}','pending')">Reset to pending</button>
      </div>`;
    }
    actHtml += `<div class="dd-saving" id="ddSaving">Saving…</div>`;
    actEl.innerHTML = actHtml;

    // Open
    $('detailDrawer').classList.add('open');
    $('detailOverlay').classList.add('open');
  };

  admin.closeDetail = function () {
    $('detailDrawer').classList.remove('open');
    $('detailOverlay').classList.remove('open');
    currentId = null;
  };

  admin.setStatus = async function (id, status) {
    const note = $('adminNoteArea')?.value?.trim() || '';
    const saving = $('ddSaving');
    if (saving) saving.style.display = 'block';

    const { success, error } = await window.IRG.db.updateApplicationStatus(id, status, note);
    if (saving) saving.style.display = 'none';

    if (success) {
      // Update local data
      const idx = allSuppliers.findIndex(s => s.id === id);
      if (idx >= 0) {
        allSuppliers[idx].status     = status;
        allSuppliers[idx].admin_note = note;
      }
      updateCounts();
      admin.filter();
      // Refresh drawer status badge
      const badge = $('ddStatus');
      if (badge) { badge.textContent = status; badge.setAttribute('data-status', status); }
      // Refresh action buttons
      admin.openDetail(id);
    } else {
      alert('Failed to update status: ' + (error || 'unknown error'));
    }
  };

  /* ── CSV EXPORT ───────────────────────────────────────────────── */
  admin.exportCSV = function () {
    const src = filtered.length ? filtered : allSuppliers;
    if (!src.length) { alert('No suppliers to export.'); return; }

    const cols = ['id','first_name','last_name','business_name','email','phone','lga','address',
      'nmdpra_number','nmdpra_expiry','cac_number','monthly_volume','delivery_radius_km',
      'delivery_vehicles','daily_order_capacity','bank_name','bank_account_name',
      'bank_account_number','status','admin_note','created_at'];

    const esc2 = v => `"${String(v ?? '').replace(/"/g,'""')}"`;
    const lines = [cols.join(','), ...src.map(r => cols.map(c => esc2(r[c])).join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `irungas-suppliers-${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  /* ── ANALYTICS ────────────────────────────────────────────────── */
  admin.buildStats = function () {
    const total    = allSuppliers.length;
    const pending  = allSuppliers.filter(s => s.status === 'pending').length;
    const approved = allSuppliers.filter(s => s.status === 'approved').length;
    const rejected = allSuppliers.filter(s => s.status === 'rejected').length;

    $('statsGrid').innerHTML = `
      <div class="stat-card stat-card--fire"><div class="stat-card-n">${total}</div><div class="stat-card-l">Total applications</div></div>
      <div class="stat-card stat-card--amber"><div class="stat-card-n">${pending}</div><div class="stat-card-l">Pending review</div></div>
      <div class="stat-card stat-card--green"><div class="stat-card-n">${approved}</div><div class="stat-card-l">Approved suppliers</div></div>
      <div class="stat-card stat-card--red"><div class="stat-card-n">${rejected}</div><div class="stat-card-l">Rejected</div></div>`;

    // LGA breakdown
    const lgaCounts = {};
    allSuppliers.forEach(s => { lgaCounts[s.lga] = (lgaCounts[s.lga] || 0) + 1; });
    const lgaEntries = Object.entries(lgaCounts).sort((a,b) => b[1]-a[1]).slice(0,6);
    const maxLga = lgaEntries[0]?.[1] || 1;

    // Volume breakdown
    const volCounts = {};
    allSuppliers.forEach(s => { if (s.monthly_volume) volCounts[s.monthly_volume] = (volCounts[s.monthly_volume]||0)+1; });
    const volEntries = Object.entries(volCounts).sort((a,b)=>b[1]-a[1]);
    const maxVol = volEntries[0]?.[1] || 1;

    $('statsBreakdown').innerHTML = `
      <div class="sbd-card">
        <div class="sbd-title">Applications by LGA</div>
        ${lgaEntries.map(([lga,n]) => `
          <div class="sbd-row">
            <div class="sbd-key">${esc(lga)}</div>
            <div class="sbd-bar-wrap"><div class="sbd-bar" style="width:${Math.round(n/maxLga*100)}%"></div></div>
            <div class="sbd-val">${n}</div>
          </div>`).join('') || '<p style="color:#94A3B8;font-size:14px">No data yet.</p>'}
      </div>
      <div class="sbd-card">
        <div class="sbd-title">Applications by Monthly Volume</div>
        ${volEntries.map(([vol,n]) => `
          <div class="sbd-row">
            <div class="sbd-key">${esc(vol)}</div>
            <div class="sbd-bar-wrap"><div class="sbd-bar" style="width:${Math.round(n/maxVol*100)}%;background:#1D7A55"></div></div>
            <div class="sbd-val">${n}</div>
          </div>`).join('') || '<p style="color:#94A3B8;font-size:14px">No data yet.</p>'}
      </div>`;
  };

  /* ── KEYBOARD CLOSE ───────────────────────────────────────────── */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') admin.closeDetail();
  });

  /* ── INIT ─────────────────────────────────────────────────────── */
  const admin = window.admin = {
    init () {
      admin.loadSuppliers();
      initNav();
    },
    loadSuppliers: admin.loadSuppliers || (() => {}),
    filter: admin.filter,
    setStatusFilter: admin.setStatusFilter,
    openDetail: admin.openDetail,
    closeDetail: admin.closeDetail,
    setStatus: admin.setStatus,
    exportCSV: admin.exportCSV,
    buildStats: admin.buildStats,
  };

  document.addEventListener('DOMContentLoaded', () => {
    adminAuth.check();
    initNav();
  });

})();
