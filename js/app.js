/* HeavyCare – UI, routing, auth and all modules (vanilla JS) */
(function () {
  'use strict';

  const DB = window.HCDB;
  const CALC = window.HCCalc;
  const SESSION_KEY = 'heavycare.session';

  /* ---------- constants ---------- */
  const VEH_TYPES = ['Truck', 'Bus', 'Lorry', 'Trailer'];
  const VEH_STATUS = ['Active', 'In Workshop', 'Out of Service'];
  const JOB_STATUS = ['Created', 'In Progress', 'Waiting Parts', 'Completed', 'Delivered'];
  const PRIORITY = ['Low', 'Medium', 'High', 'Critical'];
  const SKILLS = ['Engine', 'Transmission', 'Brakes', 'Electrical', 'Body & Trailer', 'Tyres', 'General'];
  const CHECK_ITEMS = [['brakes', 'Brakes'], ['tyres', 'Tyres'], ['lights', 'Lights'], ['engineOil', 'Engine oil'], ['coolant', 'Coolant'], ['battery', 'Battery']];
  const PART_CAT = ['Filters', 'Brakes', 'Electrical', 'Lubricants', 'Cooling', 'Transmission', 'Body', 'Consumables'];
  const UNITS = ['Nos', 'Set', 'Litre', 'Kg', 'Metre'];
  const REG_PATTERN = '[A-Za-z]{2}[ -]?[0-9]{1,2}[ -]?[A-Za-z]{1,3}[ -]?[0-9]{1,4}';
  const PHONE_PATTERN = '[0-9+ -]{7,15}';
  const GSTIN_PATTERN = '[0-9A-Z]{15}';
  const CLOSED_JOB = ['Completed', 'Delivered'];

  /* ---------- helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => DB.today();
  const nowIso = () => new Date().toISOString();
  const num = n => Number(n || 0).toLocaleString('en-IN');
  const money = n => (DB.settings().currency || '₹') + CALC.round2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtDate = d => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const truncate = (s, n) => (String(s || '').length > n ? String(s).slice(0, n - 1) + '…' : String(s || ''));
  const strOpts = arr => arr.map(x => [x, x]);
  const icons = () => { if (window.lucide) window.lucide.createIcons(); };
  const TONE = {
    Open: 'warning', Assigned: 'info', Closed: 'success', Created: 'secondary', 'In Progress': 'primary',
    'Waiting Parts': 'warning', Completed: 'success', Delivered: 'dark', Available: 'success', Busy: 'warning',
    Off: 'secondary', Pass: 'success', Fail: 'danger', OK: 'success', 'Due Soon': 'warning', Overdue: 'danger',
    Shortage: 'danger', Reorder: 'warning', Paid: 'success', Unpaid: 'danger', Active: 'success',
    'In Workshop': 'primary', 'Out of Service': 'danger', Low: 'secondary', Medium: 'info', High: 'warning',
    Critical: 'danger', Defect: 'danger', IN: 'success', OUT: 'danger', ADJ: 'info'
  };
  const badge = s => `<span class="badge text-bg-${TONE[s] || 'secondary'}">${esc(s)}</span>`;
  const sumBy = (arr, fn) => CALC.round2(arr.reduce((s, x) => s + fn(x), 0));

  /* lookups */
  const vOf = id => DB.get('vehicles', id);
  const vReg = id => vOf(id)?.regNo || '—';
  const custName = id => DB.get('customers', id)?.name || '—';
  const custOfVehicle = vid => custName(vOf(vid)?.customerId);
  const mechName = id => DB.get('mechanics', id)?.name || 'Unassigned';
  const pmOf = s => CALC.pmStatus(s, vOf(s.vehicleId)?.odometer, today());
  const inspResult = r => (defectsOf(r).length ? 'Fail' : 'Pass');
  const defectsOf = r => CHECK_ITEMS.filter(([k]) => r[k] === 'Defect').map(([, l]) => l);
  const jobTotals = job => {
    const labour = CALC.round2((Number(job.labourHours) || 0) * (Number(job.labourRate) || 0));
    const parts = CALC.partsTotal(job.parts);
    return { labour, parts, subtotal: CALC.round2(labour + parts) };
  };
  const stockLow = p => (Number(p.stockQty) || 0) <= (Number(p.reorderLevel) || 0);
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

  /** Returns an error message if another collection still references this id; otherwise null. */
  function usedBy(col, field, id, label) {
    const n = DB.list(col).filter(r => r[field] === id).length;
    return n ? `This record is linked to ${n} ${label} and cannot be deleted.` : null;
  }

  /* ---------- toasts & printing ---------- */
  function toast(msg, type = 'success') {
    const el = document.createElement('div');
    el.className = `toast align-items-center text-bg-${type} border-0 show`;
    el.setAttribute('role', 'alert');
    el.innerHTML = `<div class="d-flex"><div class="toast-body">${esc(msg)}</div><button type="button" class="btn-close btn-close-white me-2 m-auto"></button></div>`;
    el.querySelector('button').onclick = () => el.remove();
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function printHTML(title, html) {
    $('#printArea').innerHTML = `<div class="print-head"><h2>${esc(title)}</h2><div class="small">${esc(DB.settings().workshopName)} · Printed ${fmtDate(today())}</div></div>${html}`;
    window.print();
  }

  /* ---------- form engine ---------- */
  function fieldHTML(f, val) {
    const v = val ?? f.default ?? '';
    const req = f.required ? ' required' : '';
    const label = `<label class="form-label fw-semibold small" for="f_${f.name}">${esc(f.label)}${f.required ? ' <span class="text-danger">*</span>' : ''}</label>`;
    let ctl;
    if (f.type === 'select') {
      const opts = (typeof f.options === 'function' ? f.options() : f.options) || [];
      ctl = `<select class="form-select" id="f_${f.name}" name="${f.name}"${req}><option value="">Select…</option>${opts
        .map(o => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}"${String(ov) === String(v) ? ' selected' : ''}>${esc(ol)}</option>`; })
        .join('')}</select>`;
    } else if (f.type === 'textarea') {
      ctl = `<textarea class="form-control" id="f_${f.name}" name="${f.name}" rows="3"${req}>${esc(v)}</textarea>`;
    } else {
      const attrs = [
        f.min !== undefined ? `min="${f.min}"` : '', f.max !== undefined ? `max="${f.max}"` : '',
        f.step ? `step="${f.step}"` : '', f.pattern ? `pattern="${esc(f.pattern)}"` : '',
        f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''
      ].join(' ');
      ctl = `<input class="form-control" id="f_${f.name}" name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}"${req} ${attrs}>`;
    }
    return `<div class="${f.full ? 'col-12' : 'col-md-6'}">${label}${ctl}<div class="invalid-feedback">${esc(f.label)} is invalid.</div></div>`;
  }

  /** Reads and validates a form against field definitions. Numbers come back as numbers. */
  function collect(form, fields) {
    const data = {};
    const errors = [];
    fields.forEach(f => {
      const el = form.elements[f.name];
      const raw = el ? String(el.value).trim() : '';
      let err = '';
      if (f.required && !raw) err = `${f.label} is required.`;
      else if (raw && f.type === 'number') {
        const n = Number(raw);
        if (Number.isNaN(n)) err = `${f.label} must be a number.`;
        else if (f.min !== undefined && n < f.min) err = `${f.label} must be at least ${f.min}.`;
        else if (f.max !== undefined && n > f.max) err = `${f.label} must be at most ${f.max}.`;
      } else if (raw && f.pattern && !new RegExp(`^(?:${f.pattern})$`).test(raw)) {
        err = f.error || `Enter a valid ${f.label.toLowerCase()}.`;
      }
      if (!err && raw && f.validate) err = f.validate(raw) || '';
      data[f.name] = f.type === 'number' ? (raw === '' ? 0 : Number(raw)) : raw;
      if (el) {
        el.classList.toggle('is-invalid', !!err);
        const fb = el.parentElement.querySelector('.invalid-feedback');
        if (fb) fb.textContent = err || `${f.label} is invalid.`;
      }
      if (err) errors.push(err);
    });
    return { data, errors };
  }

  function showAlert(box, msg) { box.textContent = msg; box.classList.remove('d-none'); }

  /** Shared modal form. onSave(data) may throw an Error to show a business-rule message. */
  function openForm({ title, fields, values = {}, submitLabel = 'Save', onSave }) {
    $('#formTitle').textContent = title;
    $('#formSubmit').textContent = submitLabel;
    const box = $('#formAlert');
    box.classList.add('d-none');
    $('#formFields').innerHTML = fields.map(f => fieldHTML(f, values[f.name])).join('');
    const form = $('#formEl');
    form.onsubmit = e => {
      e.preventDefault();
      const { data, errors } = collect(form, fields);
      if (errors.length) return showAlert(box, errors.join(' '));
      try {
        onSave(data);
        bootstrap.Modal.getOrCreateInstance($('#formModal')).hide();
      } catch (err) {
        showAlert(box, err.message);
      }
    };
    bootstrap.Modal.getOrCreateInstance($('#formModal')).show();
    setTimeout(() => { const first = form.querySelector('input:not([type=hidden]),select,textarea'); if (first) first.focus(); }, 250);
  }

  /* ---------- generic CRUD engine ---------- */
  function crudView(cfg) {
    return function (host) {
      const fieldsFor = row => (typeof cfg.fields === 'function' ? cfg.fields(row) : cfg.fields);
      const filters = cfg.filters || [];
      const optionsOf = f => (typeof f.options === 'function' ? f.options() : f.options).map(o => (Array.isArray(o) ? o : [o, o]));

      host.innerHTML = `
        <div class="page-head">
          <div><h1 class="page-title">${esc(cfg.title)}</h1><p class="page-sub">${esc(cfg.subtitle || '')}</p></div>
          <div class="page-actions">${cfg.noAdd ? '' : `<button class="btn btn-navy" data-act="add"><i data-lucide="plus"></i> ${esc(cfg.addLabel || 'Add new')}</button>`}</div>
        </div>
        ${cfg.banner ? cfg.banner() : ''}
        <div class="card panel"><div class="card-body">
          <div class="row g-2 mb-3 align-items-center">
            <div class="col-lg-4"><div class="input-group"><span class="input-group-text"><i data-lucide="search"></i></span>
              <input class="form-control" id="crudSearch" type="search" placeholder="Search ${esc(cfg.title.toLowerCase())}…"></div></div>
            ${filters.map(f => `<div class="col-6 col-lg-2"><select class="form-select" data-filter="${f.key}">
              <option value="">All ${esc(f.label)}</option>${optionsOf(f).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></div>`).join('')}
            <div class="col ms-auto text-lg-end small text-muted" id="crudCount"></div>
          </div>
          <div class="table-responsive"><table class="table table-hover align-middle data-table">
            <thead><tr>${cfg.columns.map(c => `<th>${esc(c.label)}</th>`).join('')}<th class="text-end">Actions</th></tr></thead>
            <tbody id="crudRows"></tbody>
          </table></div>
        </div></div>`;

      const filterVals = () => Object.fromEntries([...host.querySelectorAll('[data-filter]')].map(s => [s.dataset.filter, s.value]));

      function draw() {
        const tbody = $('#crudRows', host);
        if (!tbody) return;
        const fv = filterVals();
        const term = $('#crudSearch', host).value.trim().toLowerCase();
        const rows = DB.list(cfg.col).filter(r => {
          for (const f of filters) {
            const val = fv[f.key];
            if (val && !(f.match ? f.match(r, val) : String(r[f.key]) === val)) return false;
          }
          if (!term) return true;
          const text = (cfg.searchText ? cfg.searchText(r) : Object.values(r).filter(x => typeof x === 'string' || typeof x === 'number').join(' ')).toLowerCase();
          return text.includes(term);
        });
        $('#crudCount', host).textContent = `${rows.length} record(s)`;
        tbody.innerHTML = rows.length
          ? rows.map(r => `<tr>
              ${cfg.columns.map(c => `<td>${c.render ? c.render(r) : esc(r[c.key] ?? '')}</td>`).join('')}
              <td class="text-end text-nowrap">
                ${(cfg.rowActions || []).map(a => {
                  if (a.when && !a.when(r)) return '';
                  return a.href
                    ? `<a class="btn btn-sm btn-outline-navy" href="${esc(a.href(r))}" title="${esc(a.label)}"><i data-lucide="${a.icon}"></i></a> `
                    : `<button class="btn btn-sm ${a.cls || 'btn-outline-navy'}" data-row="${a.key}" data-id="${esc(r.id)}" title="${esc(a.label)}"><i data-lucide="${a.icon}"></i></button> `;
                }).join('')}
                <button class="btn btn-sm btn-outline-navy" data-act="edit" data-id="${esc(r.id)}" title="Edit"><i data-lucide="pencil"></i></button>
                <button class="btn btn-sm btn-outline-danger" data-act="del" data-id="${esc(r.id)}" title="Delete"><i data-lucide="trash-2"></i></button>
              </td></tr>`).join('')
          : `<tr><td colspan="${cfg.columns.length + 1}" class="text-center text-muted py-4">No records match your search.</td></tr>`;
        icons();
      }

      function saveRecord(existing, payload) {
        if (cfg.beforeSave) cfg.beforeSave(payload, existing);
        const rec = existing
          ? DB.update(cfg.col, existing.id, payload)
          : DB.insert(cfg.col, payload);
        if (cfg.afterSave) cfg.afterSave(rec, existing);
        toast(`${cfg.singular || 'Record'} ${existing ? 'updated' : 'saved'} (${rec.id})`);
        draw();
      }

      function openEdit(row) {
        openForm({
          title: `Edit ${cfg.singular || 'record'} ${row.id}`,
          fields: fieldsFor(row), values: row,
          onSave: data => saveRecord(row, data)
        });
      }

      function openAdd() {
        openForm({
          title: `Add ${cfg.singular || 'record'}`,
          fields: fieldsFor(null), submitLabel: 'Save',
          onSave: data => saveRecord(null, data)
        });
      }

      function remove(row) {
        if (!confirm(`Delete ${row.id}? This cannot be undone.`)) return;
        const msg = cfg.guard ? cfg.guard(row) : null;
        if (msg) return toast(msg, 'danger');
        DB.remove(cfg.col, row.id);
        toast(`${row.id} deleted`, 'secondary');
        draw();
      }

      host.onclick = e => {
        const btn = e.target.closest('[data-act],[data-row]');
        if (!btn) return;
        if (btn.dataset.act === 'add') return openAdd();
        const row = DB.get(cfg.col, btn.dataset.id);
        if (!row) return;
        if (btn.dataset.act === 'edit') return openEdit(row);
        if (btn.dataset.act === 'del') return remove(row);
        const a = (cfg.rowActions || []).find(x => x.key === btn.dataset.row);
        if (a && a.handler) { a.handler(row); draw(); }
      };
      host.oninput = e => { if (e.target.id === 'crudSearch') draw(); };
      host.onchange = e => { if (e.target.dataset && e.target.dataset.filter !== undefined) draw(); };
      draw();
      icons();
    };
  }

  /* ---------- CRUD configurations for master & transaction data ---------- */
  const optsVehicles = () => DB.list('vehicles').map(v => [v.id, `${v.regNo} · ${v.make} ${v.model}`]);
  const optsCustomers = () => DB.list('customers').map(c => [c.id, c.name]);
  const optsMechanics = () => DB.list('mechanics').map(m => [m.id, `${m.name} (${m.skill})`]);

  const CRUD = {
    vehicles: {
      title: 'Vehicle Management', singular: 'Vehicle', col: 'vehicles', addLabel: 'Add vehicle',
      subtitle: 'Trucks, buses, lorries and trailers registered with the workshop',
      filters: [{ key: 'type', label: 'types', options: strOpts(VEH_TYPES) }, { key: 'status', label: 'statuses', options: strOpts(VEH_STATUS) }],
      searchText: r => [r.id, r.regNo, r.make, r.model, r.type, custName(r.customerId)].join(' '),
      columns: [
        { label: 'ID', key: 'id' },
        { label: 'Reg. No.', render: r => `<strong>${esc(r.regNo)}</strong>` },
        { label: 'Type', key: 'type' },
        { label: 'Make / model', render: r => esc(`${r.make} ${r.model}`) },
        { label: 'Year', key: 'year' },
        { label: 'Odometer', render: r => `${num(r.odometer)} km` },
        { label: 'Owner', render: r => esc(custName(r.customerId)) },
        { label: 'Status', render: r => badge(r.status) }
      ],
      fields: () => [
        { name: 'regNo', label: 'Registration no.', required: true, placeholder: 'TN 01 AB 1234', pattern: REG_PATTERN, error: 'Use a format like TN 01 AB 1234.' },
        { name: 'type', label: 'Vehicle type', type: 'select', required: true, options: strOpts(VEH_TYPES) },
        { name: 'make', label: 'Make', required: true },
        { name: 'model', label: 'Model', required: true },
        { name: 'year', label: 'Model year', type: 'number', required: true, min: 1980, max: 2100, default: 2020 },
        { name: 'odometer', label: 'Odometer (km)', type: 'number', required: true, min: 0, default: 0 },
        { name: 'customerId', label: 'Owner / customer', type: 'select', required: true, options: optsCustomers },
        { name: 'status', label: 'Status', type: 'select', options: strOpts(VEH_STATUS), default: 'Active' }
      ],
      beforeSave: (p, existing) => {
        p.regNo = p.regNo.toUpperCase().replace(/[\s-]+/g, ' ').trim();
        if (DB.list('vehicles').some(v => v.regNo === p.regNo && (!existing || v.id !== existing.id))) {
          throw new Error('This registration number is already registered.');
        }
        if (existing && p.odometer < existing.odometer) {
          throw new Error(`Odometer cannot go backwards (last reading ${num(existing.odometer)} km).`);
        }
      },
      guard: r => ['jobs', 'complaints', 'inspections', 'pm'].map(c => usedBy(c, 'vehicleId', r.id, 'service records')).find(Boolean) || null
    },

    customers: {
      title: 'Customer Management', singular: 'Customer', col: 'customers', addLabel: 'Add customer',
      subtitle: 'Fleet owners and transport companies',
      searchText: r => [r.id, r.name, r.phone, r.email, r.gstin].join(' '),
      columns: [
        { label: 'ID', key: 'id' },
        { label: 'Customer', render: r => `<strong>${esc(r.name)}</strong>` },
        { label: 'Phone', key: 'phone' },
        { label: 'Email', key: 'email' },
        { label: 'Vehicles', render: r => DB.list('vehicles').filter(v => v.customerId === r.id).length },
        { label: 'GSTIN', key: 'gstin' }
      ],
      fields: () => [
        { name: 'name', label: 'Customer / company name', required: true },
        { name: 'phone', label: 'Phone', required: true, pattern: PHONE_PATTERN, error: 'Enter a valid phone number.' },
        { name: 'email', label: 'Email', type: 'email', validate: v => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'Enter a valid email address.') },
        { name: 'gstin', label: 'GSTIN (optional)', pattern: GSTIN_PATTERN, error: 'GSTIN must be 15 characters (A–Z, 0–9).' },
        { name: 'address', label: 'Address (used for Waze navigation)', type: 'textarea', full: true }
      ],
      rowActions: [{ key: 'nav', label: 'Navigate with Waze', icon: 'navigation', href: r => `#/waze?to=${encodeURIComponent(r.address || r.name)}` }],
      guard: r => usedBy('vehicles', 'customerId', r.id, 'vehicles')
    },

    complaints: {
      title: 'Complaint Reporting', singular: 'Complaint', col: 'complaints', addLabel: 'Report complaint',
      subtitle: 'Driver and customer complaints — convert them into job cards',
      filters: [{ key: 'status', label: 'statuses', options: strOpts(['Open', 'Assigned', 'Closed']) }, { key: 'priority', label: 'priorities', options: strOpts(PRIORITY) }],
      searchText: r => [r.id, vReg(r.vehicleId), r.description].join(' '),
      columns: [
        { label: 'ID', key: 'id' },
        { label: 'Date', render: r => fmtDate(r.date) },
        { label: 'Vehicle', render: r => `<strong>${esc(vReg(r.vehicleId))}</strong>` },
        { label: 'Customer', render: r => esc(custOfVehicle(r.vehicleId)) },
        { label: 'Priority', render: r => badge(r.priority) },
        { label: 'Complaint', render: r => esc(truncate(r.description, 60)) },
        { label: 'Status', render: r => badge(r.status) },
        { label: 'Job card', render: r => (r.jobId ? `<a href="#/jobs/${esc(r.jobId)}">${esc(r.jobId)}</a>` : '<span class="text-muted">—</span>') }
      ],
      fields: () => [
        { name: 'vehicleId', label: 'Vehicle', type: 'select', required: true, options: optsVehicles },
        { name: 'date', label: 'Date reported', type: 'date', required: true, default: today() },
        { name: 'priority', label: 'Priority', type: 'select', options: strOpts(PRIORITY), default: 'Medium' },
        { name: 'status', label: 'Status', type: 'select', options: strOpts(['Open', 'Assigned', 'Closed']), default: 'Open' },
        { name: 'description', label: 'Complaint details', type: 'textarea', required: true, full: true }
      ],
      beforeSave: p => { p.customerId = vOf(p.vehicleId)?.customerId || ''; p.jobId = p.jobId || ''; },
      rowActions: [{
        key: 'job', label: 'Create job card', icon: 'wrench', cls: 'btn-outline-success', when: r => !r.jobId,
        handler: r => {
          const job = DB.insert('jobs', {
            vehicleId: r.vehicleId, mechanicId: '', openedOn: today(), description: `Complaint ${r.id}: ${r.description}`,
            status: 'Created', labourHours: 0, labourRate: DB.settings().labourRate, parts: [],
            timeline: [{ status: 'Created', at: nowIso(), note: `Opened from ${r.id}` }]
          });
          DB.update('complaints', r.id, { jobId: job.id, status: 'Assigned' });
          toast(`Job card ${job.id} created`);
          location.hash = `#/jobs/${job.id}`;
        }
      }]
    },

    inspections: {
      title: 'Vehicle Inspection', singular: 'Inspection', col: 'inspections', addLabel: 'New inspection',
      subtitle: 'Checklist inspections — any defect automatically fails the inspection',
      filters: [{ key: 'result', label: 'results', match: (r, v) => inspResult(r) === v, options: strOpts(['Pass', 'Fail']) }],
      searchText: r => [r.id, vReg(r.vehicleId), r.notes].join(' '),
      columns: [
        { label: 'ID', key: 'id' },
        { label: 'Date', render: r => fmtDate(r.date) },
        { label: 'Vehicle', render: r => `<strong>${esc(vReg(r.vehicleId))}</strong>` },
        { label: 'Odometer', render: r => `${num(r.odometer)} km` },
        { label: 'Defects', render: r => (defectsOf(r).length ? esc(defectsOf(r).join(', ')) : '<span class="text-muted">None</span>') },
        { label: 'Result', render: r => badge(inspResult(r)) }
      ],
      fields: () => [
        { name: 'vehicleId', label: 'Vehicle', type: 'select', required: true, options: optsVehicles },
        { name: 'date', label: 'Inspection date', type: 'date', required: true, default: today() },
        { name: 'odometer', label: 'Odometer (km)', type: 'number', required: true, min: 0, default: 0 },
        ...CHECK_ITEMS.map(([k, l]) => ({ name: k, label: l, type: 'select', options: strOpts(['OK', 'Defect']), default: 'OK' })),
        { name: 'notes', label: 'Inspector notes', type: 'textarea', full: true }
      ],
      beforeSave: p => { if (!vOf(p.vehicleId)) throw new Error('Select a valid vehicle.'); },
      afterSave: rec => {
        const v = vOf(rec.vehicleId);
        if (v && rec.odometer > v.odometer) DB.update('vehicles', v.id, { odometer: rec.odometer });
      }
    },

    mechanics: {
      title: 'Mechanic Management', singular: 'Mechanic', col: 'mechanics', addLabel: 'Add mechanic',
      subtitle: 'Workshop technicians, skills and availability',
      filters: [{ key: 'skill', label: 'skills', options: strOpts(SKILLS) }, { key: 'status', label: 'availability', options: strOpts(['Available', 'Busy', 'Off']) }],
      columns: [
        { label: 'ID', key: 'id' },
        { label: 'Name', render: r => `<strong>${esc(r.name)}</strong>` },
        { label: 'Skill', key: 'skill' },
        { label: 'Phone', key: 'phone' },
        { label: 'Open job cards', render: r => DB.list('jobs').filter(j => j.mechanicId === r.id && !CLOSED_JOB.includes(j.status)).length },
        { label: 'Availability', render: r => badge(r.status) }
      ],
      fields: () => [
        { name: 'name', label: 'Full name', required: true },
        { name: 'skill', label: 'Skill', type: 'select', required: true, options: strOpts(SKILLS) },
        { name: 'phone', label: 'Phone', required: true, pattern: PHONE_PATTERN, error: 'Enter a valid phone number.' },
        { name: 'status', label: 'Availability', type: 'select', options: strOpts(['Available', 'Busy', 'Off']), default: 'Available' }
      ],
      guard: r => usedBy('jobs', 'mechanicId', r.id, 'job cards')
    },

    jobs: {
      title: 'Job Cards', singular: 'Job card', col: 'jobs', addLabel: 'New job card',
      subtitle: 'Repair and service orders. Open a card to issue parts and track progress.',
      filters: [{ key: 'status', label: 'statuses', options: strOpts(JOB_STATUS) }],
      searchText: r => [r.id, vReg(r.vehicleId), mechName(r.mechanicId), r.description].join(' '),
      columns: [
        { label: 'Job ID', render: r => `<a href="#/jobs/${esc(r.id)}" class="fw-semibold">${esc(r.id)}</a>` },
        { label: 'Vehicle', render: r => esc(vReg(r.vehicleId)) },
        { label: 'Mechanic', render: r => esc(mechName(r.mechanicId)) },
        { label: 'Opened', render: r => fmtDate(r.openedOn) },
        { label: 'Work', render: r => esc(truncate(r.description, 45)) },
        { label: 'Value (ex GST)', render: r => money(jobTotals(r).subtotal) },
        { label: 'Status', render: r => badge(r.status) }
      ],
      fields: () => [
        { name: 'vehicleId', label: 'Vehicle', type: 'select', required: true, options: optsVehicles },
        { name: 'mechanicId', label: 'Assigned mechanic', type: 'select', options: optsMechanics },
        { name: 'openedOn', label: 'Opened on', type: 'date', required: true, default: today() },
        { name: 'labourHours', label: 'Labour hours (estimate)', type: 'number', min: 0, step: '0.5', default: 0 },
        { name: 'labourRate', label: 'Labour rate per hour', type: 'number', min: 0, default: DB.settings().labourRate },
        { name: 'description', label: 'Work description', type: 'textarea', required: true, full: true }
      ],
      beforeSave: (p, existing) => {
        if (existing && CLOSED_JOB.includes(existing.status)) throw new Error('Completed job cards are locked.');
        if (!existing) {
          p.status = 'Created';
          p.parts = [];
          p.timeline = [{ status: 'Created', at: nowIso(), note: 'Job card opened' }];
        }
      },
      rowActions: [{ key: 'open', label: 'Open job card', icon: 'eye', href: r => `#/jobs/${r.id}` }],
      guard: r => {
        if (CLOSED_JOB.includes(r.status)) return 'Completed job cards cannot be deleted.';
        return usedBy('invoices', 'jobId', r.id, 'invoices');
      }
    },

    pm: {
      title: 'Preventive Maintenance', singular: 'Maintenance schedule', col: 'pm', addLabel: 'New schedule',
      subtitle: 'Kilometre and calendar based service plans with automatic due alerts',
      banner: () => {
        const due = DB.list('pm').map(pmOf).filter(x => x.status !== 'OK').length;
        return due
          ? `<div class="alert alert-warning d-flex align-items-center gap-2"><i data-lucide="bell-ring"></i><span><strong>${due}</strong> schedule(s) are due or overdue. Mark them serviced once the work is done.</span></div>`
          : `<div class="alert alert-success d-flex align-items-center gap-2"><i data-lucide="check-circle"></i><span>All maintenance schedules are on track.</span></div>`;
      },
      filters: [{ key: 'status', label: 'alert status', match: (r, v) => pmOf(r).status === v, options: strOpts(['OK', 'Due Soon', 'Overdue']) }],
      searchText: r => [r.id, vReg(r.vehicleId), r.task].join(' '),
      columns: [
        { label: 'ID', key: 'id' },
        { label: 'Vehicle', render: r => `<strong>${esc(vReg(r.vehicleId))}</strong>` },
        { label: 'Task', key: 'task' },
        { label: 'Current odometer', render: r => `${num(vOf(r.vehicleId)?.odometer)} km` },
        { label: 'Next due (km)', render: r => (pmOf(r).nextKm !== null ? `${num(pmOf(r).nextKm)} km` : '—') },
        { label: 'Next due (date)', render: r => fmtDate(pmOf(r).nextDate) },
        { label: 'Status', render: r => badge(pmOf(r).status) }
      ],
      fields: () => [
        { name: 'vehicleId', label: 'Vehicle', type: 'select', required: true, options: optsVehicles },
        { name: 'task', label: 'Maintenance task', required: true, placeholder: 'e.g. Engine oil & filter service' },
        { name: 'intervalKm', label: 'Interval (km)', type: 'number', min: 0, default: 0 },
        { name: 'intervalDays', label: 'Interval (days)', type: 'number', min: 0, default: 0 },
        { name: 'lastServiceKm', label: 'Last serviced at (km)', type: 'number', min: 0, default: 0 },
        { name: 'lastServiceDate', label: 'Last serviced on', type: 'date', default: today() }
      ],
      beforeSave: p => {
        if (!p.intervalKm && !p.intervalDays) throw new Error('Set a kilometre interval, a day interval, or both.');
        if (!vOf(p.vehicleId)) throw new Error('Select a valid vehicle.');
        p.history = p.history || [];
      },
      rowActions: [{
        key: 'service', label: 'Mark as serviced', icon: 'check', cls: 'btn-outline-success',
        handler: s => {
          const v = vOf(s.vehicleId);
          if (!v) return toast('Vehicle not found', 'danger');
          DB.update('pm', s.id, {
            lastServiceKm: v.odometer, lastServiceDate: today(),
            history: [...(s.history || []), { date: today(), km: v.odometer, task: s.task }]
          });
          toast(`${s.task} recorded for ${v.regNo} at ${num(v.odometer)} km`);
        }
      }]
    },

    parts: {
      title: 'Spare Parts Inventory', singular: 'Spare part', col: 'parts', addLabel: 'New part',
      subtitle: 'Stock master with reorder levels. Stock moves are recorded automatically from job cards.',
      filters: [
        { key: 'category', label: 'categories', options: strOpts(PART_CAT) },
        { key: 'stock', label: 'stock', match: (r, v) => (v === 'Low' ? stockLow(r) : !stockLow(r)), options: [['Low', 'At / below reorder level'], ['OK', 'Above reorder level']] }
      ],
      searchText: r => [r.code, r.name, r.category, r.supplier].join(' '),
      columns: [
        { label: 'Code', render: r => `<strong>${esc(r.code)}</strong>` },
        { label: 'Part', render: r => esc(r.name) },
        { label: 'Category', key: 'category' },
        { label: 'Stock', render: r => `${num(r.stockQty)} ${esc(r.unit)}` },
        { label: 'Reorder level', render: r => num(r.reorderLevel) },
        { label: 'Unit cost', render: r => money(r.unitCost) },
        { label: 'Sell price', render: r => money(r.sellPrice) },
        { label: 'Stock state', render: r => (stockLow(r) ? badge('Reorder') : badge('OK')) }
      ],
      fields: row => [
        { name: 'code', label: 'Part code', required: true, validate: v => (DB.list('parts').some(p => p.code === v.toUpperCase() && (!row || p.id !== row.id)) ? 'This part code already exists.' : '') },
        { name: 'name', label: 'Part name', required: true, full: true },
        { name: 'category', label: 'Category', type: 'select', options: strOpts(PART_CAT), default: 'Consumables' },
        { name: 'unit', label: 'Unit of measure', type: 'select', options: strOpts(UNITS), default: 'Nos' },
        { name: 'reorderLevel', label: 'Reorder level', type: 'number', min: 0, default: 5 },
        { name: 'leadTimeDays', label: 'Supplier lead time (days)', type: 'number', min: 0, default: 3 },
        { name: 'unitCost', label: 'Unit cost (purchase)', type: 'number', min: 0, default: 0 },
        { name: 'sellPrice', label: 'Sell price (to customer)', type: 'number', min: 0, default: 0 },
        { name: 'supplier', label: 'Supplier', full: true },
        ...(row ? [] : [{ name: 'stockQty', label: 'Opening stock', type: 'number', min: 0, default: 0 }])
      ],
      beforeSave: (p, existing) => {
        p.code = p.code.toUpperCase();
        if (!existing) p.stockQty = Number(p.stockQty) || 0;
      },
      afterSave: (rec, existing) => {
        if (!existing && rec.stockQty > 0) {
          DB.insert('movements', { partId: rec.id, partCode: rec.code, type: 'IN', qty: rec.stockQty, date: today(), ref: 'OPENING', note: 'Opening stock' });
        }
      },
      rowActions: [{ key: 'move', label: 'Stock in / out', icon: 'arrow-left-right', handler: p => openStockMove(p) }],
      guard: p => {
        const used = DB.list('jobs').some(j => (j.parts || []).some(l => l.partId === p.id));
        return used ? 'This part is used on job cards and cannot be deleted.' : null;
      }
    }
  };

  function openStockMove(p) {
    openForm({
      title: `Stock movement · ${p.code} (on hand ${num(p.stockQty)} ${p.unit})`,
      submitLabel: 'Post movement',
      fields: [
        { name: 'type', label: 'Movement type', type: 'select', required: true, options: [['IN', 'Receive stock (IN)'], ['OUT', 'Issue / consume (OUT)']], default: 'IN' },
        { name: 'qty', label: 'Quantity', type: 'number', required: true, min: 1, step: '1', default: 1 },
        { name: 'ref', label: 'Reference (PO / GRN / reason)', default: '' },
        { name: 'note', label: 'Note', type: 'textarea', full: true }
      ],
      onSave: d => {
        const qty = Math.floor(d.qty);
        const cur = DB.get('parts', p.id);
        if (d.type === 'OUT' && qty > cur.stockQty) throw new Error(`Only ${cur.stockQty} ${cur.unit} in stock.`);
        const newQty = d.type === 'IN' ? cur.stockQty + qty : cur.stockQty - qty;
        DB.update('parts', p.id, { stockQty: newQty });
        DB.insert('movements', { partId: p.id, partCode: p.code, type: d.type, qty, date: today(), ref: d.ref, note: d.note });
        toast(`${d.type} ${qty} × ${p.code} posted. New stock: ${newQty}`);
        icons();
      }
    });
  }

  /* ---------- job card lifecycle (connects job cards, stock and repair tracking) ---------- */
  const NEXT_STATUS = {
    'Created': ['In Progress', 'Waiting Parts'],
    'In Progress': ['Waiting Parts', 'Completed'],
    'Waiting Parts': ['In Progress', 'Completed'],
    'Completed': ['Delivered'],
    'Delivered': []
  };

  function setJobStatus(id, status, note = '') {
    const job = DB.get('jobs', id);
    if (!job) throw new Error('Job card not found.');
    if (job.status === status) return;
    if (!(NEXT_STATUS[job.status] || []).includes(status)) {
      throw new Error(`A ${job.status} job cannot move to ${status}.`);
    }
    if (status === 'Completed') {
      const shortages = CALC.stockCheck(job.parts, DB.list('parts'));
      if (shortages.length) {
        throw new Error('Insufficient stock: ' + shortages.map(s => `${s.code} (need ${s.needed}, have ${s.available})`).join('; '));
      }
      // Issue stock: each part is consumed once, when the job is completed.
      (job.parts || []).forEach(l => {
        const p = DB.get('parts', l.partId);
        if (!p) return;
        DB.update('parts', p.id, { stockQty: p.stockQty - l.qty });
        DB.insert('movements', { partId: p.id, partCode: p.code, type: 'OUT', qty: l.qty, date: today(), ref: job.id, note: 'Issued to job card' });
      });
    }
    DB.update('jobs', id, {
      status,
      timeline: [...(job.timeline || []), { status, at: nowIso(), note: note || `Status changed to ${status}` }]
    });
  }

  function viewJobDetail(host, id) {
    const job = DB.get('jobs', id);
    if (!job) {
      host.innerHTML = `<div class="card panel"><div class="card-body"><h1 class="h5">Job card not found</h1><a href="#/jobs">← Back to job cards</a></div></div>`;
      return;
    }
    const v = vOf(job.vehicleId) || {};
    const locked = CLOSED_JOB.includes(job.status);
    const lines = job.parts || [];
    const totals = jobTotals(job);
    const partById = Object.fromEntries(DB.list('parts').map(p => [p.id, p]));
    const actions = {
      'Created': [['In Progress', 'Start work', 'play', 'btn-navy']],
      'In Progress': [['Waiting Parts', 'Waiting for parts', 'pause', 'btn-outline-warning'], ['Completed', 'Mark completed', 'check', 'btn-success']],
      'Waiting Parts': [['In Progress', 'Resume work', 'play', 'btn-navy'], ['Completed', 'Mark completed', 'check', 'btn-success']],
      'Completed': [['Delivered', 'Mark delivered', 'flag', 'btn-dark']],
      'Delivered': []
    }[job.status];
    const steps = ['Created', 'In Progress', 'Completed', 'Delivered'];
    const stepIdx = job.status === 'Waiting Parts' ? 1 : steps.indexOf(job.status);
    const shortages = CALC.stockCheck(lines, DB.list('parts'));

    host.innerHTML = `
      <div class="page-head">
        <div><a href="#/jobs" class="small">← Job cards</a>
          <h1 class="page-title mt-1">${esc(job.id)} ${badge(job.status)}</h1>
          <p class="page-sub">${esc(v.regNo || '')} · ${esc(v.make || '')} ${esc(v.model || '')} · ${esc(custOfVehicle(job.vehicleId))}</p></div>
        <div class="page-actions">
          ${locked ? '' : `<button class="btn btn-outline-navy" data-act="edit-job"><i data-lucide="pencil"></i> Edit details</button>`}
          ${job.status === 'Completed' || job.status === 'Delivered' ? `<a class="btn btn-navy" href="#/billing"><i data-lucide="receipt"></i> Billing</a>` : ''}
        </div>
      </div>

      <div class="card panel mb-3"><div class="card-body">
        <div class="stepper">${steps.map((s, i) => `<div class="step ${i <= stepIdx ? 'done' : ''} ${i === stepIdx ? 'current' : ''}"><span>${i + 1}</span>${s}</div>`).join('')}</div>
        ${job.status === 'Waiting Parts' ? '<p class="small text-warning-emphasis mt-2 mb-0">Waiting for parts — shown on the MRP report until stock arrives.</p>' : ''}
      </div></div>

      <div class="row g-3">
        <div class="col-lg-8">
          <div class="card panel mb-3"><div class="card-body">
            <h2 class="h6 section-title">Work details</h2>
            <dl class="row small mb-0">
              <dt class="col-sm-4">Description</dt><dd class="col-sm-8">${esc(job.description)}</dd>
              <dt class="col-sm-4">Mechanic</dt><dd class="col-sm-8">${esc(mechName(job.mechanicId))}</dd>
              <dt class="col-sm-4">Opened on</dt><dd class="col-sm-8">${fmtDate(job.openedOn)}</dd>
              <dt class="col-sm-4">Labour</dt><dd class="col-sm-8">${num(job.labourHours)} h × ${money(job.labourRate)} = <strong>${money(totals.labour)}</strong></dd>
            </dl>
          </div></div>

          <div class="card panel mb-3"><div class="card-body">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <h2 class="h6 section-title mb-0">Spare parts used</h2>
              <span class="small text-muted">Parts total: <strong>${money(totals.parts)}</strong></span>
            </div>
            <div class="table-responsive"><table class="table table-sm align-middle">
              <thead><tr><th>Code</th><th>Part</th><th class="text-end">Qty</th><th class="text-end">Unit price</th><th class="text-end">Amount</th><th>Stock</th><th></th></tr></thead>
              <tbody>${lines.length ? lines.map((l, i) => {
                const p = partById[l.partId] || {};
                const short = shortages.some(s => s.partId === l.partId);
                return `<tr>
                  <td>${esc(p.code || '—')}</td><td>${esc(p.name || 'Removed part')}</td>
                  <td class="text-end">${num(l.qty)}</td><td class="text-end">${money(l.unitPrice)}</td>
                  <td class="text-end">${money(l.qty * l.unitPrice)}</td>
                  <td>${short ? badge('Shortage') : `<span class="small text-muted">${num(p.stockQty)} avail.</span>`}</td>
                  <td class="text-end">${locked ? '' : `<button class="btn btn-sm btn-outline-danger" data-remove="${i}" title="Remove"><i data-lucide="x"></i></button>`}</td>
                </tr>`;
              }).join('') : '<tr><td colspan="7" class="text-center text-muted py-3">No parts issued to this job yet.</td></tr>'}</tbody>
            </table></div>
            ${locked ? '' : `
            <form id="addPartForm" class="row g-2 align-items-end border-top pt-3 mt-2" novalidate>
              <div class="col-md-5"><label class="form-label small fw-semibold">Add spare part</label>
                <select class="form-select" name="partId" required>${DB.list('parts').map(p => `<option value="${p.id}" data-price="${p.sellPrice}">${esc(p.code)} – ${esc(p.name)} (stock ${num(p.stockQty)})</option>`).join('')}</select></div>
              <div class="col-md-2"><label class="form-label small fw-semibold">Qty</label><input class="form-control" type="number" name="qty" min="1" step="1" value="1" required></div>
              <div class="col-md-3"><label class="form-label small fw-semibold">Unit price</label><input class="form-control" type="number" name="unitPrice" min="0" step="0.01" required></div>
              <div class="col-md-2"><button class="btn btn-navy w-100" type="submit">Add part</button></div>
            </form>`}
          </div></div>
        </div>

        <div class="col-lg-4">
          <div class="card panel mb-3"><div class="card-body">
            <h2 class="h6 section-title">Job actions</h2>
            ${actions.length ? actions.map(([st, label, icon, cls]) => `<button class="btn ${cls} w-100 mb-2" data-status="${st}"><i data-lucide="${icon}"></i> ${label}</button>`).join('')
              : '<p class="small text-muted mb-0">This job is delivered and closed.</p>'}
            ${shortages.length && !locked ? `<div class="alert alert-danger small mt-2 mb-0">Stock shortage on: ${shortages.map(s => esc(s.code)).join(', ')}. Completion is blocked until stock is received.</div>` : ''}
          </div></div>
          <div class="card panel mb-3"><div class="card-body">
            <h2 class="h6 section-title">Estimate summary</h2>
            <div class="d-flex justify-content-between small"><span>Labour</span><span>${money(totals.labour)}</span></div>
            <div class="d-flex justify-content-between small"><span>Parts</span><span>${money(totals.parts)}</span></div>
            <hr class="my-2"><div class="d-flex justify-content-between fw-semibold"><span>Subtotal (ex GST)</span><span>${money(totals.subtotal)}</span></div>
          </div></div>
          <div class="card panel"><div class="card-body">
            <h2 class="h6 section-title">Timeline</h2>
            <ol class="timeline small mb-0">${[...(job.timeline || [])].reverse().map(t => `<li><strong>${esc(t.status)}</strong> · ${new Date(t.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}<div class="text-muted">${esc(t.note)}</div></li>`).join('')}</ol>
          </div></div>
        </div>
      </div>`;

    host.onclick = e => {
      const st = e.target.closest('[data-status]');
      const rm = e.target.closest('[data-remove]');
      const ed = e.target.closest('[data-act="edit-job"]');
      if (st) {
        try { setJobStatus(job.id, st.dataset.status); toast(`${job.id} → ${st.dataset.status}`); }
        catch (err) { toast(err.message, 'danger'); }
        return route();
      }
      if (rm) {
        const idx = Number(rm.dataset.remove);
        DB.update('jobs', job.id, { parts: lines.filter((_, i) => i !== idx) });
        toast('Part removed from job', 'secondary');
        return route();
      }
      if (ed) {
        const keep = ['mechanicId', 'description', 'labourHours', 'labourRate'];
        const fields = CRUD.jobs.fields().filter(f => keep.includes(f.name));
        return openForm({
          title: `Edit ${job.id}`, fields, values: job,
          onSave: d => { DB.update('jobs', job.id, d); toast(`${job.id} updated`); route(); }
        });
      }
    };
    host.onsubmit = e => {
      if (e.target.id !== 'addPartForm') return;
      e.preventDefault();
      const f = e.target;
      const partId = f.partId.value;
      const qty = Math.floor(Number(f.qty.value));
      const price = Number(f.unitPrice.value);
      const p = DB.get('parts', partId);
      if (!p) return toast('Select a spare part', 'danger');
      if (!(qty >= 1)) return toast('Quantity must be at least 1', 'danger');
      if (!(price >= 0)) return toast('Enter a valid unit price', 'danger');
      const exists = lines.some(l => l.partId === partId);
      const newLines = exists
        ? lines.map(l => (l.partId === partId ? { ...l, qty: l.qty + qty, unitPrice: price } : l))
        : [...lines, { partId, qty, unitPrice: price }];
      DB.update('jobs', job.id, {
        parts: newLines,
        timeline: [...(job.timeline || []), { status: job.status, at: nowIso(), note: `Added ${qty} × ${p.code}` }]
      });
      if (qty > p.stockQty) toast(`Added — warning: only ${p.stockQty} in stock, shortage shown on MRP`, 'warning');
      else toast(`${qty} × ${p.code} added to ${job.id}`);
      route();
    };
    host.onchange = e => {
      if (e.target.name === 'partId') {
        const opt = e.target.selectedOptions[0];
        const price = document.querySelector('#addPartForm [name=unitPrice]');
        if (price && opt) price.value = opt.dataset.price;
      }
    };
    const firstPrice = document.querySelector('#addPartForm [name=unitPrice]');
    const firstOpt = document.querySelector('#addPartForm [name=partId] option:checked');
    if (firstPrice && firstOpt) firstPrice.value = firstOpt.dataset.price;
  }

  /* ---------- Repair tracking ---------- */
  function viewTracking(host) {
    const PROGRESS = { Created: 10, 'In Progress': 45, 'Waiting Parts': 35, Completed: 90, Delivered: 100 };
    host.innerHTML = `
      <div class="page-head">
        <div><h1 class="page-title">Repair Tracking</h1><p class="page-sub">Live progress of every job card. Change status here; completion issues stock automatically.</p></div>
        <div class="page-actions"><select class="form-select" id="trkFilter" style="min-width:200px">
          <option value="active">Active jobs</option><option value="all">All jobs</option>${JOB_STATUS.map(s => `<option value="${s}">${s}</option>`).join('')}</select></div>
      </div>
      <div class="card panel"><div class="table-responsive"><table class="table align-middle mb-0 data-table">
        <thead><tr><th>Job</th><th>Vehicle</th><th>Mechanic</th><th>Progress</th><th>Age</th><th>Status</th><th>Update status</th></tr></thead>
        <tbody id="trkRows"></tbody></table></div></div>`;
    const draw = () => {
      const fv = $('#trkFilter', host).value;
      const rows = DB.list('jobs')
        .filter(j => (fv === 'active' ? j.status !== 'Delivered' : fv === 'all' ? true : j.status === fv))
        .sort((a, b) => (a.openedOn < b.openedOn ? -1 : 1));
      $('#trkRows', host).innerHTML = rows.length ? rows.map(j => {
        const pct = PROGRESS[j.status];
        const age = Math.round((Date.parse(today() + 'T00:00:00Z') - Date.parse(j.openedOn + 'T00:00:00Z')) / 86400000);
        const aging = age > 7 && !CLOSED_JOB.includes(j.status);
        const opts = [j.status, ...(NEXT_STATUS[j.status] || [])];
        return `<tr>
          <td><a href="#/jobs/${esc(j.id)}">${esc(j.id)}</a></td>
          <td>${esc(vReg(j.vehicleId))}</td><td>${esc(mechName(j.mechanicId))}</td>
          <td style="min-width:160px"><div class="progress" role="progressbar" style="height:8px"><div class="progress-bar ${pct >= 90 ? 'bg-success' : 'bg-navy'}" style="width:${pct}%"></div></div><small class="text-muted">${pct}%</small></td>
          <td>${age} d ${aging ? badge('Overdue') : ''}</td>
          <td>${badge(j.status)}</td>
          <td><select class="form-select form-select-sm" data-trk="${esc(j.id)}" ${opts.length < 2 ? 'disabled' : ''}>
            ${opts.map(o => `<option value="${o}"${o === j.status ? ' selected' : ''}>${o}</option>`).join('')}</select></td>
        </tr>`;
      }).join('') : '<tr><td colspan="7" class="text-center text-muted py-4">No jobs in this view.</td></tr>';
      icons();
    };
    host.onchange = e => {
      if (e.target.id === 'trkFilter') return draw();
      if (e.target.dataset.trk) {
        try { setJobStatus(e.target.dataset.trk, e.target.value); toast(`${e.target.dataset.trk} → ${e.target.value}`); }
        catch (err) { toast(err.message, 'danger'); }
        route();
      }
    };
    draw();
  }

  /* ---------- Billing ---------- */
  function invoiceHTML(inv) {
    const s = DB.settings();
    const rows = [
      `<tr><td>Labour</td><td class="text-end">${num(inv.labourHours)} h</td><td class="text-end">${money(inv.labour / (inv.labourHours || 1))}</td><td class="text-end">${money(inv.labour)}</td></tr>`,
      ...inv.lines.map(l => `<tr><td>${esc(l.code)} – ${esc(l.name)}</td><td class="text-end">${num(l.qty)}</td><td class="text-end">${money(l.unitPrice)}</td><td class="text-end">${money(l.qty * l.unitPrice)}</td></tr>`)
    ].join('');
    return `<div class="invoice">
      <div class="d-flex justify-content-between"><div><h3 class="h5 mb-0">${esc(s.workshopName)}</h3><div class="small">${esc(s.workshopAddress)}<br>${esc(s.workshopPhone)}${s.workshopGstin ? '<br>GSTIN: ' + esc(s.workshopGstin) : ''}</div></div>
      <div class="text-end"><h2 class="h4 mb-0">TAX INVOICE</h2><div class="small">${esc(inv.id)} · ${fmtDate(inv.date)}<br>Job: ${esc(inv.jobId)}</div></div></div>
      <hr><div class="small mb-3"><strong>Bill to:</strong> ${esc(inv.customerName)}<br><strong>Vehicle:</strong> ${esc(inv.vehicleReg)}</div>
      <table class="table table-sm"><thead><tr><th>Description</th><th class="text-end">Qty</th><th class="text-end">Rate</th><th class="text-end">Amount</th></tr></thead><tbody>${rows}</tbody></table>
      <table class="table table-sm w-auto ms-auto"><tbody>
        <tr><td>Subtotal</td><td class="text-end">${money(inv.subtotal)}</td></tr>
        <tr><td>Discount</td><td class="text-end">− ${money(inv.discount)}</td></tr>
        <tr><td>Taxable value</td><td class="text-end">${money(inv.taxable)}</td></tr>
        <tr><td>GST @ ${inv.gstRate}%</td><td class="text-end">${money(inv.gst)}</td></tr>
        <tr class="fw-bold"><td>Grand total</td><td class="text-end">${money(inv.total)}</td></tr>
      </tbody></table>
      <p class="small text-muted mb-0">Status: ${esc(inv.status)}. Thank you for your business.</p></div>`;
  }

  function viewBilling(host) {
    const jobs = DB.list('jobs');
    const invs = DB.list('invoices');
    const ready = jobs.filter(j => CLOSED_JOB.includes(j.status) && !invs.some(i => i.jobId === j.id));
    const billed = sumBy(invs, i => i.total);
    const collected = sumBy(invs.filter(i => i.status === 'Paid'), i => i.total);
    host.innerHTML = `
      <div class="page-head"><div><h1 class="page-title">Billing</h1><p class="page-sub">Invoices for completed jobs. GST and discounts are calculated automatically.</p></div></div>
      <div class="row g-3 mb-4">
        ${kpi('Total billed', money(billed), 'receipt')}
        ${kpi('Collected', money(collected), 'check-circle', '#/billing')}
        ${kpi('Outstanding', money(billed - collected), 'alert-circle', '#/billing')}
        ${kpi('Ready to bill', ready.length, 'clipboard-list')}
      </div>
      <div class="card panel mb-4"><div class="card-body">
        <h2 class="h6 section-title">Completed jobs ready to bill</h2>
        <div class="table-responsive"><table class="table align-middle mb-0 data-table"><thead><tr><th>Job</th><th>Vehicle</th><th>Customer</th><th>Subtotal</th><th></th></tr></thead><tbody>
          ${ready.length ? ready.map(j => `<tr><td><a href="#/jobs/${j.id}">${j.id}</a></td><td>${esc(vReg(j.vehicleId))}</td><td>${esc(custOfVehicle(j.vehicleId))}</td><td>${money(jobTotals(j).subtotal)}</td>
            <td class="text-end"><button class="btn btn-sm btn-navy" data-gen="${j.id}"><i data-lucide="file-plus"></i> Generate invoice</button></td></tr>`).join('')
            : '<tr><td colspan="5" class="text-center text-muted py-3">No completed jobs waiting for billing.</td></tr>'}
        </tbody></table></div></div></div>
      <div class="card panel"><div class="card-body">
        <h2 class="h6 section-title">Invoices</h2>
        <div class="table-responsive"><table class="table align-middle mb-0 data-table"><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Taxable</th><th>GST</th><th>Total</th><th>Status</th><th class="text-end">Actions</th></tr></thead><tbody>
          ${invs.length ? invs.map(i => `<tr><td><strong>${i.id}</strong><div class="small text-muted">${i.jobId}</div></td><td>${fmtDate(i.date)}</td><td>${esc(i.customerName)}</td>
            <td>${money(i.taxable)}</td><td>${money(i.gst)}</td><td><strong>${money(i.total)}</strong></td><td>${badge(i.status)}</td>
            <td class="text-end text-nowrap">
              ${i.status === 'Unpaid' ? `<button class="btn btn-sm btn-outline-success" data-paid="${i.id}"><i data-lucide="check"></i> Mark paid</button> ` : ''}
              <button class="btn btn-sm btn-outline-navy" data-print="${i.id}"><i data-lucide="printer"></i> Print</button></td></tr>`).join('')
            : '<tr><td colspan="8" class="text-center text-muted py-3">No invoices yet.</td></tr>'}
        </tbody></table></div></div></div>`;

    host.onclick = e => {
      const g = e.target.closest('[data-gen]');
      const p = e.target.closest('[data-paid]');
      const pr = e.target.closest('[data-print]');
      if (g) {
        const job = DB.get('jobs', g.dataset.gen);
        return openForm({
          title: `Generate invoice for ${job.id}`, submitLabel: 'Generate invoice',
          fields: [{ name: 'discount', label: 'Discount (amount)', type: 'number', min: 0, default: 0 }],
          onSave: ({ discount }) => {
            const c = CALC.computeInvoice(job, DB.settings(), discount);
            const v = vOf(job.vehicleId) || {};
            const inv = DB.insert('invoices', {
              jobId: job.id, date: today(), customerName: custOfVehicle(job.vehicleId), vehicleReg: v.regNo || '—',
              labourHours: job.labourHours, lines: (job.parts || []).map(l => ({ code: DB.get('parts', l.partId)?.code || '—', name: DB.get('parts', l.partId)?.name || 'Removed part', qty: l.qty, unitPrice: l.unitPrice })),
              ...c, status: 'Unpaid'
            });
            toast(`Invoice ${inv.id} generated · total ${money(inv.total)}`);
            route();
          }
        });
      }
      if (p) { DB.update('invoices', p.dataset.paid, { status: 'Paid', paidOn: today() }); toast('Invoice marked as paid'); return route(); }
      if (pr) { const inv = DB.get('invoices', pr.dataset.print); $('#printArea').innerHTML = invoiceHTML(inv); window.print(); }
    };
  }

  /* ---------- MRP ---------- */
  function viewMRP(host) {
    const rows = CALC.computeMRP(DB.list('parts'), DB.list('jobs'));
    const shortage = rows.filter(r => r.status === 'Shortage').length;
    const reorder = rows.filter(r => r.status === 'Reorder').length;
    const table = `<div class="table-responsive"><table class="table table-sm align-middle data-table"><thead><tr>
      <th>Code</th><th>Part</th><th class="text-end">Stock</th><th class="text-end">Open job need</th><th class="text-end">Projected</th>
      <th class="text-end">Shortage</th><th class="text-end">Order qty</th><th class="text-end">Lead time</th><th>Planned order</th><th>Status</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td class="text-end">${num(r.stock)}</td><td class="text-end">${num(r.requirement)}</td>
        <td class="text-end">${num(r.projected)}</td><td class="text-end">${r.shortage ? num(r.shortage) : '—'}</td><td class="text-end">${r.orderQty ? num(r.orderQty) : '—'}</td>
        <td class="text-end">${r.leadTimeDays} d</td><td>${r.status === 'OK' ? '—' : fmtDate(addDays(today(), r.leadTimeDays))}</td><td>${badge(r.status)}</td></tr>`).join('')}
      </tbody></table></div>`;
    host.innerHTML = `
      <div class="page-head"><div><h1 class="page-title">Material Requirements Planning</h1><p class="page-sub">Net requirement = stock on hand − quantity needed by open job cards</p></div>
        <div class="page-actions"><button class="btn btn-outline-navy" id="mrpPrint"><i data-lucide="printer"></i> Print plan</button></div></div>
      <div class="row g-3 mb-4">
        ${kpi('Parts in shortage', shortage, 'alert-octagon')}
        ${kpi('Below reorder level', reorder, 'alert-triangle')}
        ${kpi('Parts OK', rows.length - shortage - reorder, 'check-circle')}
      </div>
      <div class="card panel"><div class="card-body">
        <div class="small text-muted mb-3"><strong>Shortage</strong> = amount open job cards need beyond current stock. <strong>Order qty</strong> = quantity to buy so projected stock returns to the reorder level.</div>
        ${table}</div></div>`;
    host.onclick = e => { if (e.target.closest('#mrpPrint')) printHTML('MRP Shortage & Procurement Plan', table); };
  }

  /* ---------- Preventive maintenance alerts are in CRUD; Service history (EAM concept) ---------- */
  function viewHistory(host, arg, params) {
    const vid = params.get('vehicle') || '';
    const inScope = r => !vid || r.vehicleId === vid;
    const invs = DB.list('invoices');
    const events = [];
    DB.list('jobs').filter(inScope).forEach(j => {
      const inv = invs.find(i => i.jobId === j.id);
      events.push({ date: j.openedOn, type: 'Job card', ref: j.id, vehicle: vReg(j.vehicleId), desc: j.description, status: j.status, amount: inv ? money(inv.total) : money(jobTotals(j).subtotal) + ' (est.)' });
    });
    DB.list('inspections').filter(inScope).forEach(i => events.push({ date: i.date, type: 'Inspection', ref: i.id, vehicle: vReg(i.vehicleId), desc: defectsOf(i).length ? `Defects: ${defectsOf(i).join(', ')}` : 'All items passed', status: inspResult(i), amount: '' }));
    DB.list('complaints').filter(inScope).forEach(c => events.push({ date: c.date, type: 'Complaint', ref: c.id, vehicle: vReg(c.vehicleId), desc: c.description, status: c.status, amount: '' }));
    DB.list('pm').filter(inScope).forEach(s => (s.history || []).forEach(h => events.push({ date: h.date, type: 'PM service', ref: s.id, vehicle: vReg(s.vehicleId), desc: `${h.task} at ${num(h.km)} km`, status: 'Completed', amount: '' })));
    events.sort((a, b) => (a.date < b.date ? 1 : -1));
    const v = vOf(vid);
    const spend = sumBy(invs.filter(i => !vid || DB.get('jobs', i.jobId)?.vehicleId === vid), i => i.total);

    host.innerHTML = `
      <div class="page-head"><div><h1 class="page-title">Service History</h1><p class="page-sub">Equipment history: job cards, inspections, complaints and PM services per vehicle</p></div></div>
      <div class="card panel mb-3"><div class="card-body row g-2 align-items-end">
        <div class="col-md-5"><label class="form-label small fw-semibold">Vehicle</label>
          <select class="form-select" id="histVehicle"><option value="">All vehicles</option>${DB.list('vehicles').map(x => `<option value="${x.id}"${x.id === vid ? ' selected' : ''}>${esc(x.regNo)} · ${esc(x.make)} ${esc(x.model)}</option>`).join('')}</select></div>
        <div class="col-md-7 small text-muted">${v ? `Current odometer: <strong>${num(v.odometer)} km</strong> · Status: ${badge(v.status)} · Lifetime billed: <strong>${money(spend)}</strong>` : `Showing all ${events.length} event(s) across the fleet.`}</div>
      </div></div>
      <div class="card panel"><div class="table-responsive"><table class="table table-hover align-middle mb-0 data-table">
        <thead><tr><th>Date</th><th>Type</th><th>Reference</th><th>Vehicle</th><th>Details</th><th>Status</th><th class="text-end">Amount</th></tr></thead>
        <tbody>${events.length ? events.map(e => `<tr><td>${fmtDate(e.date)}</td><td>${esc(e.type)}</td><td>${esc(e.ref)}</td><td>${esc(e.vehicle)}</td><td>${esc(truncate(e.desc, 80))}</td><td>${badge(e.status)}</td><td class="text-end">${e.amount}</td></tr>`).join('')
          : '<tr><td colspan="7" class="text-center text-muted py-4">No history recorded yet.</td></tr>'}</tbody>
      </table></div></div>`;
    host.onchange = e => { if (e.target.id === 'histVehicle') location.hash = `#/history${e.target.value ? '?vehicle=' + e.target.value : ''}`; };
  }

  /* ---------- Reports ---------- */
  const REPORTS = {
    jobs: { title: 'Job Card Register', dateField: 'Opened', rows: () => DB.list('jobs').map(j => ({ 'Job ID': j.id, Vehicle: vReg(j.vehicleId), Mechanic: mechName(j.mechanicId), Opened: j.openedOn, Status: j.status, 'Labour': jobTotals(j).labour, 'Parts': jobTotals(j).parts, 'Subtotal': jobTotals(j).subtotal })) },
    invoices: { title: 'Billing Register', dateField: 'Date', rows: () => DB.list('invoices').map(i => ({ 'Invoice ID': i.id, Job: i.jobId, Customer: i.customerName, Date: i.date, Taxable: i.taxable, GST: i.gst, Total: i.total, Status: i.status })) },
    inventory: { title: 'Spare Parts Stock Report', rows: () => DB.list('parts').map(p => ({ Code: p.code, Part: p.name, Category: p.category, Stock: p.stockQty, Unit: p.unit, 'Reorder level': p.reorderLevel, 'Unit cost': p.unitCost, 'Stock value': CALC.round2(p.stockQty * p.unitCost) })) },
    mrp: { title: 'MRP Shortage & Procurement Plan', rows: () => CALC.computeMRP(DB.list('parts'), DB.list('jobs')).map(r => ({ Code: r.code, Part: r.name, Stock: r.stock, 'Open job need': r.requirement, Projected: r.projected, Shortage: r.shortage, 'Order qty': r.orderQty, 'Lead time (d)': r.leadTimeDays, Status: r.status })) },
    stock: { title: 'Stock Ledger', dateField: 'Date', rows: () => DB.list('movements').map(m => ({ ID: m.id, Date: m.date, Part: m.partCode, Type: m.type, Qty: m.qty, Reference: m.ref, Note: m.note })) },
    complaints: { title: 'Complaint Log', dateField: 'Date', rows: () => DB.list('complaints').map(c => ({ ID: c.id, Date: c.date, Vehicle: vReg(c.vehicleId), Priority: c.priority, Status: c.status, Job: c.jobId || '—', Description: c.description })) },
    pm: { title: 'Preventive Maintenance Schedule', rows: () => DB.list('pm').map(s => ({ ID: s.id, Vehicle: vReg(s.vehicleId), Task: s.task, 'Next due (km)': pmOf(s).nextKm ?? '—', 'Next due (date)': pmOf(s).nextDate || '—', Status: pmOf(s).status })) }
  };

  function viewReports(host, arg, params) {
    const key = params.get('r') || 'jobs';
    const from = params.get('from') || '';
    const to = params.get('to') || '';
    const def = REPORTS[key] || REPORTS.jobs;
    let data = def.rows();
    if (def.dateField && (from || to)) {
      data = data.filter(r => (!from || r[def.dateField] >= from) && (!to || r[def.dateField] <= to));
    }
    const cols = data[0] ? Object.keys(data[0]) : [];
    const fmt = v => (typeof v === 'number' ? (Number.isInteger(v) ? num(v) : money(v)) : esc(v));
    const table = `<div class="table-responsive"><table class="table table-sm align-middle data-table"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${data.length ? data.map(r => `<tr>${cols.map(c => `<td>${fmt(r[c])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length || 1}" class="text-center text-muted py-4">No records for this selection.</td></tr>`}</tbody></table></div>`;
    host.innerHTML = `
      <div class="page-head"><div><h1 class="page-title">Reports</h1><p class="page-sub">${esc(def.title)} · ${data.length} row(s)</p></div>
        <div class="page-actions"><button class="btn btn-outline-navy" id="rpCsv"><i data-lucide="download"></i> CSV</button>
        <button class="btn btn-navy" id="rpPrint"><i data-lucide="printer"></i> Print</button></div></div>
      <div class="card panel mb-3"><div class="card-body row g-2 align-items-end">
        <div class="col-md-4"><label class="form-label small fw-semibold">Report</label>
          <select class="form-select" id="rpKey">${Object.entries(REPORTS).map(([k, r]) => `<option value="${k}"${k === key ? ' selected' : ''}>${esc(r.title)}</option>`).join('')}</select></div>
        <div class="col-md-3"><label class="form-label small fw-semibold">From</label><input type="date" class="form-control" id="rpFrom" value="${esc(from)}" ${def.dateField ? '' : 'disabled'}></div>
        <div class="col-md-3"><label class="form-label small fw-semibold">To</label><input type="date" class="form-control" id="rpTo" value="${esc(to)}" ${def.dateField ? '' : 'disabled'}></div>
        <div class="col-md-2"><button class="btn btn-outline-secondary w-100" id="rpApply">Apply</button></div>
      </div></div>
      <div class="card panel"><div class="card-body" id="rpBody">${table}</div></div>`;
    const apply = () => {
      const q = new URLSearchParams({ r: $('#rpKey').value });
      if ($('#rpFrom').value) q.set('from', $('#rpFrom').value);
      if ($('#rpTo').value) q.set('to', $('#rpTo').value);
      location.hash = `#/reports?${q}`;
    };
    host.onclick = e => {
      if (e.target.closest('#rpApply')) apply();
      if (e.target.closest('#rpPrint')) printHTML(def.title, table);
      if (e.target.closest('#rpCsv')) {
        const csv = [cols.join(','), ...data.map(r => cols.map(c => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = `${key}-report-${today()}.csv`;
        a.click();
      }
    };
    host.onchange = e => { if (e.target.id === 'rpKey') apply(); };
  }

  /* ---------- Waze navigation ---------- */
  function wazeUrl(dest) {
    const m = dest.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
    if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) return `https://waze.com/ul?ll=${m[1]}%2C${m[2]}&navigate=yes`;
    return `https://waze.com/ul?q=${encodeURIComponent(dest)}&navigate=yes`;
  }

  function viewWaze(host, arg, params) {
    const pre = params.get('to') || '';
    const s = DB.settings();
    const quick = [[`Workshop – ${s.workshopName}`, s.workshopAddress], ...DB.list('customers').map(c => [c.name, c.address || c.name])];
    host.innerHTML = `
      <div class="page-head"><div><h1 class="page-title">Waze Navigation</h1><p class="page-sub">Start turn-by-turn navigation to a customer site, the workshop or any address</p></div></div>
      <div class="row g-3">
        <div class="col-lg-7"><div class="card panel"><div class="card-body">
          <h2 class="h6 section-title">Destination</h2>
          <label class="form-label small fw-semibold" for="wazeDest">Address, place name or coordinates (lat,lng)</label>
          <input id="wazeDest" class="form-control mb-1" value="${esc(pre)}" placeholder="e.g. Sriperumbudur Road, Chennai or 13.0827,80.2707">
          <div class="invalid-feedback d-block d-none" id="wazeErr">Enter a destination first.</div>
          <label class="form-label small fw-semibold mt-3" for="wazePick">Quick pick</label>
          <select id="wazePick" class="form-select mb-3"><option value="">Choose a saved location…</option>${quick.map(([l, v]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>
          <a id="wazeOpen" class="btn btn-navy" target="_blank" rel="noopener"><i data-lucide="navigation"></i> Open in Waze</a>
          <p class="small text-muted mt-3 mb-0">Waze starts navigation from your current location. On a phone with Waze installed the link opens the app; on a desktop it opens waze.com.</p>
        </div></div></div>
        <div class="col-lg-5"><div class="card panel"><div class="card-body">
          <h2 class="h6 section-title">Saved locations</h2>
          <ul class="list-unstyled small mb-0">${quick.map(([l, v]) => `<li class="d-flex justify-content-between align-items-center border-bottom py-2"><span>${esc(l)}</span>
            <a class="btn btn-sm btn-outline-navy" target="_blank" rel="noopener" href="${esc(wazeUrl(v))}"><i data-lucide="navigation"></i></a></li>`).join('')}</ul>
        </div></div></div>
      </div>`;
    const dest = $('#wazeDest', host);
    const link = $('#wazeOpen', host);
    const update = () => {
      const val = dest.value.trim();
      $('#wazeErr', host).classList.toggle('d-none', !!val);
      if (val) { link.href = wazeUrl(val); link.classList.remove('disabled'); }
      else { link.removeAttribute('href'); link.classList.add('disabled'); }
    };
    host.oninput = e => { if (e.target === dest) update(); };
    host.onchange = e => { if (e.target.id === 'wazePick' && e.target.value) { dest.value = e.target.value; update(); } };
    update();
  }

  /* ---------- Settings ---------- */
  const COMPANY_FIELDS = [
    { name: 'workshopName', label: 'Workshop name', required: true },
    { name: 'workshopPhone', label: 'Phone', pattern: PHONE_PATTERN, error: 'Enter a valid phone number.' },
    { name: 'workshopGstin', label: 'Workshop GSTIN', pattern: GSTIN_PATTERN, error: 'GSTIN must be 15 characters.' },
    { name: 'workshopAddress', label: 'Workshop address (Waze destination)', type: 'textarea', full: true },
    { name: 'gstRate', label: 'GST rate (%)', type: 'number', min: 0, max: 100, required: true },
    { name: 'labourRate', label: 'Default labour rate / hour', type: 'number', min: 0, required: true },
    { name: 'currency', label: 'Currency symbol', required: true }
  ];

  function viewSettings(host) {
    const s = DB.settings();
    const current = getSession();
    host.innerHTML = `
      <div class="page-head"><div><h1 class="page-title">Settings</h1><p class="page-sub">Workshop profile, billing defaults, account and data backup</p></div></div>
      <div class="row g-3">
        <div class="col-lg-7"><div class="card panel mb-3"><div class="card-body">
          <h2 class="h6 section-title">Workshop &amp; billing</h2>
          <form id="companyForm" class="row g-3" novalidate>${COMPANY_FIELDS.map(f => fieldHTML(f, s[f.name])).join('')}
            <div class="col-12"><button class="btn btn-navy" type="submit">Save settings</button></div></form>
        </div></div></div>
        <div class="col-lg-5">
          <div class="card panel mb-3"><div class="card-body">
            <h2 class="h6 section-title">Account</h2>
            <form id="accountForm" class="row g-3" novalidate>
              ${fieldHTML({ name: 'username', label: 'Username', required: true }, current)}
              ${fieldHTML({ name: 'newPassword', label: 'New password (leave blank to keep)', type: 'password', validate: v => (v.length < 6 ? 'Password must be at least 6 characters.' : '') })}
              <div class="col-12"><button class="btn btn-navy" type="submit">Update account</button></div>
              <div class="col-12 small text-muted">Requires your current password below.</div>
              ${fieldHTML({ name: 'currentPassword', label: 'Current password', type: 'password', required: true })}
            </form>
          </div></div>
          <div class="card panel"><div class="card-body">
            <h2 class="h6 section-title">Data</h2>
            <p class="small text-muted">All data is stored in this browser's LocalStorage.</p>
            <div class="d-grid gap-2">
              <button class="btn btn-outline-navy" id="exportBtn"><i data-lucide="download"></i> Export backup (JSON)</button>
              <label class="btn btn-outline-navy mb-0"><i data-lucide="upload"></i> Import backup<input type="file" accept="application/json" id="importFile" class="d-none"></label>
              <button class="btn btn-outline-danger" id="resetBtn"><i data-lucide="rotate-ccw"></i> Reset to demo data</button>
            </div>
          </div></div>
        </div>
      </div>`;

    host.onsubmit = e => {
      e.preventDefault();
      if (e.target.id === 'companyForm') {
        const { data, errors } = collect(e.target, COMPANY_FIELDS);
        if (errors.length) return toast(errors[0], 'danger');
        DB.saveSettings(data);
        $('#workshopName').textContent = data.workshopName;
        return toast('Settings saved');
      }
      if (e.target.id === 'accountForm') {
        const fields = [
          { name: 'username', label: 'Username', required: true },
          { name: 'newPassword', label: 'New password', validate: v => (v.length < 6 ? 'Password must be at least 6 characters.' : '') },
          { name: 'currentPassword', label: 'Current password', required: true }
        ];
        const { data, errors } = collect(e.target, fields);
        if (errors.length) return toast(errors[0], 'danger');
        const user = DB.users().find(u => u.username === current);
        if (!user || user.password !== data.currentPassword) return toast('Current password is incorrect', 'danger');
        if (DB.users().some(u => u.username === data.username && u.username !== current)) return toast('That username is taken', 'danger');
        DB.setUsers(DB.users().map(u => (u.username === current ? { ...u, username: data.username, password: data.newPassword || u.password } : u)));
        localStorage.setItem(SESSION_KEY, data.username);
        $('#userName').textContent = data.username;
        e.target.reset();
        return toast('Account updated');
      }
    };
    host.onclick = e => {
      if (e.target.closest('#exportBtn')) {
        const a = document.createElement('a');
        const blob = new Blob([DB.exportAll()], { type: 'application/json' });
        a.href = URL.createObjectURL(blob);
        a.download = `heavycare-backup-${today()}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      }
      if (e.target.closest('#resetBtn')) {
        if (!confirm('Reset ALL data to demo records? Current data will be lost.')) return;
        DB.resetAll();
        toast('Demo data restored');
        route();
      }
    };
    host.onchange = e => {
      if (e.target.id !== 'importFile' || !e.target.files[0]) return;
      const reader = new FileReader();
      reader.onload = () => {
        try { DB.importAll(reader.result); toast('Backup imported'); route(); }
        catch (err) { toast(err.message, 'danger'); }
      };
      reader.readAsText(e.target.files[0]);
    };
  }

  /* ---------- Dashboard ---------- */
  let charts = [];
  function destroyCharts() { charts.forEach(c => c.destroy()); charts = []; }

  function kpi(label, value, icon, href) {
    const inner = `<div class="kpi-icon"><i data-lucide="${icon}"></i></div><div><div class="kpi-value">${value}</div><div class="kpi-label">${label}</div></div>`;
    return `<div class="col-6 col-xl">${href ? `<a href="${href}" class="card kpi text-decoration-none">` : '<div class="card kpi">'}<div class="card-body d-flex align-items-center gap-3">${inner}</div>${href ? '</a>' : '</div>'}</div>`;
  }

  function viewDashboard(host) {
    const vehicles = DB.list('vehicles');
    const jobs = DB.list('jobs');
    const complaints = DB.list('complaints');
    const parts = DB.list('parts');
    const invs = DB.list('invoices');
    const pmAlerts = DB.list('pm').map(s => ({ s, ...pmOf(s) })).filter(x => x.status !== 'OK');
    const stockAlerts = CALC.computeMRP(parts, jobs).filter(r => r.status !== 'OK');
    const outstanding = sumBy(invs.filter(i => i.status === 'Unpaid'), i => i.total);
    const jobStates = ['Created', 'In Progress', 'Waiting Parts', 'Completed', 'Delivered'];
    const cStates = ['Open', 'Assigned', 'Closed'];

    host.innerHTML = `
      <div class="page-head"><div><h1 class="page-title">Workshop Dashboard</h1><p class="page-sub">${fmtDate(today())} · ${esc(DB.settings().workshopName)}</p></div>
        <div class="page-actions"><a class="btn btn-navy" href="#/jobs"><i data-lucide="plus"></i> New job card</a></div></div>
      <div class="row g-3 mb-4">
        ${kpi('Vehicles', vehicles.length, 'truck', '#/vehicles')}
        ${kpi('Active job cards', jobs.filter(j => j.status !== 'Delivered').length, 'hard-hat', '#/tracking')}
        ${kpi('Open complaints', complaints.filter(c => c.status !== 'Closed').length, 'alert-triangle', '#/complaints')}
        ${kpi('Maintenance alerts', pmAlerts.length, 'calendar-clock', '#/pm')}
        ${kpi('Stock alerts (MRP)', stockAlerts.length, 'package', '#/mrp')}
        ${kpi('Outstanding bills', money(outstanding), 'receipt', '#/billing')}
      </div>
      <div class="row g-3 mb-4">
        <div class="col-lg-7"><div class="card panel h-100"><div class="card-body"><h2 class="h6 section-title">Job cards by status</h2><div class="chart-box"><canvas id="chartJobs"></canvas></div></div></div></div>
        <div class="col-lg-5"><div class="card panel h-100"><div class="card-body"><h2 class="h6 section-title">Complaints by status</h2><div class="chart-box"><canvas id="chartComplaints"></canvas></div></div></div></div>
      </div>
      <div class="row g-3">
        <div class="col-lg-6"><div class="card panel h-100"><div class="card-body">
          <h2 class="h6 section-title">Maintenance alerts</h2>
          ${pmAlerts.length ? `<ul class="list-unstyled mb-0">${pmAlerts.map(a => `<li class="d-flex justify-content-between align-items-center border-bottom py-2 small">
            <span><strong>${esc(vReg(a.s.vehicleId))}</strong> · ${esc(a.s.task)}<br><span class="text-muted">${a.kmRemaining !== null ? `${num(a.kmRemaining)} km remaining` : ''}${a.daysRemaining !== null ? ` · ${a.daysRemaining} days` : ''}</span></span>${badge(a.status)}</li>`).join('')}</ul>`
            : '<p class="small text-muted mb-0">All schedules are on track.</p>'}
        </div></div></div>
        <div class="col-lg-6"><div class="card panel h-100"><div class="card-body">
          <h2 class="h6 section-title">Stock &amp; procurement alerts</h2>
          ${stockAlerts.length ? `<ul class="list-unstyled mb-0">${stockAlerts.map(r => `<li class="d-flex justify-content-between align-items-center border-bottom py-2 small">
            <span><strong>${esc(r.code)}</strong> · ${esc(r.name)}<br><span class="text-muted">Stock ${num(r.stock)} · need ${num(r.requirement)} · order ${num(r.orderQty)}</span></span>${badge(r.status)}</li>`).join('')}</ul>`
            : '<p class="small text-muted mb-0">Stock covers all open job cards.</p>'}
        </div></div></div>
      </div>`;

    const cnt = (arr, key, val) => arr.filter(x => x[key] === val).length;
    charts.push(new Chart($('#chartJobs'), {
      type: 'bar',
      data: { labels: jobStates, datasets: [{ label: 'Job cards', data: jobStates.map(s => cnt(jobs, 'status', s)), backgroundColor: '#13315c', borderRadius: 6 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
    }));
    charts.push(new Chart($('#chartComplaints'), {
      type: 'doughnut',
      data: { labels: cStates, datasets: [{ data: cStates.map(s => cnt(complaints, 'status', s)), backgroundColor: ['#f0ad4e', '#3b82f6', '#198754'] }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
    }));
  }

  /* ---------- routes & shell ---------- */
  const NAV = [
    { group: 'Overview', items: [{ key: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard' }] },
    { group: 'Fleet', items: [
      { key: 'vehicles', label: 'Vehicles', icon: 'truck' },
      { key: 'customers', label: 'Customers', icon: 'users' },
      { key: 'complaints', label: 'Complaints', icon: 'message-square-warning' },
      { key: 'inspections', label: 'Inspections', icon: 'clipboard-check' }]
    },
    { group: 'Workshop', items: [
      { key: 'jobs', label: 'Job cards', icon: 'wrench' },
      { key: 'tracking', label: 'Repair tracking', icon: 'activity' },
      { key: 'mechanics', label: 'Mechanics', icon: 'hard-hat' }]
    },
    { group: 'Maintenance', items: [
      { key: 'pm', label: 'Preventive maintenance', icon: 'calendar-clock' },
      { key: 'history', label: 'Service history', icon: 'history' }]
    },
    { group: 'Inventory', items: [
      { key: 'parts', label: 'Spare parts', icon: 'package' },
      { key: 'mrp', label: 'MRP', icon: 'calculator' }]
    },
    { group: 'Finance & reports', items: [
      { key: 'billing', label: 'Billing', icon: 'receipt' },
      { key: 'reports', label: 'Reports', icon: 'file-text' }]
    },
    { group: 'Tools', items: [
      { key: 'waze', label: 'Waze navigation', icon: 'map' },
      { key: 'settings', label: 'Settings', icon: 'settings' }]
    }
  ];

  const ROUTES = {
    dashboard: { title: 'Dashboard', render: viewDashboard },
    vehicles: { title: 'Vehicle Management', render: crudView(CRUD.vehicles) },
    customers: { title: 'Customer Management', render: crudView(CRUD.customers) },
    complaints: { title: 'Complaint Reporting', render: crudView(CRUD.complaints) },
    inspections: { title: 'Vehicle Inspection', render: crudView(CRUD.inspections) },
    jobs: {
      title: 'Job Cards',
      render: (host, arg) => (arg ? viewJobDetail(host, arg) : crudView(CRUD.jobs)(host))
    },
    tracking: { title: 'Repair Tracking', render: viewTracking },
    mechanics: { title: 'Mechanic Management', render: crudView(CRUD.mechanics) },
    pm: { title: 'Preventive Maintenance', render: crudView(CRUD.pm) },
    history: { title: 'Service History', render: viewHistory },
    parts: { title: 'Spare Parts Inventory', render: crudView(CRUD.parts) },
    mrp: { title: 'Material Requirements Planning', render: viewMRP },
    billing: { title: 'Billing', render: viewBilling },
    reports: { title: 'Reports', render: viewReports },
    waze: { title: 'Waze Navigation', render: viewWaze },
    settings: { title: 'Settings', render: viewSettings }
  };

  function route() {
    if (!getSession()) return showLogin();
    showApp();
    const raw = (location.hash || '#/dashboard').replace(/^#\/?/, '');
    const [path, qs = ''] = raw.split('?');
    const params = new URLSearchParams(qs);
    const [key, arg] = path.split('/');
    const known = ROUTES[key] ? key : 'dashboard';
    const def = ROUTES[known];
    destroyCharts();
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === known));
    $('#topTitle').textContent = def.title;
    const view = $('#view');
    view.innerHTML = '';
    try {
      def.render(view, known === key ? arg : undefined, params);
    } catch (err) {
      console.error(err);
      view.innerHTML = `<div class="alert alert-danger">Something went wrong on this page: ${esc(err.message)}</div>`;
    }
    icons();
    window.scrollTo(0, 0);
    closeSidebar();
  }

  /* ---------- auth & shell ---------- */
  function getSession() {
    const u = localStorage.getItem(SESSION_KEY);
    return u && DB.users().some(x => x.username === u) ? u : null;
  }

  function showLogin() {
    $('#loginScreen').classList.remove('d-none');
    $('#appShell').classList.add('d-none');
    icons();
  }

  function showApp() {
    $('#loginScreen').classList.add('d-none');
    $('#appShell').classList.remove('d-none');
    $('#userName').textContent = getSession();
    $('#workshopName').textContent = DB.settings().workshopName;
  }

  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#backdrop').classList.remove('show');
  }

  function buildNav() {
    $('#nav').innerHTML = NAV.map(g => `<div class="nav-group">${g.group}</div>${g.items.map(i =>
      `<a class="nav-link" data-nav="${i.key}" href="#/${i.key}"><i data-lucide="${i.icon}"></i><span>${i.label}</span></a>`).join('')}`).join('');
  }

  function init() {
    buildNav();
    $('#loginForm').addEventListener('submit', e => {
      e.preventDefault();
      const f = e.target;
      const u = f.username.value.trim();
      const p = f.password.value;
      const ok = DB.users().find(x => x.username === u && x.password === p);
      f.username.classList.toggle('is-invalid', !u);
      f.password.classList.toggle('is-invalid', !p);
      if (!u || !p) return;
      if (!ok) {
        const box = $('#loginError');
        box.textContent = 'Invalid username or password.';
        box.classList.remove('d-none');
        return;
      }
      localStorage.setItem(SESSION_KEY, ok.username);
      $('#loginError').classList.add('d-none');
      f.reset();
      location.hash = '#/dashboard';
      route();
    });
    $('#logoutBtn').addEventListener('click', () => {
      localStorage.removeItem(SESSION_KEY);
      location.hash = '';
      route();
    });
    $('#menuBtn').addEventListener('click', () => {
      $('#sidebar').classList.toggle('open');
      $('#backdrop').classList.toggle('show');
    });
    $('#backdrop').addEventListener('click', closeSidebar);
    window.addEventListener('hashchange', route);
    route();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
