import { Purchase, Supplier } from '../models/index.js';
import {
  addPurchasePayment,
  createPurchase,
  deletePurchase,
  deletePurchasePayment,
  GST_RATES,
  listPurchases,
  listSuppliers,
  loadPurchase,
  supplierFields,
  updatePurchase,
} from '../services/purchaseService.js';
import { HttpError } from '../utils/http.js';
import { idParam } from '../utils/validate.js';

// ---- suppliers
export async function suppliers(req, res) {
  res.json({ suppliers: await listSuppliers() });
}

export async function createSupplier(req, res) {
  const supplier = await Supplier.create(supplierFields(req.body || {}, false));
  res.status(201).json({ supplier });
}

export async function updateSupplier(req, res) {
  const supplier = await Supplier.findByPk(idParam(req.params.id));
  if (!supplier) throw new HttpError(404, 'Supplier not found');
  await supplier.update(supplierFields(req.body || {}, true));
  res.json({ supplier });
}

export async function removeSupplier(req, res) {
  const id = idParam(req.params.id);
  const supplier = await Supplier.findByPk(id);
  if (!supplier) throw new HttpError(404, 'Supplier not found');
  // keep the history: suppliers with purchases are hidden, not deleted
  if (await Purchase.count({ where: { supplierId: id } })) {
    await supplier.update({ status: 'INACTIVE' });
    return res.json({ supplier, hidden: true });
  }
  await supplier.destroy();
  res.status(204).end();
}

// ---- purchases
export async function list(req, res) {
  res.json({ purchases: await listPurchases(req.query), gstRates: GST_RATES });
}

export async function get(req, res) {
  const purchase = await loadPurchase(idParam(req.params.id));
  if (!purchase) throw new HttpError(404, 'Purchase not found');
  res.json({ purchase });
}

export async function create(req, res) {
  res.status(201).json({ purchase: await createPurchase(req.body, req.user) });
}

export async function update(req, res) {
  res.json({ purchase: await updatePurchase(idParam(req.params.id), req.body, req.user) });
}

export async function remove(req, res) {
  await deletePurchase(idParam(req.params.id));
  res.status(204).end();
}

export async function addPayment(req, res) {
  res.json({ purchase: await addPurchasePayment(idParam(req.params.id), req.body, req.user) });
}

export async function removePayment(req, res) {
  res.json({ purchase: await deletePurchasePayment(idParam(req.params.id), idParam(req.params.paymentId)) });
}
