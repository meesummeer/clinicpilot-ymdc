import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase, fetchAllRows } from '../lib/supabaseClient';
import { formatDateDMY } from '../lib/formatters';
import PatientProfile from '../components/PatientProfile';

function emptyEditForm() {
  return { name: '', phone: '', gender: '', age: '' };
}

export default function Patients({ userEmail, profile }) {
  const canDelete = userEmail === 'meesummir@icloud.com';

  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  // selected = { patient, tab, invoiceId } while the profile window is open
  const [selected, setSelected] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const [editingPatient, setEditingPatient] = useState(null);
  const [editForm, setEditForm] = useState(emptyEditForm());
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  function loadPatients() {
    setLoading(true);
    fetchAllRows(() => supabase.from('patient_last_visit').select('*').order('patient_id'))
      .then(({ data, error }) => {
        if (error) console.error(error.message);
        setPatients(data || []);
        setLoading(false);
      });
  }

  useEffect(loadPatients, []);

  // Deep link from Billing: /patients?patient=<id>&tab=billing&invoice=<billing id>
  // opens that patient's profile on the requested tab.
  useEffect(() => {
    const wanted = searchParams.get('patient');
    if (!wanted || loading) return;
    const tab = searchParams.get('tab') || 'bio';
    const invoiceId = searchParams.get('invoice') || null;
    const found = patients.find((p) => p.patient_id === wanted);
    if (found) {
      setSelected({ patient: found, tab, invoiceId });
      setSearchParams({}, { replace: true });
      return;
    }
    // Not in the list (e.g. a brand-new patient): read the patient directly.
    supabase.from('patients').select('id, name, phone, gender, age').eq('id', wanted).maybeSingle().then(({ data }) => {
      if (data) setSelected({ patient: { ...data, patient_id: data.id }, tab, invoiceId });
      setSearchParams({}, { replace: true });
    });
  }, [searchParams, patients, loading, setSearchParams]);

  const sorted = useMemo(() => {
    return [...patients].sort((a, b) => {
      if (!a.last_visit_date && !b.last_visit_date) return 0;
      if (!a.last_visit_date) return 1;
      if (!b.last_visit_date) return -1;
      return a.last_visit_date < b.last_visit_date ? 1 : -1;
    });
  }, [patients]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (p) => p.name?.toLowerCase().includes(q) || p.phone?.toLowerCase().includes(q)
    );
  }, [sorted, search]);

  function openEdit(patient) {
    setEditingPatient(patient);
    setEditForm({
      name: patient.name || '',
      phone: patient.phone || '',
      gender: patient.gender || '',
      age: patient.age != null ? String(patient.age) : '',
    });
    setEditError('');
  }

  function closeEdit() {
    setEditingPatient(null);
    setEditForm(emptyEditForm());
    setEditError('');
  }

  function updateEditForm(field, value) {
    setEditForm((f) => ({ ...f, [field]: value }));
  }

  async function handleEditSubmit(e) {
    e.preventDefault();
    setEditSaving(true);
    setEditError('');

    const payload = {
      name: editForm.name,
      phone: editForm.phone,
      gender: editForm.gender || null,
      age: editForm.age ? parseInt(editForm.age, 10) : null,
    };

    const { error: updateError } = await supabase
      .from('patients')
      .update(payload)
      .eq('id', editingPatient.patient_id);

    setEditSaving(false);
    if (updateError) {
      setEditError(updateError.message);
      return;
    }
    closeEdit();
    loadPatients();
  }

  async function handleDelete(patient) {
    if (!window.confirm("Delete this patient record? This can't be undone.")) return;
    const { error: deleteError } = await supabase.from('patients').delete().eq('id', patient.patient_id);
    if (deleteError) {
      alert(deleteError.message);
      return;
    }
    loadPatients();
  }

  return (
    <div>
      <div className="card">
        <div className="filters-row" style={{ marginBottom: 0 }}>
          <div className="filter-field" style={{ minWidth: 260 }}>
            <label>Search</label>
            <input
              placeholder="Search by name or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '100%' }}
            />
          </div>
        </div>
      </div>

      {editingPatient && canDelete && (
        <form className="card" onSubmit={handleEditSubmit} style={{ borderTop: '4px solid var(--gold)' }}>
          <h3 style={{ marginTop: 0 }}>Edit Patient</h3>
          {editError && <div className="error-text">{editError}</div>}
          <div className="filters-row">
            <div className="filter-field">
              <label>Name</label>
              <input value={editForm.name} onChange={(e) => updateEditForm('name', e.target.value)} required />
            </div>
            <div className="filter-field">
              <label>Phone</label>
              <input value={editForm.phone} onChange={(e) => updateEditForm('phone', e.target.value)} required />
            </div>
            <div className="filter-field">
              <label>Gender</label>
              <select value={editForm.gender} onChange={(e) => updateEditForm('gender', e.target.value)}>
                <option value="">Select…</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="filter-field">
              <label>Age</label>
              <input
                type="number"
                min="0"
                value={editForm.age}
                onChange={(e) => updateEditForm('age', e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="btn-primary" disabled={editSaving} style={{ marginRight: 8 }}>
            {editSaving ? 'Saving…' : 'Save Changes'}
          </button>
          <button type="button" className="btn-secondary" onClick={closeEdit}>Cancel</button>
        </form>
      )}

      <div className="card">
        {loading ? (
          <p>Loading…</p>
        ) : filtered.length === 0 ? (
          <div className="empty-state">No patients yet.</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th><th>Phone</th><th>Age</th><th>Last Visit</th><th>Last Procedure</th>
                {canDelete && <th></th>}
                {canDelete && <th></th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.patient_id} style={{ cursor: 'pointer' }} onClick={() => setSelected({ patient: p, tab: 'bio', invoiceId: null })}>
                  <td>{p.name}</td>
                  <td>{p.phone || '—'}</td>
                  <td>{p.age != null ? p.age : '—'}</td>
                  <td>{p.last_visit_date ? formatDateDMY(p.last_visit_date) : '—'}</td>
                  <td>{p.last_procedure || '—'}</td>
                  {canDelete && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <button className="btn-secondary" onClick={() => openEdit(p)}>Edit</button>
                    </td>
                  )}
                  {canDelete && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <button className="btn-danger-outline" onClick={() => handleDelete(p)}>Delete</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <PatientProfile
          key={selected.patient.patient_id}
          patient={selected.patient}
          profile={profile}
          initialTab={selected.tab}
          highlightInvoiceId={selected.invoiceId}
          onEditPatient={canDelete ? () => { const p = selected.patient; setSelected(null); openEdit(p); window.scrollTo({ top: 0, behavior: 'smooth' }); } : undefined}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
