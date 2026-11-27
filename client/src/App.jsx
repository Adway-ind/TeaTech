import { Navigate, Route, Routes } from 'react-router-dom';
import RequireStaff from './components/RequireStaff.jsx';
import { EmptyState } from './components/ui.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import AdminBills from './pages/admin/Bills.jsx';
import AdminCategories from './pages/admin/Categories.jsx';
import AdminDashboard from './pages/admin/Dashboard.jsx';
import AdminNewOrder from './pages/admin/NewOrder.jsx';
import AdminOrders from './pages/admin/Orders.jsx';
import AdminProducts from './pages/admin/Products.jsx';
import AdminPurchases from './pages/admin/Purchases.jsx';
import AdminReports from './pages/admin/Reports.jsx';
import AdminSeasons from './pages/admin/Seasons.jsx';
import AdminSettings from './pages/admin/Settings.jsx';
import AdminStaff from './pages/admin/Staff.jsx';
import AdminTables from './pages/admin/Tables.jsx';
import Bill from './pages/customer/Bill.jsx';
import Cart from './pages/customer/Cart.jsx';
import CustomerLayout from './pages/customer/CustomerLayout.jsx';
import MyOrders from './pages/customer/MyOrders.jsx';
import OrderTracking from './pages/customer/OrderTracking.jsx';
import ProductDetails from './pages/customer/ProductDetails.jsx';
import TableEntry from './pages/customer/TableEntry.jsx';
import TableMenu from './pages/customer/TableMenu.jsx';
import Login from './pages/waiter/Login.jsx';
import CustomerDisplay from './pages/waiter/CustomerDisplay.jsx';
import WaiterDashboard from './pages/waiter/Dashboard.jsx';

export default function App() {
  return (
    <Routes>
      {/* Customer (no login) */}
      <Route path="/table/:tableId" element={<TableEntry />} />

      <Route element={<CustomerLayout />}>
        <Route path="/" element={<Navigate to="/menu" replace />} />
        <Route path="/menu" element={<TableMenu />} />
        <Route path="/product/:productId" element={<ProductDetails />} />
        <Route path="/cart" element={<Cart />} />
        <Route path="/checkout" element={<Navigate to="/cart" replace />} />
        <Route path="/order/:orderId" element={<OrderTracking />} />
        <Route path="/orders" element={<MyOrders />} />
        <Route path="/bill/:billId" element={<Bill />} />
      </Route>

      {/* Staff */}
      <Route path="/staff/login" element={<Login />} />
      <Route path="/staff" element={<Navigate to="/staff/login" replace />} />

      <Route
        path="/waiter"
        element={
          <RequireStaff roles={['WAITER', 'COUNTER', 'ADMIN']}>
            <WaiterDashboard />
          </RequireStaff>
        }
      />

      <Route
        path="/display"
        element={
          <RequireStaff roles={['WAITER', 'COUNTER', 'ADMIN']}>
            <CustomerDisplay />
          </RequireStaff>
        }
      />

      {/* Admin */}
      <Route
        path="/admin"
        element={
          <RequireStaff roles={['ADMIN']}>
            <AdminLayout />
          </RequireStaff>
        }
      >
        <Route index element={<AdminDashboard />} />
        <Route path="new-order" element={<AdminNewOrder />} />
        <Route path="orders" element={<AdminOrders />} />
        <Route path="products" element={<AdminProducts />} />
        <Route path="categories" element={<AdminCategories />} />
        <Route path="seasons" element={<AdminSeasons />} />
        <Route path="tables" element={<AdminTables />} />
        <Route path="staff" element={<AdminStaff />} />
        <Route path="bills" element={<AdminBills />} />
        <Route path="purchases" element={<AdminPurchases />} />
        <Route path="reports" element={<AdminReports />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>

      {/* 404 */}
      <Route
        path="*"
        element={
          <EmptyState title="Page not found">
            Scan the QR code on your table to see the menu.
          </EmptyState>
        }
      />
    </Routes>
  );
}