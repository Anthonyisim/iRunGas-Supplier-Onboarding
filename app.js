/**
 * iRunGas — app.js
 * Supplier onboarding wizard:
 *  • 5-step form wizard with step-level validation
 *  • Per-field inline error messages
 *  • Input sanitisation (strips HTML, controls chars, normalises)
 *  • Client-side rate limiting (60s cooldown, 3/hr cap)
 *  • Supabase submission via supabase.js
 *  • Review step auto-populated from collected data
 */
;(function () {
  'use strict';

  /* ── CONFIG ───────────────────────────────────────────────────── */
  const RATE_LIMIT_KEY  = 'irg_onboard_last';
  const RATE_LIMIT_MS   = 60_000;             // 60 s between submissions
  const MAX_PER_HOUR    = 2;                  // max applications per hour
  const ATTEMPT_KEY     = 'irg_onboard_att';
  const HOUR_MS         = 3_600_000;

  /* ── STATE ────────────────────────────────────────────────────── */
  let currentStep = 1;
  const TOTAL_STEPS = 5;
  const stepData = {};                        // accumulated form data by step

  /* ── SANITISE ─────────────────────────────────────────────────── */
  function san (v) {
    if (typeof v !== 'string') return '';
    return v
      .replace(/<[^>]*>/g, '')              // strip HTML tags
      .replace(/[\u0000-\u001F\u007F]/g, '')// strip control chars
      .replace(/\s+/g, ' ')                 // collapse whitespace
      .trim().slice(0, 512);
  }
  function sanEmail (v) { return san(v).toLowerCase().replace(/\s/g, ''); }
  function sanPhone (v) { return san(v).replace(/[^0-9+\-() ]/g, '').slice(0, 20); }
  function sanNum   (v) { return san(v).replace(/[^0-9]/g, ''); }

  /* ── VALIDATION ───────────────────────────────────────────────── */
  const RE = {
    name:    /^[A-Za-zÀ-ÖØ-öø-ÿ' \-]{1,60}$/,
    email:   /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
    phone:   /^[+\d][\d\s\-()+]{6,19}$/,
    nmdpra:  /^[A-Za-z0-9\-]{4,40}$/,
    cac:     /^[A-Za-z0-9 ]{2,30}$/,
    account: /^\d{10}$/,
    bvn4:    /^\d{4}$/,
  };

  function validateField (name, val) {
    switch (name) {
      case 'first_name': case 'last_name':
        if (!val) return 'Required.';
        if (!RE.name.test(val)) return 'Letters only, 1–60 characters.';
        return '';
      case 'business_name':
        if (!val) return 'Required.';
        if (val.length < 2) return 'Enter your full business name.';
        return '';
      case 'email':
        if (!val) return 'Required.';
        if (!RE.email.test(val)) return 'Enter a valid email address.';
        return '';
      case 'phone':
        if (!val) return 'Required.';
        if (!RE.phone.test(val)) return 'Enter a valid phone number.';
        return '';
      case 'lga': case 'address': case 'years_in_business':
      case 'monthly_volume': case 'delivery_radius_km':
      case 'delivery_vehicles': case 'daily_order_capacity':
      case 'bank_name': case 'bank_account_name': case 'bank_account_number':
      case 'bvn_last4': case 'cac_number': case 'nmdpra_expiry':
        if (!val) return 'Required.';
        return '';
      case 'nmdpra_number':
        if (!val) return 'Required.';
        if (!RE.nmdpra.test(val)) return 'Enter a valid NMDPRA number (e.g. NMD-2024-1234).';
        return '';
      case 'bank_account_number':
        if (!val) return 'Required.';
        if (!RE.account.test(sanNum(val))) return 'Must be exactly 10 digits.';
        return '';
      case 'bvn_last4':
        if (!val) return 'Required.';
        if (!RE.bvn4.test(sanNum(val))) return 'Must be exactly 4 digits.';
        return '';
      default:
        return '';
    }
  }

  /* ── FIELD UI ─────────────────────────────────────────────────── */
  function $e (id) { return document.getElementById(id); }

  function showErr (fieldName, msg) {
    const el = $e('err_' + fieldName);
    if (el) el.textContent = msg;
    const input = document.querySelector(`[name="${fieldName}"]`);
    if (input && input.type !== 'checkbox') {
      input.classList.toggle('invalid', !!msg);
      input.classList.toggle('valid',   !msg && input.value.trim() !== '');
    }
  }

  function clearErr (fieldName) { showErr(fieldName, ''); }

  /* ── STEP DEFINITIONS ─────────────────────────────────────────── */
  const stepFields = {
    1: [
      { name: 'first_name',       san: san },
      { name: 'last_name',        san: san },
      { name: 'business_name',    san: san },
      { name: 'email',            san: sanEmail },
      { name: 'phone',            san: sanPhone },
      { name: 'lga',              san: san },
      { name: 'address',          san: san },
      { name: 'years_in_business',san: san },
    ],
    2: [
      { name: 'nmdpra_number',    san: san },
      { name: 'cac_number',       san: san },
      { name: 'nmdpra_expiry',    san: san },
      // optional
      { name: 'dpr_number',       san: san, optional: true },
      { name: 'tin_number',       san: san, optional: true },
    ],
    3: [
      { name: 'monthly_volume',       san: san },
      { name: 'delivery_radius_km',   san: san },
      { name: 'delivery_vehicles',    san: san },
      { name: 'daily_order_capacity', san: san },
      // checkboxes (cylinder sizes validated separately)
    ],
    4: [
      { name: 'bank_name',            san: san },
      { name: 'bank_account_name',    san: san },
      { name: 'bank_account_number',  san: sanNum },
      { name: 'bvn_last4',            san: sanNum },
    ],
  };

  function collectStep (step) {
    const panel = $e(`panel${step}`);
    if (!panel) return {};
    const data = {};

    // text / select inputs
    panel.querySelectorAll('input[name], select[name]').forEach(el => {
      if (el.type === 'checkbox') {
        data[el.name] = el.checked ? 'true' : 'false';
      } else if (el.type === 'radio') {
        if (el.checked) data[el.name] = el.value;
      } else {
        data[el.name] = el.value;
      }
    });
    return data;
  }

  function validateStep (step) {
    const data = collectStep(step);
    const defs = stepFields[step] || [];
    let valid = true;

    defs.forEach(({ name, san: s, optional }) => {
      const raw = data[name] || '';
      const val = s(raw);
      if (optional && !raw.trim()) { clearErr(name); return; }
      const err = validateField(name, val);
      showErr(name, err);
      if (err) valid = false;
    });

    // Special: step 3 — at least one cylinder size checked
    if (step === 3) {
      const sizes = ['stock_3kg','stock_5kg','stock_12_5kg','stock_25kg','stock_50kg'];
      const any = sizes.some(n => data[n] === 'true');
      const errEl = $e('err_cylinder_sizes');
      if (errEl) errEl.textContent = any ? '' : 'Select at least one cylinder size.';
      if (!any) valid = false;
    }

    return valid;
  }

  /* ── SIDEBAR SYNC ─────────────────────────────────────────────── */
  function updateSidebar () {
    for (let i = 1; i <= TOTAL_STEPS; i++) {
      const el = $e(`sideStep${i}`);
      if (!el) continue;
      el.classList.remove('active', 'done');
      if (i < currentStep) el.classList.add('done');
      else if (i === currentStep) el.classList.add('active');
    }
    // Scroll sidebar step into view on mobile
    const activeStep = $e(`sideStep${currentStep}`);
    if (activeStep) activeStep.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function showPanel (n) {
    document.querySelectorAll('.ob-step-panel').forEach(p => p.classList.remove('active'));
    const panel = $e(`panel${n}`);
    if (panel) panel.classList.add('active');
    // Scroll top of main
    const main = $e('obMain');
    if (main) main.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ── REVIEW STEP ──────────────────────────────────────────────── */
  function label (v) { return v || '<span style="color:#94A3B8">—</span>'; }

  function buildReview () {
    const d = Object.assign({}, ...Object.values(stepData));
    const container = $e('reviewContent');
    if (!container) return;

    const sizes = [];
    if (d.stock_3kg === 'true')    sizes.push('3 kg');
    if (d.stock_5kg === 'true')    sizes.push('5 kg');
    if (d.stock_12_5kg === 'true') sizes.push('12.5 kg');
    if (d.stock_25kg === 'true')   sizes.push('25 kg');
    if (d.stock_50kg === 'true')   sizes.push('50 kg');

    const days = [];
    ['mon','tue','wed','thu','fri','sat','sun'].forEach(day => {
      if (d[`day_${day}`] === 'true') days.push(day.charAt(0).toUpperCase() + day.slice(1));
    });

    const sections = [
      {
        title: 'Business information', step: 1,
        fields: [
          ['Name', label(`${d.first_name} ${d.last_name}`)],
          ['Business', label(d.business_name)],
          ['Email', label(d.email)],
          ['Phone', label(d.phone)],
          ['LGA', label(d.lga)],
          ['Address', label(d.address)],
          ['Experience', label(d.years_in_business)],
        ],
      },
      {
        title: 'Licence & compliance', step: 2,
        fields: [
          ['NMDPRA No.', label(d.nmdpra_number)],
          ['NMDPRA Expiry', label(d.nmdpra_expiry)],
          ['CAC No.', label(d.cac_number)],
          ['DPR/NUPRC', label(d.dpr_number)],
        ],
      },
      {
        title: 'Operations', step: 3,
        fields: [
          ['Monthly volume', label(d.monthly_volume)],
          ['Delivery radius', label(d.delivery_radius_km + ' km')],
          ['Vehicles', label(d.delivery_vehicles)],
          ['Daily capacity', label(d.daily_order_capacity + ' orders')],
          ['Cylinder sizes', sizes.length ? sizes.join(', ') : '<span style="color:#94A3B8">—</span>'],
          ['Operating hours', `${d.opens_at || '—'} – ${d.closes_at || '—'}`],
          ['Days', days.length ? days.join(', ') : '<span style="color:#94A3B8">—</span>'],
        ],
      },
      {
        title: 'Bank details', step: 4,
        fields: [
          ['Bank', label(d.bank_name)],
          ['Account name', label(d.bank_account_name)],
          ['Account no.', label(d.bank_account_number)],
          ['BVN (last 4)', label('••••' + (d.bvn_last4 || ''))],
        ],
      },
    ];

    container.innerHTML = sections.map(s => `
      <div class="review-section">
        <div class="rs-head">
          <span class="rs-title">${s.title}</span>
          <span class="rs-edit" onclick="wizard.goTo(${s.step})">Edit</span>
        </div>
        <div class="rs-grid">
          ${s.fields.map(([l, v]) => `
            <div>
              <div class="rs-item-label">${l}</div>
              <div class="rs-item-val">${v}</div>
            </div>`).join('')}
        </div>
      </div>`).join('');
  }

  /* ── RATE LIMITER ─────────────────────────────────────────────── */
  function checkRate () {
    const now = Date.now();
    try {
      const rl = JSON.parse(localStorage.getItem(RATE_LIMIT_KEY) || '{"t":0}');
      if (now - rl.t < RATE_LIMIT_MS) return { ok: false, wait: RATE_LIMIT_MS - (now - rl.t) };
      const at = JSON.parse(localStorage.getItem(ATTEMPT_KEY) || '{"c":0,"w":0}');
      const age = now - at.w;
      const count = age > HOUR_MS ? 0 : at.c;
      if (count >= MAX_PER_HOUR) return { ok: false, hourly: true };
    } catch {}
    return { ok: true };
  }

  function recordRate () {
    const now = Date.now();
    try {
      localStorage.setItem(RATE_LIMIT_KEY, JSON.stringify({ t: now }));
      const at = JSON.parse(localStorage.getItem(ATTEMPT_KEY) || '{"c":0,"w":0}');
      const age = now - at.w;
      const base = age > HOUR_MS ? { c: 0, w: now } : at;
      localStorage.setItem(ATTEMPT_KEY, JSON.stringify({ c: base.c + 1, w: base.w }));
    } catch {}
  }

  /* ── WIZARD API ───────────────────────────────────────────────── */
  window.wizard = {
    next () {
      if (!validateStep(currentStep)) {
        // Focus first invalid field
        const first = document.querySelector(`#panel${currentStep} .invalid, #panel${currentStep} [aria-invalid="true"]`);
        if (first) first.focus();
        return;
      }
      // Save data
      stepData[currentStep] = collectStep(currentStep);
      currentStep = Math.min(currentStep + 1, TOTAL_STEPS);
      if (currentStep === TOTAL_STEPS) buildReview();
      showPanel(currentStep);
      updateSidebar();
    },

    back () {
      if (currentStep <= 1) return;
      stepData[currentStep] = collectStep(currentStep);
      currentStep = Math.max(currentStep - 1, 1);
      showPanel(currentStep);
      updateSidebar();
    },

    goTo (step) {
      stepData[currentStep] = collectStep(currentStep);
      currentStep = step;
      showPanel(step);
      updateSidebar();
    },

    async submit () {
      // Terms checkbox
      const agreed = document.getElementById('agreed_terms');
      const agreedErr = $e('err_agreed_terms');
      if (!agreed?.checked) {
        if (agreedErr) agreedErr.textContent = 'Please accept the terms to continue.';
        return;
      } else {
        if (agreedErr) agreedErr.textContent = '';
      }

      // Rate limit
      const rate = checkRate();
      if (!rate.ok) {
        const msg = rate.hourly
          ? 'Too many applications submitted. Please wait before trying again.'
          : `Please wait ${Math.ceil(rate.wait / 1000)} seconds before resubmitting.`;
        const errEl = $e('globalErr');
        if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
        return;
      }

      // Set loading
      const btn = $e('submitBtn');
      const lbl = btn?.querySelector('.btn-submit-label');
      const arr = btn?.querySelector('.btn-arr');
      const spin = btn?.querySelector('.btn-spin');
      if (btn) btn.disabled = true;
      if (lbl) lbl.textContent = 'Submitting…';
      if (arr) arr.style.display = 'none';
      if (spin) spin.style.display = 'block';
      const errEl = $e('globalErr');
      if (errEl) errEl.style.display = 'none';

      // Collect all step data + sanitise
      stepData[5] = { agreed_terms: 'true' };
      const merged = Object.assign({}, ...Object.values(stepData));

      // Sanitise every field
      const clean = {};
      Object.entries(merged).forEach(([k, v]) => {
        if (typeof v !== 'string') { clean[k] = v; return; }
        if (k === 'email')              clean[k] = v.toLowerCase().trim().replace(/\s/g,'');
        else if (k === 'phone')         clean[k] = v.replace(/[^0-9+\-() ]/g,'').trim();
        else if (['bank_account_number','bvn_last4'].includes(k)) clean[k] = v.replace(/\D/g,'').trim();
        else                            clean[k] = v.replace(/<[^>]*>/g,'').replace(/[\u0000-\u001F\u007F]/g,'').replace(/\s+/g,' ').trim().slice(0,512);
      });

      // Attach uploaded document data (base64 dataUrls stored client-side)
      // Only metadata is sent to DB; actual files should go to Supabase Storage in production
      Object.entries(imageStore).forEach(([k, v]) => {
        clean[k + '_name'] = san(v.fileName);
        clean[k + '_mime'] = v.mimeType;
        // In production: upload v.dataUrl to Supabase Storage, store the returned URL
        // For now we store a flag indicating the file was provided
        clean[k + '_provided'] = true;
      });

      try {
        const result = await window.IRG.db.insertSupplierApplication(clean);
        if (result.success) {
          recordRate();
          // Show success panel
          showPanel('Success');
          document.querySelectorAll('.ob-step-panel').forEach(p => p.classList.remove('active'));
          $e('panelSuccess').classList.add('active');
          // Set application ID
          const idEl = $e('applicationId');
          if (idEl) idEl.textContent = result.id || 'Received';
          // Mark all steps done
          for (let i = 1; i <= 4; i++) {
            const el = $e(`sideStep${i}`);
            if (el) { el.classList.remove('active'); el.classList.add('done'); }
          }
        } else {
          if (errEl) { errEl.textContent = result.error || 'Something went wrong. Please try again.'; errEl.style.display = 'block'; }
          if (btn) btn.disabled = false;
          if (lbl) lbl.textContent = 'Submit Application';
          if (arr) arr.style.display = '';
          if (spin) spin.style.display = 'none';
        }
      } catch (err) {
        console.error('[iRunGas]', err);
        if (errEl) { errEl.textContent = 'An unexpected error occurred. Please try again.'; errEl.style.display = 'block'; }
        if (btn) btn.disabled = false;
        if (lbl) lbl.textContent = 'Submit Application';
        if (arr) arr.style.display = '';
        if (spin) spin.style.display = 'none';
      }
    },
  };

  /* ── IMAGE UPLOADS ────────────────────────────────────────────── */
  const MAX_FILE_MB = 5;
  const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const imageStore = {}; // { fieldName: { dataUrl, fileName, mimeType } }

  function initImageUploads () {
    const uploads = [
      { inputId: 'upload_portrait', previewId: 'preview_portrait', cardId: 'upload_portrait_card', name: 'photo_portrait', imagesOnly: true },
      { inputId: 'upload_nmdpra',   previewId: 'preview_nmdpra',   cardId: 'upload_nmdpra_card',   name: 'photo_nmdpra',   imagesOnly: false },
      { inputId: 'upload_cac',      previewId: 'preview_cac',      cardId: 'upload_cac_card',      name: 'photo_cac',      imagesOnly: false },
    ];

    uploads.forEach(u => {
      const input   = document.getElementById(u.inputId);
      const preview = document.getElementById(u.previewId);
      const card    = document.getElementById(u.cardId);
      if (!input || !preview || !card) return;

      // Save original placeholder HTML
      preview.setAttribute('data-placeholder', preview.innerHTML);

      // Inject remove button
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'img-remove-btn';
      removeBtn.textContent = '✕ Remove';
      card.appendChild(removeBtn);

      // Inject badge
      const badge = document.createElement('span');
      badge.className = 'img-upload-badge';
      badge.textContent = '✓ Uploaded';
      card.appendChild(badge);

      input.addEventListener('change', () => {
        const file = input.files[0];
        if (!file) return;
        const allowed = u.imagesOnly
          ? ['image/jpeg', 'image/png', 'image/webp']
          : ALLOWED_TYPES;
        const errEl = $e('err_' + u.name);
        if (!allowed.includes(file.type)) {
          if (errEl) errEl.textContent = u.imagesOnly ? 'Images only (JPEG, PNG, WebP).' : 'Accepted: JPEG, PNG, WebP, PDF.';
          input.value = ''; return;
        }
        if (file.size > MAX_FILE_MB * 1024 * 1024) {
          if (errEl) errEl.textContent = 'File too large. Max ' + MAX_FILE_MB + ' MB.';
          input.value = ''; return;
        }
        if (errEl) errEl.textContent = '';

        const reader = new FileReader();
        reader.onload = ev => {
          imageStore[u.name] = { dataUrl: ev.target.result, fileName: file.name, mimeType: file.type };
          card.classList.add('has-file');
          preview.innerHTML = '';
          if (file.type.startsWith('image/')) {
            const img = document.createElement('img');
            img.src = ev.target.result;
            img.alt = san(file.name);
            preview.appendChild(img);
            preview.classList.add('has-image');
          } else {
            preview.classList.remove('has-image');
            preview.innerHTML = '<div class="pdf-thumb">'
              + '<svg width="36" height="36" viewBox="0 0 36 36" fill="none">'
              + '<path d="M8 4h14l8 8v20H8V4z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'
              + '<path d="M22 4v8h8" stroke="currentColor" stroke-width="1.8"/>'
              + '<path d="M13 20h10M13 25h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
              + '</svg><span>' + san(file.name) + '</span></div>';
          }
        };
        reader.readAsDataURL(file);
      });

      removeBtn.addEventListener('click', () => {
        delete imageStore[u.name];
        card.classList.remove('has-file');
        preview.classList.remove('has-image');
        preview.innerHTML = preview.getAttribute('data-placeholder') || '';
        input.value = '';
      });
    });
  }

  /* ── LIVE VALIDATION HOOKS ────────────────────────────────────── */
  function initLiveValidation () {
    document.querySelectorAll('.ob-form input:not([type="checkbox"]), .ob-form select').forEach(el => {
      el.addEventListener('blur', () => {
        if (el.name && el.value.trim()) {
          const val = el.name === 'email' ? sanEmail(el.value) : san(el.value);
          const err = validateField(el.name, val);
          showErr(el.name, err);
        }
      });
      el.addEventListener('input', () => {
        if (el.classList.contains('invalid')) {
          const val = el.name === 'email' ? sanEmail(el.value) : san(el.value);
          const err = validateField(el.name, val);
          showErr(el.name, err);
        }
      });
      el.addEventListener('change', () => {
        if (el.tagName === 'SELECT' && el.value) clearErr(el.name);
      });
    });
  }

  /* ── INIT ─────────────────────────────────────────────────────── */
  document.addEventListener('DOMContentLoaded', () => {
    updateSidebar();
    initLiveValidation();
    initImageUploads();
    initForms();

    // Allow Enter to advance steps (but not submit)
    document.addEventListener('keydown', e => {
      if (e.key === 'Enter' && currentStep < TOTAL_STEPS && e.target.tagName !== 'TEXTAREA') {
        e.preventDefault();
        wizard.next();
      }
    });
  });

})();
