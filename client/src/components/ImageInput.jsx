import { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { errorMessage, uploadImage } from '../services/api.js';
import { assetUrl } from '../services/config.js';

/** Upload a photo (JPG/PNG/WEBP, max 3 MB) or clear it. */
export default function ImageInput({ value, onChange, label = 'Image' }) {
  const toast = useToast();
  const input = useRef(null);
  const [uploading, setUploading] = useState(false);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return toast.error('Image must be 3 MB or smaller');
    setUploading(true);
    try {
      onChange(await uploadImage(file));
    } catch (err) {
      toast.error(errorMessage(err, 'Upload failed'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center gap-3">
        <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl border border-dashed border-stone-300 bg-stone-50">
          {value ? <img src={assetUrl(value)} alt="" className="size-full object-cover" /> : <ImagePlus className="size-6 text-stone-300" />}
        </div>
        <div className="flex flex-col gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => input.current?.click()} disabled={uploading}>
            {uploading ? 'Uploading…' : value ? 'Change image' : 'Upload image'}
          </button>
          {value && (
            <button type="button" className="btn btn-ghost btn-sm text-red-600" onClick={() => onChange(null)}>
              <Trash2 className="size-3.5" /> Remove
            </button>
          )}
        </div>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={pick} />
      </div>
    </div>
  );
}
