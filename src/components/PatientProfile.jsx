import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, fetchAllRows } from '../lib/supabaseClient';
import { formatDateDMY, formatTime12h } from '../lib/formatters';
import { can } from '../permissions';
import { isPermissionError } from '../lib/permissionErrors';
import { paymentMethodLabel } from '../constants/paymentMethods';
import InvoiceView from './InvoiceView';

const todayISO = () => new Date().toISOString().slice(0, 10);
const pkr = (n) => 'PKR ' + Number(n || 0).toLocaleString('en-PK');
const errText = (error) => (isPermissionError(error) ? "You don't have permission to do that" : error.message);

const PLAN_STATUS = {
  planned: 'Planned',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function useDoctors() {
  const [doctors, setDoctors] = useState([]);
  useEffect(() => {
    supabase.from('doctors').select('id, name').eq('active', true).order('name').then(({ data }) => setDoctors(data || []));
  }, []);
  return doctors;
}

// ───────────────────────── Bio ─────────────────────────
function BioTab({ patient, onEditPatient }) {
  const [appts, setAppts] = useState(null);

  useEffect(() => {
    if (!patient.phone) { setAppts([]); return; }
    supabase
      .from('appointments')
      .select('id, appointment_date, appointment_time, status, notes, doctors(name)')
      .eq('patient_phone', patient.phone)
      .order('appointment_date', { ascending: false })
      .limit(8)
      .then(({ data, error }) => {
        if (error) console.error(error.message);
        setAppts(data || []);
      });
  }, [patient.phone]);

  return (
    <div>
      <div className="profile-bio-grid">
        <div className="modal-field"><span className="label">Name</span><span className="value">{patient.name}</span></div>
        <div className="modal-field"><span className="label">Phone</span><span className="value">{patient.phone || '—'}</span></div>
        <div className="modal-field"><span className="label">Gender</span><span className="value">{patient.gender || 'Not recorded'}</span></div>
        <div className="modal-field"><span className="label">Age</span><span className="value">{patient.age != null ? patient.age : '—'}</span></div>
        <div className="modal-field"><span className="label">Last visit</span><span className="value">{patient.last_visit_date ? formatDateDMY(patient.last_visit_date) : '—'}</span></div>
        <div className="modal-field"><span className="label">Last procedure</span><span className="value">{patient.last_procedure || '—'}</span></div>
      </div>
      {onEditPatient && (
        <button className="btn-secondary" style={{ marginTop: 14 }} onClick={onEditPatient}>Edit details</button>
      )}

      <h4 className="profile-section-title">Recent appointments</h4>
      {appts === null ? (
        <p className="profile-muted">Loading…</p>
      ) : appts.length === 0 ? (
        <p className="profile-muted">No appointments found for this phone number.</p>
      ) : (
        <table className="data-table">
          <thead><tr><th>Date</th><th>Time</th><th>Doctor</th><th>Status</th></tr></thead>
          <tbody>
            {appts.map((a) => (
              <tr key={a.id}>
                <td>{formatDateDMY(a.appointment_date)}</td>
                <td>{formatTime12h(a.appointment_time)}</td>
                <td>{a.doctors?.name || '—'}</td>
                <td><span className={`status-badge status-${a.status}`}>{String(a.status || '').replace('_', ' ')}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ───────────────────────── SOAP notes ─────────────────────────
function emptySoap() {
  return { note_date: todayISO(), doctor_id: '', subjective: '', objective: '', assessment: '', plan: '' };
}

function SoapTab({ patient, profile }) {
  const doctors = useDoctors();
  const [notes, setNotes] = useState(null);
  const [form, setForm] = useState(null); // null = closed; object = open
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canWrite = can(profile, 'soap.write');
  const canDelete = can(profile, 'soap.delete');

  const load = useCallback(() => {
    supabase
      .from('patient_soap_notes')
      .select('*, doctors(name)')
      .eq('patient_id', patient.patient_id)
      .order('note_date', { ascending: false })
      .order('created_at', { ascending: false })
      .then(({ data, error: e }) => {
        if (e) { setError(errText(e)); setNotes([]); return; }
        setNotes(data || []);
      });
  }, [patient.patient_id]);
  useEffect(load, [load]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e) {
    e.preventDefault();
    if (![form.subjective, form.objective, form.assessment, form.plan].some((x) => x.trim())) {
      setError('Write something in at least one of S, O, A or P.');
      return;
    }
    setSaving(true); setError('');
    const payload = {
      patient_id: patient.patient_id,
      note_date: form.note_date,
      doctor_id: form.doctor_id || null,
      subjective: form.subjective.trim() || null,
      objective: form.objective.trim() || null,
      assessment: form.assessment.trim() || null,
      plan: form.plan.trim() || null,
    };
    const { error: e2 } = editingId
      ? await supabase.from('patient_soap_notes').update(payload).eq('id', editingId)
      : await supabase.from('patient_soap_notes').insert(payload);
    setSaving(false);
    if (e2) { setError(errText(e2)); return; }
    setForm(null); setEditingId(null); load();
  }

  async function remove(n) {
    if (!window.confirm('Delete this SOAP note? This can\'t be undone.')) return;
    const { error: e } = await supabase.from('patient_soap_notes').delete().eq('id', n.id);
    if (e) { alert(errText(e)); return; }
    load();
  }

  function startEdit(n) {
    setEditingId(n.id);
    setForm({
      note_date: n.note_date, doctor_id: n.doctor_id || '',
      subjective: n.subjective || '', objective: n.objective || '',
      assessment: n.assessment || '', plan: n.plan || '',
    });
    setError('');
  }

  return (
    <div>
      {canWrite && !form && (
        <button className="btn-primary" onClick={() => { setForm(emptySoap()); setEditingId(null); setError(''); }}>+ Add SOAP note</button>
      )}

      {form && (
        <form className="profile-form" onSubmit={save}>
          <h4 style={{ margin: '0 0 10px' }}>{editingId ? 'Edit SOAP note' : 'New SOAP note'}</h4>
          {error && <div className="error-text">{error}</div>}
          <div className="filters-row">
            <div className="filter-field">
              <label>Date</label>
              <input type="date" value={form.note_date} onChange={(e) => set('note_date', e.target.value)} required />
            </div>
            <div className="filter-field">
              <label>Doctor</label>
              <select value={form.doctor_id} onChange={(e) => set('doctor_id', e.target.value)}>
                <option value="">Not specified</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          </div>
          {[
            ['subjective', 'S — Subjective', "What the patient reports: complaint, history, symptoms"],
            ['objective', 'O — Objective', 'What you find: examination, vitals, test results'],
            ['assessment', 'A — Assessment', 'Diagnosis / clinical impression'],
            ['plan', 'P — Plan', 'Treatment, prescriptions, follow-up'],
          ].map(([key, label, hint]) => (
            <div className="profile-field" key={key}>
              <label>{label}</label>
              <textarea rows={3} placeholder={hint} value={form[key]} onChange={(e) => set(key, e.target.value)} />
            </div>
          ))}
          <button type="submit" className="btn-primary" disabled={saving} style={{ marginRight: 8 }}>{saving ? 'Saving…' : 'Save note'}</button>
          <button type="button" className="btn-secondary" onClick={() => { setForm(null); setEditingId(null); setError(''); }}>Cancel</button>
        </form>
      )}

      {!form && error && <div className="error-text" style={{ marginTop: 10 }}>{error}</div>}

      {notes === null ? (
        <p className="profile-muted">Loading…</p>
      ) : notes.length === 0 ? (
        <div className="empty-state">No SOAP notes yet.</div>
      ) : (
        notes.map((n) => (
          <div className="soap-card" key={n.id}>
            <div className="soap-card-head">
              <strong>{formatDateDMY(n.note_date)}</strong>
              <span className="profile-muted">{n.doctors?.name || ''}</span>
              <span style={{ marginLeft: 'auto' }}>
                {canWrite && <button className="btn-secondary" onClick={() => startEdit(n)}>Edit</button>}{' '}
                {canDelete && <button className="btn-danger-outline" onClick={() => remove(n)}>Delete</button>}
              </span>
            </div>
            {[['S', n.subjective], ['O', n.objective], ['A', n.assessment], ['P', n.plan]].map(([k, v]) =>
              v ? (
                <div className="soap-row" key={k}>
                  <span className="soap-letter">{k}</span>
                  <span className="soap-text">{v}</span>
                </div>
              ) : null
            )}
          </div>
        ))
      )}
    </div>
  );
}

// ───────────────────────── Treatment plan ─────────────────────────
function emptyPlan() {
  return { title: '', details: '', planned_cost: '', planned_date: '', doctor_id: '', status: 'planned' };
}

function PlanTab({ patient, profile }) {
  const doctors = useDoctors();
  const [plans, setPlans] = useState(null);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canWrite = can(profile, 'plan.write');
  const canDelete = can(profile, 'plan.delete');

  const load = useCallback(() => {
    supabase
      .from('patient_treatment_plans')
      .select('*, doctors(name)')
      .eq('patient_id', patient.patient_id)
      .order('created_at', { ascending: false })
      .then(({ data, error: e }) => {
        if (e) { setError(errText(e)); setPlans([]); return; }
        setPlans(data || []);
      });
  }, [patient.patient_id]);
  useEffect(load, [load]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const totals = useMemo(() => {
    const live = (plans || []).filter((p) => p.status !== 'cancelled');
    return {
      all: live.reduce((a, p) => a + Number(p.planned_cost || 0), 0),
      done: live.filter((p) => p.status === 'completed').reduce((a, p) => a + Number(p.planned_cost || 0), 0),
    };
  }, [plans]);

  async function save(e) {
    e.preventDefault();
    setSaving(true); setError('');
    const payload = {
      patient_id: patient.patient_id,
      title: form.title.trim(),
      details: form.details.trim() || null,
      planned_cost: form.planned_cost === '' ? 0 : Number(form.planned_cost),
      planned_date: form.planned_date || null,
      doctor_id: form.doctor_id || null,
      status: form.status,
    };
    const { error: e2 } = editingId
      ? await supabase.from('patient_treatment_plans').update(payload).eq('id', editingId)
      : await supabase.from('patient_treatment_plans').insert(payload);
    setSaving(false);
    if (e2) { setError(errText(e2)); return; }
    setForm(null); setEditingId(null); load();
  }

  async function changeStatus(p, status) {
    const { error: e } = await supabase.from('patient_treatment_plans').update({ status }).eq('id', p.id);
    if (e) { setError(errText(e)); return; }
    load();
  }

  async function remove(p) {
    if (!window.confirm(`Delete "${p.title}"? This can't be undone.`)) return;
    const { error: e } = await supabase.from('patient_treatment_plans').delete().eq('id', p.id);
    if (e) { alert(errText(e)); return; }
    load();
  }

  function startEdit(p) {
    setEditingId(p.id);
    setForm({
      title: p.title, details: p.details || '', planned_cost: String(p.planned_cost ?? ''),
      planned_date: p.planned_date || '', doctor_id: p.doctor_id || '', status: p.status,
    });
    setError('');
  }

  return (
    <div>
      {canWrite && !form && (
        <button className="btn-primary" onClick={() => { setForm(emptyPlan()); setEditingId(null); setError(''); }}>+ Add treatment</button>
      )}

      {form && (
        <form className="profile-form" onSubmit={save}>
          <h4 style={{ margin: '0 0 10px' }}>{editingId ? 'Edit treatment' : 'New treatment'}</h4>
          {error && <div className="error-text">{error}</div>}
          <div className="filters-row">
            <div className="filter-field" style={{ flex: 1, minWidth: 220 }}>
              <label>Treatment / procedure</label>
              <input style={{ width: '100%' }} value={form.title} onChange={(e) => set('title', e.target.value)} required />
            </div>
            <div className="filter-field">
              <label>Planned cost (PKR)</label>
              <input type="number" min="0" value={form.planned_cost} onChange={(e) => set('planned_cost', e.target.value)} />
            </div>
            <div className="filter-field">
              <label>Planned date</label>
              <input type="date" value={form.planned_date} onChange={(e) => set('planned_date', e.target.value)} />
            </div>
            <div className="filter-field">
              <label>Doctor</label>
              <select value={form.doctor_id} onChange={(e) => set('doctor_id', e.target.value)}>
                <option value="">Not specified</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="filter-field">
              <label>Status</label>
              <select value={form.status} onChange={(e) => set('status', e.target.value)}>
                {Object.entries(PLAN_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div className="profile-field">
            <label>Details</label>
            <textarea rows={3} value={form.details} onChange={(e) => set('details', e.target.value)} placeholder="Teeth / area, sessions, notes" />
          </div>
          <button type="submit" className="btn-primary" disabled={saving} style={{ marginRight: 8 }}>{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" className="btn-secondary" onClick={() => { setForm(null); setEditingId(null); setError(''); }}>Cancel</button>
        </form>
      )}

      {!form && error && <div className="error-text" style={{ marginTop: 10 }}>{error}</div>}

      {plans === null ? (
        <p className="profile-muted">Loading…</p>
      ) : plans.length === 0 ? (
        <div className="empty-state">No treatment plan yet.</div>
      ) : (
        <>
          <div className="profile-tiles">
            <div className="profile-tile"><span>Total planned</span><strong>{pkr(totals.all)}</strong></div>
            <div className="profile-tile"><span>Completed</span><strong>{pkr(totals.done)}</strong></div>
            <div className="profile-tile"><span>Remaining</span><strong>{pkr(totals.all - totals.done)}</strong></div>
          </div>
          <table className="data-table">
            <thead><tr><th>Treatment</th><th>Doctor</th><th>Planned</th><th>Cost</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.title}</strong>
                    {p.details && <div className="profile-muted" style={{ fontSize: 12 }}>{p.details}</div>}
                  </td>
                  <td>{p.doctors?.name || '—'}</td>
                  <td>{p.planned_date ? formatDateDMY(p.planned_date) : '—'}</td>
                  <td>{pkr(p.planned_cost)}</td>
                  <td>
                    {canWrite ? (
                      <select value={p.status} onChange={(e) => changeStatus(p, e.target.value)}>
                        {Object.entries(PLAN_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    ) : PLAN_STATUS[p.status]}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {canWrite && <button className="btn-secondary" onClick={() => startEdit(p)}>Edit</button>}{' '}
                    {canDelete && <button className="btn-danger-outline" onClick={() => remove(p)}>Delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

// ───────────────────────── Billing ─────────────────────────
function BillingTab({ patient, profile, highlightInvoiceId }) {
  const [invoices, setInvoices] = useState(null);
  const [pending, setPending] = useState(null);
  const [invoiceEntry, setInvoiceEntry] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canViewPending = can(profile, 'pending.view');
  const canWrite = can(profile, 'pending.write');
  const canDelete = can(profile, 'pending.delete');

  const loadInvoices = useCallback(async () => {
    // Bills are tied to a patient by phone number. Older bills have no phone
    // saved (empty or null), so those are matched by exact name as well —
    // but a bill carrying a DIFFERENT phone is someone else with the same name.
    const byPhone = patient.phone
      ? await fetchAllRows(() => supabase.from('billing').select('*, doctors(name, color_hex)').eq('patient_phone', patient.phone).order('id'))
      : { data: [], error: null };
    // Names are compared ignoring case, spaces at the ends and doubled spaces,
    // so "Ayesha " or "ayesha" on a bill still belongs to "Ayesha".
    const norm = (s) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const escaped = (patient.name || '').trim().replace(/[\\%_]/g, (c) => '\\' + c);
    const byName = await fetchAllRows(() => supabase.from('billing').select('*, doctors(name, color_hex)').ilike('patient_name', `%${escaped}%`).order('id'));
    const e = byPhone.error || byName.error;
    if (e) { setError(errText(e)); setInvoices([]); return; }
    const seen = new Set();
    const nameMatches = byName.data.filter((b) => norm(b.patient_name) === norm(patient.name) && (!b.patient_phone || !b.patient_phone.trim()));
    const merged = [...byPhone.data, ...nameMatches]
      .filter((b) => (seen.has(b.id) ? false : seen.add(b.id)));
    // The invoice the user clicked must always be shown, even if its name or
    // phone doesn't line up exactly with the patient record.
    if (highlightInvoiceId && !merged.some((b) => String(b.id) === String(highlightInvoiceId))) {
      const { data: hb } = await supabase.from('billing').select('*, doctors(name, color_hex)').eq('id', highlightInvoiceId).maybeSingle();
      if (hb) merged.push(hb);
    }
    merged.sort((x, y) => (x.billing_date < y.billing_date ? 1 : x.billing_date > y.billing_date ? -1 : 0));
    setInvoices(merged);
  }, [patient.phone, patient.name, highlightInvoiceId]);

  const loadPending = useCallback(() => {
    if (!canViewPending) { setPending([]); return; }
    supabase
      .from('patient_pending_payments')
      .select('*')
      .eq('patient_id', patient.patient_id)
      .order('created_at', { ascending: false })
      .then(({ data, error: e }) => {
        if (e) { setError(errText(e)); setPending([]); return; }
        setPending(data || []);
      });
  }, [patient.patient_id, canViewPending]);

  useEffect(() => { loadInvoices(); loadPending(); }, [loadInvoices, loadPending]);

  const totals = useMemo(() => {
    const inv = invoices || [];
    const paid = inv.reduce((a, b) => a + Number(b.amount || 0), 0);
    const invoiceBalance = inv.reduce((a, b) => a + (b.billed_amount && b.billed_amount > b.amount ? b.billed_amount - b.amount : 0), 0);
    const owed = (pending || []).filter((p) => p.status === 'pending').reduce((a, p) => a + Number(p.amount), 0);
    return { paid, invoiceBalance, owed };
  }, [invoices, pending]);

  async function addPending(e) {
    e.preventDefault();
    setSaving(true); setError('');
    const { error: e2 } = await supabase.from('patient_pending_payments').insert({
      patient_id: patient.patient_id,
      description: form.description.trim(),
      amount: Number(form.amount),
      due_date: form.due_date || null,
    });
    setSaving(false);
    if (e2) { setError(errText(e2)); return; }
    setForm(null); loadPending();
  }

  async function settle(p, status) {
    let note = null;
    if (status === 'paid') {
      note = window.prompt('Optional note (e.g. "paid cash at reception, invoice 26-1234"):', '');
      if (note === null) return;
    } else if (!window.confirm('Mark this pending payment as cancelled?')) return;
    const { error: e } = await supabase
      .from('patient_pending_payments')
      .update({ status, settled_at: new Date().toISOString(), settled_note: note || null })
      .eq('id', p.id);
    if (e) { setError(errText(e)); return; }
    loadPending();
  }

  async function removePending(p) {
    if (!window.confirm('Delete this pending payment? This can\'t be undone.')) return;
    const { error: e } = await supabase.from('patient_pending_payments').delete().eq('id', p.id);
    if (e) { alert(errText(e)); return; }
    loadPending();
  }

  return (
    <div>
      {error && <div className="error-text">{error}</div>}
      <div className="profile-tiles">
        <div className="profile-tile"><span>Total paid</span><strong>{pkr(totals.paid)}</strong></div>
        <div className="profile-tile"><span>Invoice balances</span><strong style={{ color: totals.invoiceBalance ? 'var(--red)' : undefined }}>{pkr(totals.invoiceBalance)}</strong></div>
        {canViewPending && (
          <div className="profile-tile"><span>Pending payments</span><strong style={{ color: totals.owed ? 'var(--red)' : undefined }}>{pkr(totals.owed)}</strong></div>
        )}
      </div>

      <h4 className="profile-section-title">Invoices</h4>
      {invoices === null ? (
        <p className="profile-muted">Loading…</p>
      ) : invoices.length === 0 ? (
        <div className="empty-state">No invoices for this patient yet.</div>
      ) : (
        <table className="data-table">
          <thead><tr><th>Ref No.</th><th>Date</th><th>Service</th><th>Doctor</th><th>Method</th><th>Amount</th><th></th></tr></thead>
          <tbody>
            {invoices.map((b) => (
              <tr key={b.id} className={highlightInvoiceId && String(b.id) === String(highlightInvoiceId) ? 'profile-row-highlight' : ''} ref={highlightInvoiceId && String(b.id) === String(highlightInvoiceId) ? (el) => el && el.scrollIntoView({ block: 'center' }) : undefined}>
                <td>{b.invoice_ref || '—'}</td>
                <td>{formatDateDMY(b.billing_date)}</td>
                <td>{b.service || '—'}</td>
                <td>{b.doctors?.name || '—'}</td>
                <td>{paymentMethodLabel(b.payment_method)}</td>
                <td>
                  {pkr(b.amount)}
                  {b.billed_amount && b.billed_amount > b.amount && (
                    <div style={{ fontSize: 11, color: 'var(--red)', fontWeight: 700 }}>Balance: {pkr(b.billed_amount - b.amount)}</div>
                  )}
                </td>
                <td><button className="btn-secondary" onClick={() => setInvoiceEntry(b)}>Print</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {canViewPending && (
        <>
          <h4 className="profile-section-title">Pending payments</h4>
          <p className="profile-muted" style={{ marginTop: 0 }}>A reminder of what this patient still owes. It isn't revenue — record the actual payment in Billing, then mark it paid here.</p>
          {canWrite && !form && (
            <button className="btn-primary" onClick={() => { setForm({ description: '', amount: '', due_date: '' }); setError(''); }}>+ Add pending payment</button>
          )}
          {form && (
            <form className="profile-form" onSubmit={addPending}>
              <div className="filters-row">
                <div className="filter-field" style={{ flex: 1, minWidth: 220 }}>
                  <label>For what</label>
                  <input style={{ width: '100%' }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required placeholder="e.g. Remaining balance, crown fitting" />
                </div>
                <div className="filter-field">
                  <label>Amount (PKR)</label>
                  <input type="number" min="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
                </div>
                <div className="filter-field">
                  <label>Due date</label>
                  <input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
                </div>
              </div>
              <button type="submit" className="btn-primary" disabled={saving} style={{ marginRight: 8 }}>{saving ? 'Saving…' : 'Save'}</button>
              <button type="button" className="btn-secondary" onClick={() => { setForm(null); setError(''); }}>Cancel</button>
            </form>
          )}
          {pending === null ? (
            <p className="profile-muted">Loading…</p>
          ) : pending.length === 0 ? (
            <div className="empty-state">Nothing pending.</div>
          ) : (
            <table className="data-table">
              <thead><tr><th>For</th><th>Amount</th><th>Due</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {pending.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.description}
                      {p.settled_note && <div className="profile-muted" style={{ fontSize: 12 }}>{p.settled_note}</div>}
                    </td>
                    <td>{pkr(p.amount)}</td>
                    <td>{p.due_date ? formatDateDMY(p.due_date) : '—'}</td>
                    <td>
                      <span className={`status-badge ${p.status === 'paid' ? 'status-completed' : p.status === 'cancelled' ? 'status-cancelled' : 'status-no_show'}`}>{p.status}</span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {canWrite && p.status === 'pending' && (
                        <>
                          <button className="btn-secondary" onClick={() => settle(p, 'paid')}>Mark paid</button>{' '}
                          <button className="btn-secondary" onClick={() => settle(p, 'cancelled')}>Cancel</button>{' '}
                        </>
                      )}
                      {canDelete && <button className="btn-danger-outline" onClick={() => removePending(p)}>Delete</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {invoiceEntry && <InvoiceView entry={invoiceEntry} autoPrint={false} onClose={() => setInvoiceEntry(null)} />}
    </div>
  );
}

// ───────────────────────── The window ─────────────────────────
export default function PatientProfile({ patient, profile, initialTab = 'bio', highlightInvoiceId = null, onEditPatient, onClose }) {
  const tabs = useMemo(() => {
    const t = [{ key: 'bio', label: 'Bio' }];
    if (can(profile, 'soap.view')) t.push({ key: 'soap', label: 'SOAP Notes' });
    if (can(profile, 'plan.view')) t.push({ key: 'plan', label: 'Treatment Plan' });
    t.push({ key: 'billing', label: 'Billing' });
    return t;
  }, [profile]);
  const [tab, setTab] = useState(tabs.some((t) => t.key === initialTab) ? initialTab : 'bio');

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="profile-modal" onClick={(e) => e.stopPropagation()}>
        <div className="profile-head">
          <div>
            <h3 style={{ margin: 0 }}>{patient.name}</h3>
            <div className="profile-muted">
              {[patient.phone, patient.age != null ? `${patient.age} yrs` : null, patient.gender].filter(Boolean).join(' · ')}
            </div>
          </div>
          <button className="btn-secondary" onClick={onClose}>Close</button>
        </div>
        <div className="profile-tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} className={'profile-tab' + (tab === t.key ? ' active' : '')} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="profile-body">
          {tab === 'bio' && <BioTab patient={patient} onEditPatient={onEditPatient} />}
          {tab === 'soap' && <SoapTab patient={patient} profile={profile} />}
          {tab === 'plan' && <PlanTab patient={patient} profile={profile} />}
          {tab === 'billing' && <BillingTab patient={patient} profile={profile} highlightInvoiceId={highlightInvoiceId} />}
        </div>
      </div>
    </div>
  );
}
