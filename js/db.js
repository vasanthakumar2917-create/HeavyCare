/* HeavyCare – LocalStorage data layer (no backend) */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HCDB = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const KEY = 'heavycare.v1';
  const PREFIX = {
    vehicles: 'VEH', customers: 'CUS', complaints: 'CMP', inspections: 'INS', mechanics: 'MEC',
    jobs: 'JOB', pm: 'PMS', parts: 'PRT', movements: 'MOV', invoices: 'INV'
  };
  const COLLECTIONS = Object.keys(PREFIX);

  const today = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const daysFromToday = n => {
    const d = new Date(today() + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  function defaultSettings() {
    return {
      workshopName: 'HeavyCare Workshop',
      workshopAddress: 'Ambattur Industrial Estate, Chennai',
      workshopPhone: '044-22345678',
      workshopGstin: '',
      gstRate: 18,
      labourRate: 850,
      currency: '₹'
    };
  }

  /** Demo data so every module has realistic records on first run. */
  function seed() {
    const s = {
      counters: {},
      settings: defaultSettings(),
      users: [{ username: 'admin', password: 'admin123', name: 'Workshop Admin' }],
      customers: [
        { id: 'CUS-0001', name: 'Ramesh Transports Pvt Ltd', phone: '9840012345', email: 'ops@rameshtransports.in', gstin: '33AABCR1234A1Z5', address: 'Sriperumbudur Road, Chennai' },
        { id: 'CUS-0002', name: 'Bharat Bus Services', phone: '9444098765', email: 'fleet@bharatbus.in', gstin: '', address: 'Koyambedu, Chennai' },
        { id: 'CUS-0003', name: 'Sri Murugan Logistics', phone: '9789054321', email: '', gstin: '', address: 'Oragadam, Chennai' }
      ],
      vehicles: [
        { id: 'VEH-0001', regNo: 'TN 01 AB 1234', type: 'Truck', make: 'Tata', model: 'Prima 4028', year: 2019, odometer: 185000, customerId: 'CUS-0001', status: 'Active' },
        { id: 'VEH-0002', regNo: 'TN 02 CD 5678', type: 'Bus', make: 'Ashok Leyland', model: 'Viking', year: 2018, odometer: 240500, customerId: 'CUS-0002', status: 'In Workshop' },
        { id: 'VEH-0003', regNo: 'TN 09 EF 9012', type: 'Lorry', make: 'Eicher', model: 'Pro 6025', year: 2021, odometer: 96000, customerId: 'CUS-0003', status: 'Active' },
        { id: 'VEH-0004', regNo: 'TN 10 GH 3456', type: 'Trailer', make: 'Krishna', model: '20 ft Container', year: 2016, odometer: 0, customerId: 'CUS-0003', status: 'Active' }
      ],
      mechanics: [
        { id: 'MEC-0001', name: 'Murugan S', skill: 'Engine', phone: '9003112233', status: 'Busy' },
        { id: 'MEC-0002', name: 'Selvam R', skill: 'Brakes', phone: '9003445566', status: 'Available' },
        { id: 'MEC-0003', name: 'Arun K', skill: 'Electrical', phone: '9003778899', status: 'Available' }
      ],
      parts: [
        { id: 'PRT-0001', code: 'OF-101', name: 'Oil filter (spin-on)', category: 'Filters', unit: 'Nos', stockQty: 12, reorderLevel: 10, unitCost: 320, sellPrice: 480, leadTimeDays: 3, supplier: 'FilterPro Traders' },
        { id: 'PRT-0002', code: 'BP-210', name: 'Brake pad set (front axle)', category: 'Brakes', unit: 'Set', stockQty: 3, reorderLevel: 8, unitCost: 2400, sellPrice: 3200, leadTimeDays: 5, supplier: 'Brake Works India' },
        { id: 'PRT-0003', code: 'AF-330', name: 'Air filter element', category: 'Filters', unit: 'Nos', stockQty: 20, reorderLevel: 5, unitCost: 540, sellPrice: 750, leadTimeDays: 3, supplier: 'FilterPro Traders' },
        { id: 'PRT-0004', code: 'EO-15W40', name: 'Engine oil 15W-40', category: 'Lubricants', unit: 'Litre', stockQty: 150, reorderLevel: 60, unitCost: 410, sellPrice: 520, leadTimeDays: 2, supplier: 'Lube Distributors' },
        { id: 'PRT-0005', code: 'BT-12V', name: 'Battery 12V 150Ah', category: 'Electrical', unit: 'Nos', stockQty: 2, reorderLevel: 4, unitCost: 6800, sellPrice: 8200, leadTimeDays: 7, supplier: 'Power Cell Co.' },
        { id: 'PRT-0006', code: 'CL-5LT', name: 'Coolant concentrate 5 L', category: 'Cooling', unit: 'Nos', stockQty: 25, reorderLevel: 10, unitCost: 380, sellPrice: 490, leadTimeDays: 2, supplier: 'Lube Distributors' }
      ],
      pm: [
        { id: 'PMS-0001', vehicleId: 'VEH-0001', task: 'Engine oil & filter service', intervalKm: 15000, intervalDays: 90, lastServiceKm: 170000, lastServiceDate: daysFromToday(-80), history: [] },
        { id: 'PMS-0002', vehicleId: 'VEH-0002', task: 'Brake inspection & pad check', intervalKm: 20000, intervalDays: 120, lastServiceKm: 225000, lastServiceDate: daysFromToday(-60), history: [] }
      ],
      complaints: [
        { id: 'CMP-0001', vehicleId: 'VEH-0002', customerId: 'CUS-0002', date: daysFromToday(-2), priority: 'High', status: 'Assigned', description: 'Brake pedal feels spongy on downhill stretches.', jobId: 'JOB-0002' },
        { id: 'CMP-0002', vehicleId: 'VEH-0003', customerId: 'CUS-0003', date: daysFromToday(-1), priority: 'Medium', status: 'Open', description: 'Engine knocking noise at idle.', jobId: '' }
      ],
      inspections: [
        { id: 'INS-0001', vehicleId: 'VEH-0003', date: daysFromToday(-3), odometer: 96000, brakes: 'OK', tyres: 'Defect', lights: 'OK', engineOil: 'OK', coolant: 'OK', battery: 'OK', notes: 'Front right tyre worn below limit.' }
      ],
      jobs: [
        {
          id: 'JOB-0001', vehicleId: 'VEH-0001', mechanicId: 'MEC-0001', openedOn: daysFromToday(-5), description: 'Engine oil & filter service',
          status: 'Completed', labourHours: 2, labourRate: 850,
          parts: [{ partId: 'PRT-0001', qty: 1, unitPrice: 480 }, { partId: 'PRT-0004', qty: 12, unitPrice: 520 }],
          timeline: [{ status: 'Created', at: new Date().toISOString(), note: 'Job card opened' }, { status: 'Completed', at: new Date().toISOString(), note: 'Service finished' }]
        },
        {
          id: 'JOB-0002', vehicleId: 'VEH-0002', mechanicId: 'MEC-0002', openedOn: daysFromToday(-2), description: 'Replace brake pads (front axle)',
          status: 'Waiting Parts', labourHours: 3, labourRate: 850,
          parts: [{ partId: 'PRT-0002', qty: 4, unitPrice: 3200 }],
          timeline: [{ status: 'Created', at: new Date().toISOString(), note: 'Opened from CMP-0001' }, { status: 'Waiting Parts', at: new Date().toISOString(), note: 'Pads on order' }]
        },
        {
          id: 'JOB-0003', vehicleId: 'VEH-0003', mechanicId: 'MEC-0003', openedOn: daysFromToday(-1), description: 'Electrical wiring and battery check',
          status: 'In Progress', labourHours: 1.5, labourRate: 850,
          parts: [{ partId: 'PRT-0005', qty: 1, unitPrice: 8200 }],
          timeline: [{ status: 'Created', at: new Date().toISOString(), note: 'Job card opened' }, { status: 'In Progress', at: new Date().toISOString(), note: 'Work started' }]
        }
      ],
      movements: [],
      invoices: []
    };
    COLLECTIONS.forEach(c => {
      s[c] = s[c] || [];
      s.counters[c] = s[c].length;
    });
    return s;
  }

  let state = null;

   const API = '/api/state';

  // Backend-la irundhu data edukkum. init() sync-ah irukanum, adhanaala sync request.
  function serverGet() {
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', API, false);
      xhr.send();
      if (xhr.status !== 200) return undefined;
      return JSON.parse(xhr.responseText); // server-la data illa na null
    } catch (e) {
      return undefined; // backend off-la irundha localStorage use aagum
    }
  }

  // Data-va backend-ku anuppum. Fail aanaalum app-ku effect illa.
  function serverPut(data) {
    try {
      fetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).catch(() => {});
    } catch (e) { /* ignore */ }
  }

  function save() {
    root.localStorage.setItem(KEY, JSON.stringify(state));
    serverPut(state);
  }
  function normalise(s) {
    const out = { ...s };
    COLLECTIONS.forEach(c => { if (!Array.isArray(out[c])) out[c] = []; });
    out.counters = out.counters || {};
    COLLECTIONS.forEach(c => { out.counters[c] = Math.max(out.counters[c] || 0, out[c].length); });
    out.settings = { ...defaultSettings(), ...(out.settings || {}) };
    out.users = Array.isArray(out.users) && out.users.length ? out.users : seed().users;
    return out;
  }

    function init() {
    let loaded = null;
    try { loaded = JSON.parse(root.localStorage.getItem(KEY) || 'null'); } catch (e) { loaded = null; }
    const fromServer = serverGet();
    if (fromServer && typeof fromServer === 'object' && fromServer.settings) loaded = fromServer;
    state = loaded ? normalise(loaded) : seed();
    save();
  }

  function nextId(col) {
    state.counters[col] = (state.counters[col] || 0) + 1;
    return `${PREFIX[col]}-${String(state.counters[col]).padStart(4, '0')}`;
  }

  const list = col => (state[col] || []).slice();
  const get = (col, id) => (state[col] || []).find(r => r.id === id);

  function insert(col, data) {
    const now = new Date().toISOString();
    const rec = { ...data, id: nextId(col), createdAt: now };
    state[col].push(rec);
    save();
    return rec;
  }

  function update(col, id, patch) {
    const i = state[col].findIndex(r => r.id === id);
    if (i < 0) throw new Error(`${id} was not found.`);
    state[col][i] = { ...state[col][i], ...patch, id, updatedAt: new Date().toISOString() };
    save();
    return state[col][i];
  }

  function remove(col, id) {
    state[col] = state[col].filter(r => r.id !== id);
    save();
  }

  const settings = () => state.settings;
  const saveSettings = patch => { state.settings = { ...state.settings, ...patch }; save(); return state.settings; };
  const users = () => state.users;
  const setUsers = u => { state.users = u; save(); };

  function exportAll() { return JSON.stringify(state, null, 2); }

  function importAll(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('The file is not valid JSON.'); }
    if (!data || typeof data !== 'object' || !data.settings || !Array.isArray(data.vehicles)) {
      throw new Error('This is not a HeavyCare backup file.');
    }
    state = normalise(data);
    save();
  }

  function resetAll() { state = seed(); save(); }

  init();

  return {
    COLLECTIONS, PREFIX, today, list, get, insert, update, remove,
    settings, saveSettings, users, setUsers, exportAll, importAll, resetAll
  };
});
