/* HeavyCare – pure business calculations (no DOM access, testable in Node) */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HCCalc = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const OPEN_JOB_STATUSES = ['Created', 'In Progress', 'Waiting Parts'];

  const round2 = n => Math.round((Number(n) || 0) * 100) / 100;

  /** Sum of qty × unitPrice over job part lines. */
  function partsTotal(lines) {
    return round2((lines || []).reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0));
  }

  /** Invoice: labour + parts = subtotal; minus discount = taxable; plus GST = total. */
  function computeInvoice(job, settings, discount = 0) {
    const labour = round2((Number(job.labourHours) || 0) * (Number(job.labourRate) || 0));
    const parts = partsTotal(job.parts);
    const subtotal = round2(labour + parts);
    const disc = round2(Number(discount) || 0);
    if (disc < 0) throw new Error('Discount cannot be negative.');
    if (disc > subtotal) throw new Error('Discount cannot exceed the subtotal.');
    const taxable = round2(subtotal - disc);
    const gstRate = Number(settings.gstRate ?? 18);
    const gst = round2((taxable * gstRate) / 100);
    return { labour, parts, subtotal, discount: disc, taxable, gstRate, gst, total: round2(taxable + gst) };
  }

  /** Lines whose required quantity exceeds available stock (aggregated per part). */
  function stockCheck(lines, parts) {
    const need = {};
    (lines || []).forEach(l => { need[l.partId] = (need[l.partId] || 0) + (Number(l.qty) || 0); });
    const byId = Object.fromEntries((parts || []).map(p => [p.id, p]));
    return Object.entries(need)
      .map(([partId, needed]) => {
        const p = byId[partId];
        const available = p ? Number(p.stockQty) || 0 : 0;
        return { partId, code: p ? p.code : partId, needed, available };
      })
      .filter(s => s.needed > s.available);
  }

  /**
   * Material Requirements Planning (net requirement method).
   * requirement = qty needed by open job cards
   * projected   = stock − requirement
   * shortage    = max(0, −projected)            → must be bought to cover open jobs
   * orderQty    = reorderLevel − projected      → when projected falls below reorder level
   */
  function computeMRP(parts, jobs) {
    const req = {};
    (jobs || [])
      .filter(j => OPEN_JOB_STATUSES.includes(j.status))
      .forEach(j => (j.parts || []).forEach(l => {
        req[l.partId] = (req[l.partId] || 0) + (Number(l.qty) || 0);
      }));
    return (parts || []).map(p => {
      const requirement = req[p.id] || 0;
      const stock = Number(p.stockQty) || 0;
      const reorder = Number(p.reorderLevel) || 0;
      const projected = stock - requirement;
      const shortage = Math.max(0, -projected);
      const orderQty = projected < reorder ? Math.ceil(reorder - projected) : 0;
      const status = shortage > 0 ? 'Shortage' : projected < reorder ? 'Reorder' : 'OK';
      return {
        partId: p.id, code: p.code, name: p.name, stock, requirement, projected, reorder,
        shortage, orderQty, leadTimeDays: Number(p.leadTimeDays) || 0, status
      };
    });
  }

  /**
   * Maintenance schedule status.
   * Overdue  : km remaining ≤ 0 or days remaining < 0
   * Due Soon : within 500 km or 7 days
   */
  function pmStatus(s, odometer, today) {
    const nextKm = s.intervalKm ? Number(s.lastServiceKm || 0) + Number(s.intervalKm) : null;
    let nextDate = null;
    if (s.intervalDays) {
      const d = new Date((s.lastServiceDate || today) + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() + Number(s.intervalDays));
      nextDate = d.toISOString().slice(0, 10);
    }
    const kmRemaining = nextKm === null ? null : nextKm - (Number(odometer) || 0);
    const daysRemaining = nextDate
      ? Math.round((Date.parse(nextDate + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000)
      : null;
    const overdue = (kmRemaining !== null && kmRemaining <= 0) || (daysRemaining !== null && daysRemaining < 0);
    const dueSoon = !overdue && ((kmRemaining !== null && kmRemaining <= 500) || (daysRemaining !== null && daysRemaining <= 7));
    return {
      nextKm, nextDate, kmRemaining, daysRemaining,
      status: overdue ? 'Overdue' : dueSoon ? 'Due Soon' : 'OK'
    };
  }

  return { OPEN_JOB_STATUSES, round2, partsTotal, computeInvoice, stockCheck, computeMRP, pmStatus };
});
