import { Router } from 'express';
import * as attendance from '../controllers/attendanceController.js';
import * as auth from '../controllers/authController.js';
import * as bills from '../controllers/billController.js';
import * as categories from '../controllers/categoryController.js';
import * as menu from '../controllers/menuController.js';
import * as orders from '../controllers/orderController.js';
import * as finance from '../controllers/financeReportController.js';
import * as products from '../controllers/productController.js';
import * as purchases from '../controllers/purchaseController.js';
import * as reports from '../controllers/reportController.js';
import * as seasons from '../controllers/seasonController.js';
import * as settings from '../controllers/settingsController.js';
import * as staff from '../controllers/staffController.js';
import * as tables from '../controllers/tableController.js';
import { optionalAuth, requireAdmin, requireSession, requireStaff } from '../middleware/auth.js';
import { loginLimiter, orderLimiter } from '../middleware/rateLimiter.js';
import { uploadImage } from '../middleware/upload.js';
import { HttpError } from '../utils/http.js';

const r = Router();

// ---- auth
r.post('/auth/login', loginLimiter, auth.login);
r.get('/auth/me', requireStaff, auth.me);

// ---- public (customer)
r.get('/menu', menu.menu);
r.get('/menu/staff', requireStaff, menu.staffMenu);
r.get('/settings/public', settings.getPublic);
r.get('/tables/by-token/:token', menu.tableByToken);

// ---- orders
r.post('/orders', requireSession, orderLimiter, orders.create);
r.post('/orders/staff', requireStaff, orders.createByStaff);
r.get('/orders/mine', requireSession, orders.mine);
r.get('/orders', requireStaff, orders.list);
r.get('/orders/:id', optionalAuth, orders.get);
r.patch('/orders/:id/status', requireStaff, orders.updateStatus);
r.post('/orders/:id/cancel', requireSession, orders.cancel);
r.patch('/orders/:id/assign', requireStaff, orders.assign);
// Waiters list for the "hand over to" picker (names only)
r.get('/staff/active', requireStaff, staff.active);
r.post('/orders/:id/bill', optionalAuth, orders.bill);

// ---- bills
r.get('/bills', requireStaff, bills.list);
r.post('/bills', requireStaff, bills.create);
r.get('/bills/:id', optionalAuth, bills.get);
r.get('/bills/:id/pdf', optionalAuth, bills.pdf);
r.post('/bills/:id/pay', requireStaff, bills.pay);
r.get('/bills/:id/upi', optionalAuth, bills.upi);
r.post('/bills/:id/upi-claim', requireSession, orderLimiter, bills.upiClaim);
r.post('/bills/:id/razorpay/order', optionalAuth, orderLimiter, bills.razorpayOrder);
r.post('/bills/:id/razorpay/verify', optionalAuth, bills.razorpayVerify);
r.post('/bills/:id/razorpay/sync', optionalAuth, bills.razorpaySync);
r.post('/bills/:id/pay-qr', optionalAuth, bills.payQr);
// Customer display (counter phone / tablet)
r.post('/display/show', requireStaff, bills.showOnDisplay);
r.post('/display/clear', requireStaff, bills.clearDisplay);

// ---- categories
r.get('/categories', requireStaff, categories.list);
r.post('/categories', requireAdmin, categories.create);
r.put('/categories/reorder', requireAdmin, categories.reorder);
r.put('/categories/:id', requireAdmin, categories.update);
r.delete('/categories/:id', requireAdmin, categories.remove);

// ---- products (waiters may flip availability when something runs out)
r.get('/products', requireStaff, products.list);
r.get('/products/:id', requireStaff, products.get);
r.post('/products', requireAdmin, products.create);
r.put('/products/:id', requireAdmin, products.update);
r.patch('/products/:id/availability', requireStaff, (req, res, next) => {
  req.body = { isAvailable: req.body?.isAvailable };
  return products.update(req, res, next);
});
r.patch('/products/:id/stock', requireAdmin, products.stock);
r.delete('/products/:id', requireAdmin, products.remove);

// ---- tables + QR codes
r.get('/tables', requireStaff, tables.list);
r.post('/tables', requireAdmin, tables.create);
r.get('/tables/qr', requireAdmin, tables.qrAll);
r.put('/tables/:id', requireAdmin, tables.update);
r.delete('/tables/:id', requireAdmin, tables.remove);
r.get('/tables/:id/qr', requireAdmin, tables.qr);
r.post('/tables/:id/qr/regenerate', requireAdmin, tables.regenerateQr);

// ---- staff
r.get('/staff', requireAdmin, staff.list);
r.post('/staff', requireAdmin, staff.create);
r.put('/staff/:id', requireAdmin, staff.update);
r.delete('/staff/:id', requireAdmin, staff.remove);

// ---- attendance: staff check in / out themselves; admins view, correct and report
r.get('/attendance/me', requireStaff, attendance.me);
r.post('/attendance/check-in', requireStaff, attendance.checkIn);
r.post('/attendance/check-out', requireStaff, attendance.checkOut);
r.get('/attendance/day', requireAdmin, attendance.day);
r.get('/attendance/month', requireAdmin, attendance.month);
r.put('/attendance', requireAdmin, attendance.save);
r.delete('/attendance/:id', requireAdmin, attendance.remove);

// ---- reports
r.get('/reports/dashboard', requireAdmin, reports.dashboard);
r.get('/reports/summary', requireAdmin, reports.summary);
r.get('/reports/badges', requireStaff, reports.badges);
r.get('/reports/sales', requireAdmin, finance.sales);
r.get('/reports/gst', requireAdmin, finance.gst);

// ---- purchases & suppliers (admin)
r.get('/suppliers', requireAdmin, purchases.suppliers);
r.post('/suppliers', requireAdmin, purchases.createSupplier);
r.put('/suppliers/:id', requireAdmin, purchases.updateSupplier);
r.delete('/suppliers/:id', requireAdmin, purchases.removeSupplier);
r.get('/purchases', requireAdmin, purchases.list);
r.post('/purchases', requireAdmin, purchases.create);
r.get('/purchases/:id', requireAdmin, purchases.get);
r.put('/purchases/:id', requireAdmin, purchases.update);
r.delete('/purchases/:id', requireAdmin, purchases.remove);
r.post('/purchases/:id/payments', requireAdmin, purchases.addPayment);
r.delete('/purchases/:id/payments/:paymentId', requireAdmin, purchases.removePayment);

// ---- seasons (festival themes)
r.get('/seasons', requireAdmin, seasons.list);
r.post('/seasons', requireAdmin, seasons.create);
r.put('/seasons/:id', requireAdmin, seasons.update);
r.delete('/seasons/:id', requireAdmin, seasons.remove);
r.get('/seasons/:id/preview', seasons.preview);

// ---- settings
r.get('/settings', requireAdmin, settings.getAll);
r.put('/settings', requireAdmin, settings.update);
r.get('/settings/upi-test', requireAdmin, settings.upiTest);
r.get('/settings/razorpay', requireAdmin, settings.razorpay);

// ---- image uploads (product photos, logo)
r.post('/uploads', requireAdmin, uploadImage, (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose an image to upload');
  res.status(201).json({ url: `/uploads/${req.file.filename}` });
});

export default r;
