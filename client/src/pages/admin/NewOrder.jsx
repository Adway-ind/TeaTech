import { useNavigate } from 'react-router-dom';
import CounterOrder from '../../components/CounterOrder.jsx';
import { PageHeader } from './AdminLayout.jsx';

/** Admin → New order: take an order at the counter for a customer who didn't scan. */
export default function AdminNewOrder() {
  const navigate = useNavigate();
  return (
    <div>
      <PageHeader title="New order" subtitle="For customers who order at the counter or tell the waiter instead of scanning the QR." />
      <div className="-mx-4 lg:mx-0">
        <CounterOrder inAdmin onDone={() => navigate('/admin/orders')} />
      </div>
    </div>
  );
}
