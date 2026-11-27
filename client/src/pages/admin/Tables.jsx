import { useCallback, useEffect, useState } from 'react';
import { Download, Pencil, Plus, Printer, QrCode, RefreshCw, ReceiptText, Trash2, Users } from 'lucide-react';
import BillModal from '../../components/BillModal.jsx';
import { EmptyState, ErrorBox, Field, Modal, PageLoader, StatusBadge } from '../../components/ui.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { useSocketEvent } from '../../services/socket.js';
import { PageHeader } from './AdminLayout.jsx';

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Opens a print-ready sheet of QR cards. */
function printQrCodes(codes, cafeName) {
  const w = window.open('', '_blank');
  if (!w) return false;
  const cards = codes
    .map(
      (c) => `<div class="card"><h2>${escapeHtml(cafeName)}</h2><img src="${c.dataUrl}" alt=""/><p class="t">TABLE ${escapeHtml(c.tableNumber)}</p><p class="s">Scan to see the menu &amp; order</p></div>`,
    )
    .join('');
  w.document.write(`<!doctype html><html><head><title>Table QR codes</title><style>
    body{font-family:system-ui,sans-serif;margin:0;padding:16px}
    .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
    .card{border:2px dashed #bbb;border-radius:16px;padding:16px;text-align:center;break-inside:avoid}
    .card img{width:220px;height:220px}
    h2{margin:4px 0 0;font-size:18px}.t{font-size:26px;font-weight:800;letter-spacing:3px;margin:4px 0}.s{margin:0;color:#555;font-size:13px}
    @media print{body{padding:0}}
  </style></head><body><div class="grid">${cards}</div></body></html>`);
  w.document.close();
  w.onload = () => {
    w.focus();
    w.print();
  };
  return true;
}

