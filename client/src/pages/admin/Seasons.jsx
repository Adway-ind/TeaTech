import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarHeart, Eye, MonitorSmartphone, Pencil, Plus, ShoppingBasket, Trash2 } from 'lucide-react';
import ImageInput from '../../components/ImageInput.jsx';
import { DECOR_OPTIONS, SEASON_ICONS, SeasonCard, SeasonIcon } from '../../components/Festival.jsx';
import { EmptyState, ErrorBox, Field, Modal, PageLoader, Toggle } from '../../components/ui.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { PageHeader } from './AdminLayout.jsx';

// ---- yearly dates are "MM-DD" in India time ----
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDay = (mmdd) => `${Number(mmdd.slice(3))} ${MONTHS[Number(mmdd.slice(0, 2)) - 1]}`;
const indiaToday = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(
    new Date(),
  );
  const g = (t) => p.find((x) => x.type === t).value;
  return { mmdd: `${g('month')}-${g('day')}`, year: Number(g('year')) };
};
const runsOn = (s, d) => (s.startDay <= s.endDay ? d >= s.startDay && d <= s.endDay : d >= s.startDay || d <= s.endDay);
const fillYear = (t) => {
  const { mmdd, year } = indiaToday();
  return (t || '').replaceAll('{year}', String(mmdd >= '07-01' ? year + 1 : year));
};

const EMPTY = {
  name: '',
  icon: 'Sparkles',
  enabled: true,
  startDay: '',
  endDay: '',
  greeting: '',
  message: '',
  cardImage: null,
  color: '#c2410c',
  color2: '#7c2d12',
  decor: 'SPARKLES',
};

