import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { QrCode } from 'lucide-react';
import { EmptyState, PageLoader } from '../../components/ui.jsx';
import { api, errorMessage } from '../../services/api.js';
import { setTable } from '../../utils/session.js';

/** /table/:tableId - the URL inside each table's QR code. */
export default function TableEntry() {
  const { tableId: token } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState(null);

  useEffect(() => {
    api
      .get(`/tables/by-token/${encodeURIComponent(token)}`)
      .then(({ data }) => {
        setTable({ token, id: data.table.id, tableNumber: data.table.tableNumber });
        navigate('/menu', { replace: true });
      })
      .catch((err) => {
        setTable(null);
        setError(errorMessage(err, 'This QR code could not be read.'));
      });
  }, [token, navigate]);

  if (error) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-cream">
        <EmptyState icon={QrCode} title="QR code not recognised">
          {error}
        </EmptyState>
      </div>
    );
  }
  return <PageLoader label="Finding your table…" />;
}
