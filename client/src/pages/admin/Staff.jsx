import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { ErrorBox, Field, Modal, PageLoader, StatusBadge } from '../../components/ui.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { formatDate } from '../../utils/format.js';
import { PageHeader } from './AdminLayout.jsx';
import Attendance from './Attendance.jsx';

function StaffForm({ member, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: member?.name || '',
    username: member?.username || '',
    phone: member?.phone || '',
    email: member?.email || '',
    role: member?.role || 'WAITER',
    status: member?.status || 'ACTIVE',
    password: '',
  });
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    const body = { ...form };
    if (member && !body.password) delete body.password;
    try {
      if (member) await api.put(`/staff/${member.id}`, body);
      else await api.post('/staff', body);
      toast.success(member ? 'Staff member updated' : 'Staff member added');
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={member ? `Edit ${member.name}` : 'Add staff member'}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="staff-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="staff-form" onSubmit={save} className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Field label="Full name">
            <input className="input" value={form.name} onChange={set('name')} required maxLength={100} />
          </Field>
        </div>
        <Field label="Username">
          <input className="input" value={form.username} onChange={set('username')} required minLength={3} maxLength={50} autoComplete="off" />
        </Field>
        <Field label={member ? 'New password' : 'Password'} hint={member ? 'Leave empty to keep the current one' : 'At least 8 characters'}>
          <input className="input" type="password" value={form.password} onChange={set('password')} required={!member} minLength={8} autoComplete="new-password" />
        </Field>
        <Field label="Phone">
          <input className="input" type="tel" value={form.phone} onChange={set('phone')} maxLength={20} />
        </Field>
        <Field label="Email">
          <input className="input" type="email" value={form.email} onChange={set('email')} maxLength={150} />
        </Field>
        <Field label="Role">
          <select className="input" value={form.role} onChange={set('role')}>
            <option value="WAITER">Waiter - takes & serves orders</option>
            <option value="COUNTER">Counter / cashier - billing, custom-price items</option>
            <option value="ADMIN">Admin - everything</option>
          </select>
        </Field>
        <Field label="Status">
          <select className="input" value={form.status} onChange={set('status')}>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive (cannot log in)</option>
          </select>
        </Field>
      </form>
    </Modal>
  );
}

export default function Staff() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'attendance' ? 'attendance' : 'team';
  const tabs = (
    <div className="mb-4 flex gap-1 border-b border-stone-200">
      {[
        ['team', 'Team', Users],
        ['attendance', 'Attendance', CalendarCheck],
      ].map(([v, label, Icon]) => (
        <button
          key={v}
          onClick={() => setParams(v === 'team' ? {} : { view: v })}
          className={`flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-semibold ${view === v ? 'border-brand text-brand-strong' : 'border-transparent text-stone-500'}`}
        >
          <Icon className="size-4" /> {label}
        </button>
      ))}
    </div>
  );
  if (view === 'attendance') {
    return (
      <div>
        <PageHeader title="Staff" subtitle="Check-ins, check-outs and days worked. Click any day to correct it." />
        {tabs}
        <Attendance />
      </div>
    );
  }
  return <Team tabs={tabs} />;
}

function Team({ tabs }) {
  const { user } = useAuth();
  const toast = useToast();
  const [staff, setStaff] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/staff');
      setStaff(data.staff);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (m) => {
    if (!window.confirm(`Delete ${m.name}'s account? Their past order history is kept. To pause access instead, set them to Inactive.`)) return;
    try {
      await api.delete(`/staff/${m.id}`);
      toast.success('Staff member deleted');
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (error && !staff) return <ErrorBox message={error} onRetry={load} />;
  if (!staff) return <PageLoader />;

  return (
    <div>
      <PageHeader title="Staff" subtitle="Waiters and admins who can log in. Passwords are stored securely hashed.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus className="size-4" /> Add staff
        </button>
      </PageHeader>
      {tabs}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-stone-50 text-left text-xs tracking-wide text-stone-500 uppercase">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Username</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Added</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {staff.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-3 font-semibold">
                  {m.name} {m.id === user.id && <span className="text-xs font-normal text-stone-400">(you)</span>}
                </td>
                <td className="px-4 py-3 text-stone-600">@{m.username}</td>
                <td className="px-4 py-3 text-stone-600">{m.phone || '-'}</td>
                <td className="px-4 py-3">
                  <span
                    className={`chip ${
                      m.role === 'ADMIN' ? 'bg-brand/10 text-brand-strong' : m.role === 'COUNTER' ? 'bg-sky-100 text-sky-800' : 'bg-stone-100 text-stone-700'
                    }`}
                  >
                    {{ ADMIN: 'Admin', COUNTER: 'Counter', WAITER: 'Waiter' }[m.role]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={m.status} />
                </td>
                <td className="px-4 py-3 text-stone-500">{formatDate(m.createdAt)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button className="btn btn-ghost btn-sm" onClick={() => setEditing(m)} aria-label="Edit">
                    <Pencil className="size-4" />
                  </button>
                  {m.id !== user.id && (
                    <button className="btn btn-ghost btn-sm text-red-600" onClick={() => remove(m)} aria-label="Delete">
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <StaffForm
          member={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}