function SeasonForm({ season, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => (season ? { ...EMPTY, ...season, message: season.message || '' } : EMPTY));
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));
  const { year } = indiaToday();

  // <input type="date"> needs a year; only month-day is kept (it repeats every year).
  const dateInput = (k) => (
    <input
      type="date"
      className="input"
      value={form[k] ? `${year}-${form[k]}` : ''}
      onChange={(e) => e.target.value && setForm((f) => ({ ...f, [k]: e.target.value.slice(5) }))}
      required
    />
  );

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    const body = {
      name: form.name,
      icon: form.icon,
      enabled: form.enabled,
      startDay: form.startDay,
      endDay: form.endDay,
      greeting: form.greeting,
      message: form.message,
      cardImage: form.cardImage,
      color: form.color,
      color2: form.color2,
      decor: form.decor,
    };
    try {
      if (season) await api.put(`/seasons/${season.id}`, body);
      else await api.post('/seasons', body);
      toast.success(`${form.name} saved`);
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const preview = { ...form, greeting: fillYear(form.greeting) || 'Your greeting', message: fillYear(form.message), preview: false };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={season ? `Edit ${season.name}` : 'New season'}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="season-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="season-form" onSubmit={save} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Season name">
            <input className="input" value={form.name} onChange={set('name')} required maxLength={60} placeholder="e.g. Onam, Diwali, Eid" />
          </Field>
          <div className="flex items-end justify-between gap-3 rounded-xl bg-stone-50 p-3">
            <span>
              <span className="block text-sm font-semibold">Season on</span>
              <span className="text-xs text-stone-500">Off = skipped this year.</span>
            </span>
            <Toggle checked={form.enabled} onChange={set('enabled')} label="Season on" />
          </div>
          <Field label="Starts on">{dateInput('startDay')}</Field>
          <Field label="Last day" hint="Repeats every year. Normal theme returns the next morning (12 AM).">
            {dateInput('endDay')}
          </Field>
        </div>

        <div>
          <span className="label">Icon</span>
          <div className="flex flex-wrap gap-2">
            {Object.keys(SEASON_ICONS).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setForm((f) => ({ ...f, icon: name }))}
                aria-label={name}
                aria-pressed={form.icon === name}
                className={`flex size-11 items-center justify-center rounded-xl border-2 transition ${
                  form.icon === name ? 'border-brand bg-brand/10 text-brand-strong' : 'border-stone-200 text-stone-500 hover:border-stone-300'
                }`}
              >
                <SeasonIcon name={name} className="size-5" />
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {[
            ['color', 'Main colour', 'Buttons, prices and highlights'],
            ['color2', 'Second colour', 'Blends with the main colour in the background'],
          ].map(([k, label, hint]) => (
            <Field key={k} label={label} hint={hint}>
              <div className="flex gap-2">
                <input type="color" className="h-11 w-14 cursor-pointer rounded-lg border border-stone-300" value={form[k]} onChange={set(k)} />
                <input className="input" value={form[k]} onChange={set(k)} pattern="#[0-9a-fA-F]{6}" required />
              </div>
            </Field>
          ))}
        </div>

        <div>
          <span className="label">Falling effect</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {DECOR_OPTIONS.map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                onClick={() => setForm((f) => ({ ...f, decor: value }))}
                className={`flex items-center justify-center gap-1.5 rounded-xl border-2 py-2 text-sm font-semibold ${
                  form.decor === value ? 'border-brand bg-brand/10 text-brand-strong' : 'border-stone-200 text-stone-500'
                }`}
              >
                {Icon && <Icon className="size-4" />} {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Greeting" hint="Big headline. Write {year} for the coming year, e.g. Happy New Year {year}!">
            <input className="input" value={form.greeting} onChange={set('greeting')} required maxLength={80} placeholder="e.g. Happy Onam!" />
          </Field>
          <Field label="Message (optional)" hint="Smaller line under the greeting.">
            <input
              className="input"
              value={form.message}
              onChange={set('message')}
              maxLength={160}
              placeholder="e.g. Special sadya treats all week"
            />
          </Field>
        </div>

        <div className="rounded-xl bg-stone-50 p-3">
          <ImageInput label="Greeting card image (optional)" value={form.cardImage} onChange={set('cardImage')} />
          <p className="mt-2 text-xs text-stone-500">
            Upload your own designed card (wide image, about 3:2, JPG/PNG up to 3 MB). It replaces the coloured text card on the menu and counter
            screen. The greeting is still printed on bills.
          </p>
        </div>

        <div>
          <span className="label">Preview</span>
          <div className="mx-auto max-w-sm">
            <SeasonCard season={preview} />
          </div>
        </div>
      </form>
    </Modal>
  );
}

export default function Seasons() {
  const toast = useToast();
  const [seasons, setSeasons] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // season | 'new'
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/seasons');
      setSeasons(data.seasons);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (s, enabled) => {
    try {
      await api.put(`/seasons/${s.id}`, { enabled });
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/seasons/${deleting.id}`);
      toast.success(`${deleting.name} deleted`);
      setDeleting(null);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (error && !seasons) return <ErrorBox message={error} onRetry={load} />;
  if (!seasons) return <PageLoader />;

  const { mmdd } = indiaToday();
  const running = seasons.find((s) => s.enabled && runsOn(s, mmdd));

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Seasons"
        subtitle="Festival looks for the customer menu, counter screen and bills. Each season turns on and off by itself on its dates, every year."
      >
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus className="size-4" /> New season
        </button>
      </PageHeader>

      <p className="mb-4 flex items-center gap-2 rounded-xl bg-white p-3 text-sm ring-1 ring-stone-200">
        <CalendarHeart className="size-4 text-brand-strong" />
        {running ? (
          <span>
            <strong>{running.name}</strong> is running now on customer screens.
          </span>
        ) : (
          <span className="text-stone-600">No season running today - customers see your normal theme.</span>
        )}
      </p>

      {!seasons.length ? (
        <EmptyState
          icon={CalendarHeart}
          title="No seasons yet"
          action={
            <button className="btn btn-primary" onClick={() => setEditing('new')}>
              New season
            </button>
          }
        >
          Add Christmas, Onam, Diwali or any festival with its own colours and greeting card.
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {seasons.map((s) => {
            const live = s.enabled && runsOn(s, mmdd);
            return (
              <article key={s.id} className={`card overflow-hidden ${s.enabled ? '' : 'opacity-70'}`}>
                <SeasonCard season={{ ...s, greeting: fillYear(s.greeting), message: fillYear(s.message) }} className="rounded-none shadow-none" />
                <div className="space-y-3 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex-1">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <SeasonIcon name={s.icon} className="size-4" style={{ color: s.color }} /> {s.name}
                        {live && <span className="chip bg-emerald-100 px-1.5 text-[10px] text-emerald-700">Running now</span>}
                      </span>
                      <span className="text-xs text-stone-500">
                        {niceDay(s.startDay)} – {niceDay(s.endDay)} every year
                      </span>
                    </span>
                    <Toggle checked={s.enabled} onChange={(v) => toggle(s, v)} label={`${s.name} on`} />
                  </div>
                  <Link to="/admin/products" className="flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-800">
                    <ShoppingBasket className="size-3.5" />
                    {s.productCount
                      ? `${s.productCount} season special item${s.productCount > 1 ? 's' : ''}`
                      : 'No season items yet - pick them in Products'}
                  </Link>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-secondary btn-sm" onClick={() => setEditing(s)}>
                      <Pencil className="size-3.5" /> Edit
                    </button>
                    <a className="btn btn-secondary btn-sm" href={`/menu?festival=${s.id}`} target="_blank" rel="noreferrer">
                      <Eye className="size-3.5" /> Menu
                    </a>
                    <a className="btn btn-secondary btn-sm" href={`/display?festival=${s.id}`} target="_blank" rel="noreferrer">
                      <MonitorSmartphone className="size-3.5" /> Counter screen
                    </a>
                    <button className="btn btn-ghost btn-sm ml-auto text-red-600" onClick={() => setDeleting(s)} aria-label={`Delete ${s.name}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-xs text-stone-500">Previews open in a new tab and change only that tab. Staff and admin screens never change.</p>

      {editing && (
        <SeasonForm
          season={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete season?"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button className="btn bg-red-600 text-white hover:bg-red-700" onClick={remove}>
              Delete
            </button>
          </>
        }
      >
        <p className="text-sm text-stone-600">
          <strong>{deleting?.name}</strong> will be deleted. Its season items stay on the menu as normal items.
        </p>
      </Modal>
    </div>
  );
}
