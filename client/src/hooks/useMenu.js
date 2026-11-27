import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../services/api.js';
import { festivalPreviewKey } from '../components/Festival.jsx';

let cache = null; // shared between menu and product pages

export function useMenu() {
  const [menu, setMenu] = useState(cache);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(!cache);

  const load = useCallback(async () => {
    setError(null);
    try {
      const preview = festivalPreviewKey();
      const { data } = await api.get('/menu', { params: preview ? { festival: preview } : undefined });
      cache = data;
      setMenu(data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the menu.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(); // always refresh in the background so availability is current
  }, [load]);

  return { menu, error, loading, reload: load };
}
