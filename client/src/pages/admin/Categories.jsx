import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { EmptyState, ErrorBox, Field, Modal, PageLoader, Toggle } from '../../components/ui.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { PageHeader } from './AdminLayout.jsx';

function CategoryForm({ category, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState(category?.name || '');
  const [description, setDescription] = useState(category?.description || '');
  const [saving, setSaving] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (category) await api.put(`/categories/${category.id}`, { name, description });
      else await api.post('/categories', { name, description });
      toast.success(category ? 'Category updated' : 'Category added');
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
      title={category ? 'Edit category' : 'Add category'}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="category-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="category-form" onSubmit={save} className="space-y-4">
        <Field label="Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="e.g. Tea" autoFocus />
        </Field>
        <Field label="Description (optional)">
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={255} />
        </Field>
      </form>
    </Modal>
  );
}

export default function Categories() {
  const toast = useToast();
  const [categories, setCategories] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/categories');
      setCategories(data.categories);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const move = async (index, dir) => {
    const list = [...categories];
    const [item] = list.splice(index, 1);
    list.splice(index + dir, 0, item);
    setCategories(list);
    try {
      await api.put('/categories/reorder', { ids: list.map((c) => c.id) });
    } catch (err) {
      toast.error(errorMessage(err));
      load();
    }
  };

  const setStatus = async (c, active) => {
    setCategories((list) => list.map((x) => (x.id === c.id ? { ...x, status: active ? 'ACTIVE' : 'INACTIVE' } : x)));
    try {
      await api.put(`/categories/${c.id}`, { status: active ? 'ACTIVE' : 'INACTIVE' });
    } catch (err) {
      toast.error(errorMessage(err));
      load();
    }
  };

  const remove = async (c) => {
    if (!window.confirm(`Delete the "${c.name}" category?`)) return;
    try {
      await api.delete(`/categories/${c.id}`);
      toast.success('Category deleted');
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (error && !categories) return <ErrorBox message={error} onRetry={load} />;
  if (!categories) return <PageLoader />;

  return (
    <div className="max-w-3xl">
      <PageHeader title="Categories" subtitle="Use the arrows to set the order they appear on the menu.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus className="size-4" /> Add category
        </button>
      </PageHeader>
      {!categories.length ? (
        <EmptyState title="No categories yet">Create categories like Tea, Coffee and Snacks.</EmptyState>
      ) : (
        <div className="card divide-y divide-stone-100">
          {categories.map((c, i) => (
            <div key={c.id} className={`flex items-center gap-3 px-4 py-3 ${c.status === 'INACTIVE' ? 'opacity-60' : ''}`}>
              <div className="flex flex-col">
                <button className="p-0.5 text-stone-400 hover:text-stone-800 disabled:opacity-20" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                  <ArrowUp className="size-4" />
                </button>
                <button
                  className="p-0.5 text-stone-400 hover:text-stone-800 disabled:opacity-20"
                  disabled={i === categories.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label="Move down"
                >
                  <ArrowDown className="size-4" />
                </button>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{c.name}</p>
                <p className="text-xs text-stone-500">
                  {c.productCount} product{c.productCount === 1 ? '' : 's'}
                  {c.description && ` · ${c.description}`}
                </p>
              </div>
              <span className="text-xs text-stone-500">{c.status === 'ACTIVE' ? 'Shown' : 'Hidden'}</span>
              <Toggle checked={c.status === 'ACTIVE'} label="Show on menu" onChange={(v) => setStatus(c, v)} />
              <button className="btn btn-ghost btn-sm" onClick={() => setEditing(c)} aria-label="Edit">
                <Pencil className="size-4" />
              </button>
              <button className="btn btn-ghost btn-sm text-red-600" onClick={() => remove(c)} aria-label="Delete">
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <CategoryForm
          category={editing === 'new' ? null : editing}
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