function TableForm({ table, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ tableNumber: table?.tableNumber || '', capacity: table?.capacity || 4, status: table?.status || 'ACTIVE' });
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { ...form, capacity: Number(form.capacity) };
      if (table) await api.put(`/tables/${table.id}`, body);
      else await api.post('/tables', body);
      toast.success(table ? 'Table updated' : 'Table added - its QR code is ready');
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
      title={table ? `Edit table ${table.tableNumber}` : 'Add table'}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="table-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="table-form" onSubmit={save} className="grid grid-cols-2 gap-3">
        <Field label="Table number / name">
          <input className="input" value={form.tableNumber} onChange={set('tableNumber')} required maxLength={20} placeholder="e.g. 09" autoFocus />
        </Field>
        <Field label="Seats">
          <input className="input" type="number" min="1" max="50" value={form.capacity} onChange={set('capacity')} />
        </Field>
        <div className="col-span-2">
          <Field label="Status" hint="Only Active tables accept new orders.">
            <select className="input" value={form.status} onChange={set('status')}>
              <option value="ACTIVE">Active</option>
              <option value="CLEANING">Cleaning</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function QrModal({ table, onClose }) {
  const toast = useToast();
  const { settings } = useSettings();
  const [qr, setQr] = useState(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    api
      .get(`/tables/${table.id}/qr`)
      .then(({ data }) => setQr(data))
      .catch((err) => toast.error(errorMessage(err)));
  }, [table.id, toast]);

  const regenerate = async () => {
    try {
      const { data } = await api.post(`/tables/${table.id}/qr/regenerate`);
      setQr(data);
      setConfirming(false);
      toast.success('New QR code created. Print it and replace the old one.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const download = () => {
    const a = document.createElement('a');
    a.href = qr.dataUrl;
    a.download = `table-${table.tableNumber}-qr.png`;
    a.click();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Table ${table.tableNumber} QR code`}
      footer={
        qr && (
          <>
            <button className="btn btn-ghost text-red-600" onClick={() => setConfirming(true)}>
              <RefreshCw className="size-4" /> Regenerate
            </button>
            <button className="btn btn-secondary" onClick={download}>
              <Download className="size-4" /> PNG
            </button>
            <button className="btn btn-primary" onClick={() => printQrCodes([qr], settings.cafeName) || toast.error('Allow pop-ups to print.')}>
              <Printer className="size-4" /> Print
            </button>
          </>
        )
      }
    >
      {!qr ? (
        <PageLoader />
      ) : (
        <div className="text-center">
          <img src={qr.dataUrl} alt={`QR code for table ${table.tableNumber}`} className="mx-auto size-64" />
          <p className="mt-2 text-xl font-bold tracking-widest">TABLE {table.tableNumber}</p>
          <p className="mt-2 text-xs break-all text-stone-500">{qr.url}</p>
          <a href={qr.url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold text-brand-strong">
            Open as a customer →
          </a>
          {confirming && (
            <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-left text-sm text-red-800">
              <p>The QR code currently on this table will stop working straight away. You will need to print and place the new one.</p>
              <div className="mt-3 flex justify-end gap-2">
                <button className="btn btn-secondary btn-sm" onClick={() => setConfirming(false)}>
                  Cancel
                </button>
                <button className="btn btn-danger btn-sm" onClick={regenerate}>
                  Regenerate QR
                </button>
              </div>
            </div>
          )}
          {qr.url.includes('localhost') && (
            <p className="mt-4 rounded-xl bg-amber-50 p-3 text-left text-xs text-amber-800">
              This QR points to <strong>localhost</strong>, which phones cannot open. Open the admin panel using your computer’s network address
              (shown by the client terminal as “Network”), or set PUBLIC_APP_URL in server/.env, then print the codes.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

export default function Tables() {
  const toast = useToast();
  const { settings } = useSettings();
  const [tables, setTables] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);
  const [qrTable, setQrTable] = useState(null);
  const [billId, setBillId] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/tables');
      setTables(data.tables);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent('order:new', load);
  useSocketEvent('order:updated', load);

  const printAll = async () => {
    try {
      const { data } = await api.get('/tables/qr');
      if (!data.codes.length) return toast.info('No active tables to print');
      if (!printQrCodes(data.codes, settings.cafeName)) toast.error('Allow pop-ups to print.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const tableBill = async (t) => {
    try {
      const { data } = await api.post('/bills', { tableId: t.id });
      setBillId(data.bill.id);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const remove = async (t) => {
    if (!window.confirm(`Delete table ${t.tableNumber}? Its QR code will stop working.`)) return;
    try {
      await api.delete(`/tables/${t.id}`);
      toast.success('Table deleted');
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (error && !tables) return <ErrorBox message={error} onRetry={load} />;
  if (!tables) return <PageLoader />;

  return (
    <div>
      <PageHeader title="Tables & QR codes" subtitle="Each table has its own QR code. Customers scan it to order for that table.">
        <button className="btn btn-secondary" onClick={printAll}>
          <Printer className="size-4" /> Print all QR codes
        </button>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus className="size-4" /> Add table
        </button>
      </PageHeader>
      {!tables.length ? (
        <EmptyState icon={QrCode} title="No tables yet">Add your café tables to generate their QR codes.</EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {tables.map((t) => (
            <div key={t.id} className="card p-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-semibold tracking-widest text-stone-500 uppercase">Table</p>
                  <p className="font-display text-3xl font-bold">{t.tableNumber}</p>
                </div>
                <StatusBadge status={t.status} />
              </div>
              <p className="mt-1 flex items-center gap-1 text-sm text-stone-500">
                <Users className="size-3.5" /> {t.capacity} seats
                {t.activeOrders > 0 && <span className="ml-2 chip bg-violet-100 text-violet-800">{t.activeOrders} active</span>}
              </p>
              {t.unpaidOrders > 0 && (
                <button className="btn btn-secondary btn-sm mt-3 w-full border-amber-300 bg-amber-50 text-amber-900" onClick={() => tableBill(t)}>
                  <ReceiptText className="size-3.5" /> Bill table ({t.unpaidOrders} unpaid order{t.unpaidOrders > 1 ? 's' : ''})
                </button>
              )}
              <div className="mt-3 flex gap-1 border-t border-stone-100 pt-3">
                <button className="btn btn-secondary btn-sm flex-1" onClick={() => setQrTable(t)}>
                  <QrCode className="size-3.5" /> QR code
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setEditing(t)} aria-label="Edit">
                  <Pencil className="size-4" />
                </button>
                <button className="btn btn-ghost btn-sm text-red-600" onClick={() => remove(t)} aria-label="Delete">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <TableForm
          table={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {qrTable && <QrModal table={qrTable} onClose={() => setQrTable(null)} />}
      {billId && <BillModal billId={billId} onClose={() => setBillId(null)} onChanged={load} />}
    </div>
  );
}
