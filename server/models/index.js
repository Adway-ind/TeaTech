import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const { STRING, INTEGER, BOOLEAN, DATE, ENUM, DECIMAL, TEXT } = DataTypes;

// COUNTER = cashier: takes counter orders, billing, custom typed-price items
export const ROLES = ['ADMIN', 'WAITER', 'COUNTER'];
export const ORDER_STATUSES = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED'];
export const ACTIVE_ORDER_STATUSES = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY'];
// DINE_IN = eat at the table, PARCEL = takeaway
export const ORDER_TYPES = ['DINE_IN', 'PARCEL'];
export const PAYMENT_STATUSES = ['PENDING', 'PAID', 'FAILED', 'REFUNDED'];
export const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'ONLINE'];
export const TABLE_STATUSES = ['ACTIVE', 'INACTIVE', 'CLEANING'];
// NONE = not GST registered (plain bill); REGULAR = "Tax Invoice" with CGST/SGST;
// COMPOSITION = composition scheme: "Bill of Supply", no tax may be charged.
export const GST_MODES = ['NONE', 'REGULAR', 'COMPOSITION'];

/** DECIMAL money column that always comes back as a JS number. */
const money = (name) => ({
  type: DECIMAL(10, 2),
  allowNull: false,
  defaultValue: 0,
  get() {
    const v = this.getDataValue(name);
    return v === null || v === undefined ? v : Number(v);
  },
});

/** Money column that may be empty (null stays null). */
const optionalMoney = (name) => ({
  type: DECIMAL(10, 2),
  get() {
    const v = this.getDataValue(name);
    return v === null || v === undefined ? null : Number(v);
  },
});

const percent = (name, defaultValue) => ({
  type: DECIMAL(5, 2),
  allowNull: false,
  defaultValue,
  get() {
    return Number(this.getDataValue(name));
  },
});

/**
 * How tax was worked out, saved on each order and bill so an old bill never
 * changes when the settings do. taxableAmount = value the tax is charged on
 * (after discount, without the tax). taxRate 0 = no tax / older record.
 */
const taxDetail = () => ({
  taxRate: percent('taxRate', 0),
  taxInclusive: { type: BOOLEAN, allowNull: false, defaultValue: false },
  taxableAmount: money('taxableAmount'),
  // amount added (+) or taken off (-) so the total is a whole rupee; already inside `total`
  roundOff: money('roundOff'),
  // Tax per rate when items have different GST rates: [{ rate, inclusive, taxable, tax }]
  taxBreakdown: {
    type: TEXT,
    get() {
      const v = this.getDataValue('taxBreakdown');
      try {
        return v ? JSON.parse(v) : [];
      } catch {
        return [];
      }
    },
    set(v) {
      this.setDataValue('taxBreakdown', v && v.length ? JSON.stringify(v) : null);
    },
  },
});

// ---------------------------------------------------------------- users ----
export const User = sequelize.define(
  'User',
  {
    name: { type: STRING(100), allowNull: false },
    username: { type: STRING(50), allowNull: false, unique: true },
    email: { type: STRING(150) },
    phone: { type: STRING(20) },
    passwordHash: { type: STRING(100), allowNull: false },
    role: { type: ENUM(...ROLES), allowNull: false, defaultValue: 'WAITER' },
    status: { type: ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
  },
  {
    tableName: 'users',
    defaultScope: { attributes: { exclude: ['passwordHash'] } },
    scopes: { withPassword: {} },
  },
);
User.prototype.toJSON = function toJSON() {
  const values = { ...this.get() };
  delete values.passwordHash;
  return values;
};

// ----------------------------------------------------------- categories ----
export const Category = sequelize.define(
  'Category',
  {
    name: { type: STRING(80), allowNull: false },
    description: { type: STRING(255) },
    image: { type: STRING(500) },
    sortOrder: { type: INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
  },
  { tableName: 'categories' },
);

// ------------------------------------------------------------- products ----
export const Product = sequelize.define(
  'Product',
  {
    name: { type: STRING(120), allowNull: false },
    description: { type: STRING(500) },
    image: { type: STRING(500) },
    price: money('price'),
    status: { type: ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
    isAvailable: { type: BOOLEAN, allowNull: false, defaultValue: true },
    // Picked by admin for the "Today's specials" carousel on the customer menu
    isSpecial: { type: BOOLEAN, allowNull: false, defaultValue: false },
    // Season special (seasonId, e.g. plum cake for Christmas): festive spot on the menu while that
    // season runs; with seasonOnly it is hidden from the customer menu outside the season's dates.
    seasonOnly: { type: BOOLEAN, allowNull: false, defaultValue: true },
    sortOrder: { type: INTEGER, allowNull: false, defaultValue: 0 },
    // Veg / non-veg mark shown on the menu (null = not set, no mark shown)
    foodType: { type: ENUM('VEG', 'NON_VEG', 'EGG') },
    // HSN code for GST returns (packaged goods); café food uses the restaurant SAC from Settings
    hsn: { type: STRING(10) },
    // Own GST rate for bought-in packaged goods (water, soft drinks, chips…). null = the café's
    // restaurant rate. With its own rate the price is the MRP, tax included.
    gstRate: {
      type: DECIMAL(5, 2),
      get() {
        const v = this.getDataValue('gstRate');
        return v === null || v === undefined ? null : Number(v);
      },
    },
    // PIECE = price per item; WEIGHT = sold in g/kg; VOLUME = sold in ml/L (stock in g / ml)
    sellBy: { type: ENUM('PIECE', 'WEIGHT', 'VOLUME'), allowNull: false, defaultValue: 'PIECE' },
    // What the price is "per": KG or G for weight, L or ML for volume (null = per kg / per L)
    priceUnit: { type: ENUM('KG', 'G', 'L', 'ML') },
    // ALL = customer QR menu + staff; COUNTER = staff "New order" screen only (e.g. packets)
    channel: { type: ENUM('ALL', 'COUNTER'), allowNull: false, defaultValue: 'ALL' },
    // Optional stock count: sales count down, cancellations put it back, 0 = sold out
    trackStock: { type: BOOLEAN, allowNull: false, defaultValue: false },
    stockQty: { type: INTEGER, allowNull: false, defaultValue: 0 },
    lowStockAt: { type: INTEGER, allowNull: false, defaultValue: 5 },
  },
  { tableName: 'products' },
);

// --------------------------------------------------------------- tables ----
export const CafeTable = sequelize.define(
  'CafeTable',
  {
    tableNumber: { type: STRING(20), allowNull: false, unique: true },
    capacity: { type: INTEGER, allowNull: false, defaultValue: 4 },
    status: { type: ENUM(...TABLE_STATUSES), allowNull: false, defaultValue: 'ACTIVE' },
    // Random, non-guessable token printed in the QR code. Regenerating it
    // invalidates the old printed QR without changing the table itself.
    qrToken: { type: STRING(40), allowNull: false, unique: true },
  },
  { tableName: 'cafe_tables' },
);

// --------------------------------------------------------------- orders ----
export const Order = sequelize.define(
  'Order',
  {
    orderNumber: { type: STRING(30), unique: true },
    customerSessionId: { type: STRING(64), allowNull: false },
    orderType: { type: ENUM(...ORDER_TYPES), allowNull: false, defaultValue: 'DINE_IN' },
    status: { type: ENUM(...ORDER_STATUSES), allowNull: false, defaultValue: 'PLACED' },
    subtotal: money('subtotal'),
    discount: money('discount'),
    tax: money('tax'),
    total: money('total'),
    ...taxDetail(),
    paymentStatus: { type: ENUM(...PAYMENT_STATUSES), allowNull: false, defaultValue: 'PENDING' },
    deliveredAt: { type: DATE },
    cancelReason: { type: STRING(255) },
    // QR = customer ordered from their phone; STAFF = entered at the counter / by a waiter
    source: { type: ENUM('QR', 'STAFF'), allowNull: false, defaultValue: 'QR' },
  },
  {
    tableName: 'orders',
    indexes: [{ fields: ['customer_session_id'] }, { fields: ['status'] }, { fields: ['created_at'] }],
  },
);

// Name and price are copied at order time so old bills never change.
export const OrderItem = sequelize.define(
  'OrderItem',
  {
    productName: { type: STRING(120), allowNull: false },
    quantity: { type: INTEGER, allowNull: false },
    unitPrice: money('unitPrice'),
    totalPrice: money('totalPrice'),
    specialInstructions: { type: STRING(255) },
    // Typed in at the counter (name + price), not from the menu
    isCustom: { type: BOOLEAN, allowNull: false, defaultValue: false },
    // Measured lines: amount in grams or ml (column name kept from the first version).
    // unitPrice is then per `priceUnit`, quantity is 1.
    weightGrams: { type: INTEGER },
    measureUnit: { type: ENUM('G', 'ML') },
    priceUnit: { type: ENUM('KG', 'G', 'L', 'ML') },
    // Staff weighed it and typed the final price themselves (no per-unit maths)
    manualPrice: { type: BOOLEAN, allowNull: false, defaultValue: false },
    // Simple custom item: weight exactly as staff typed it ("250 g", "2 packets")
    weightLabel: { type: STRING(30) },
    // Whether tax was charged on this line
    taxable: { type: BOOLEAN, allowNull: false, defaultValue: true },
    // HSN / SAC code copied from the product at order time (GST report)
    hsn: { type: STRING(10) },
    // GST % applied to this line (0 = none) and whether the price already included it
    taxRate: percent('taxRate', 0),
    taxInclusive: { type: BOOLEAN, allowNull: false, defaultValue: false },
  },
  { tableName: 'order_items' },
);

export const OrderStatusHistory = sequelize.define(
  'OrderStatusHistory',
  {
    status: { type: ENUM(...ORDER_STATUSES), allowNull: false },
    note: { type: STRING(255) },
  },
  { tableName: 'order_status_history', updatedAt: false },
);

// ---------------------------------------------------------------- bills ----
export const Bill = sequelize.define(
  'Bill',
  {
    billNumber: { type: STRING(30), unique: true },
    type: { type: ENUM('INDIVIDUAL', 'TABLE'), allowNull: false, defaultValue: 'INDIVIDUAL' },
    subtotal: money('subtotal'),
    discount: money('discount'),
    tax: money('tax'),
    total: money('total'),
    ...taxDetail(),
    // Financial year of a year-wise invoice number, e.g. '26-27' (null = old style number)
    fy: { type: STRING(5) },
    paymentStatus: { type: ENUM(...PAYMENT_STATUSES), allowNull: false, defaultValue: 'PENDING' },
    paymentMethod: { type: ENUM(...PAYMENT_METHODS) },
    issuedAt: { type: DATE, allowNull: false, defaultValue: DataTypes.NOW },
    paidAt: { type: DATE },
    // Customer says "I've paid by UPI" - staff must still confirm the money arrived.
    upiClaimRef: { type: STRING(100) },
    upiClaimedAt: { type: DATE },
    // Razorpay order for paying this bill online (reused until paid).
    gatewayOrderId: { type: STRING(64) },
    // Razorpay payment link shown as a QR (counter screen / printed bill)
    gatewayLinkId: { type: STRING(64) },
    gatewayLinkOrderId: { type: STRING(64) },
    gatewayLinkUrl: { type: STRING(255) },
  },
  { tableName: 'bills' },
);

// Last invoice number used in each financial year (year-wise numbering).
export const InvoiceCounter = sequelize.define(
  'InvoiceCounter',
  {
    fy: { type: STRING(5), primaryKey: true },
    last: { type: INTEGER, allowNull: false, defaultValue: 0 },
  },
  { tableName: 'invoice_counters', timestamps: false },
);

// One bill can cover several orders (combined table bill).
export const BillOrder = sequelize.define('BillOrder', {}, { tableName: 'bill_orders', timestamps: false });

export const Payment = sequelize.define(
  'Payment',
  {
    paymentMethod: { type: ENUM(...PAYMENT_METHODS), allowNull: false },
    transactionId: { type: STRING(100) },
    // 'RAZORPAY' when confirmed automatically by the gateway; null = recorded by staff
    gateway: { type: STRING(20) },
    amount: money('amount'),
    // Cash: what the customer handed over and the change given back (null when not entered)
    cashReceived: optionalMoney('cashReceived'),
    changeGiven: optionalMoney('changeGiven'),
    status: { type: ENUM(...PAYMENT_STATUSES), allowNull: false, defaultValue: 'PAID' },
    paidAt: { type: DATE },
  },
  { tableName: 'payments' },
);

// -------------------------------------------------------------- seasons ----
// Festival seasons the admin creates (Christmas, Onam, Diwali...): yearly dates,
// a colour theme, falling effect and greeting card for the customer screens.
export const SEASON_DECOR = ['SNOW', 'CONFETTI', 'FLOWERS', 'SPARKLES', 'NONE'];
// lucide-react icon names the admin can pick for a season
export const SEASON_ICONS = [
  'TreePine', 'Gift', 'Snowflake', 'PartyPopper', 'Sparkles', 'Star', 'Flower2', 'Sun',
  'Moon', 'Heart', 'Flame', 'Cake', 'Wheat', 'Leaf', 'Palette', 'Music',
];
export const Season = sequelize.define(
  'Season',
  {
    name: { type: STRING(60), allowNull: false },
    emoji: { type: STRING(16), allowNull: false, defaultValue: '🎉' }, // old - replaced by icon
    icon: { type: STRING(30), allowNull: false, defaultValue: 'PartyPopper' }, // lucide-react icon name
    enabled: { type: BOOLEAN, allowNull: false, defaultValue: true },
    // Yearly window, 'MM-DD' in India time; an end before the start wraps over 31 Dec.
    startDay: { type: STRING(5), allowNull: false },
    endDay: { type: STRING(5), allowNull: false },
    greeting: { type: STRING(80), allowNull: false }, // big headline; "{year}" = the coming year
    message: { type: STRING(160) }, // smaller line under it
    cardImage: { type: STRING(500) }, // optional uploaded greeting card (used instead of the text card)
    color: { type: STRING(7), allowNull: false, defaultValue: '#c0262d' },
    color2: { type: STRING(7), allowNull: false, defaultValue: '#14532d' },
    decor: { type: ENUM(...SEASON_DECOR), allowNull: false, defaultValue: 'NONE' },
    sortOrder: { type: INTEGER, allowNull: false, defaultValue: 0 },
  },
  { tableName: 'seasons' },
);

// ------------------------------------------------------------- settings ----
export const Setting = sequelize.define(
  'Setting',
  {
    cafeName: { type: STRING(100), allowNull: false, defaultValue: 'Teatech Café' },
    logo: { type: STRING(500) },
    address: { type: STRING(500) },
    phone: { type: STRING(20) },
    email: { type: STRING(150) },
    currency: { type: STRING(3), allowNull: false, defaultValue: 'INR' },
    // Tax is optional: when off, no tax is added to new orders.
    taxEnabled: { type: BOOLEAN, allowNull: false, defaultValue: true },
    taxLabel: { type: STRING(20), allowNull: false, defaultValue: 'Tax' }, // e.g. GST
    // Counter-only items and custom items: charge tax? (packets usually include it in MRP)
    counterTaxEnabled: { type: BOOLEAN, allowNull: false, defaultValue: false },
    taxPercent: percent('taxPercent', 5),
    discountPercent: percent('discountPercent', 0),
    invoicePrefix: { type: STRING(10), allowNull: false, defaultValue: 'INV' },
    orderPrefix: { type: STRING(10), allowNull: false, defaultValue: 'ORD' },
    // GST (India)
    gstMode: { type: ENUM(...GST_MODES), allowNull: false, defaultValue: 'NONE' },
    gstin: { type: STRING(15) },
    // Menu prices already include tax: the bill total is the menu price and the tax is worked out of it
    pricesIncludeTax: { type: BOOLEAN, allowNull: false, defaultValue: false },
    // Invoice numbers like INV/26-27/0001 that start again every April (GST: unique per financial year)
    fyInvoiceNumbers: { type: BOOLEAN, allowNull: false, defaultValue: false },
    // Round every bill total to the nearest whole rupee (shows a "Round off" line)
    roundOff: { type: BOOLEAN, allowNull: false, defaultValue: false },
    // Lines printed at the bottom of every bill, e.g. "Items once sold cannot be taken back"
    billFooter: { type: STRING(300) },
    // SAC code for the café's restaurant service in the GST report (996331 = restaurant services)
    sacCode: { type: STRING(10), allowNull: false, defaultValue: '996331' },
    paymentMethods: {
      type: STRING(100),
      allowNull: false,
      defaultValue: 'CASH,UPI,CARD',
      get() {
        return (this.getDataValue('paymentMethods') || '').split(',').filter(Boolean);
      },
      set(value) {
        this.setDataValue('paymentMethods', Array.isArray(value) ? value.join(',') : value);
      },
    },
    openingHours: { type: STRING(255) },
    // UPI ID (VPA) the café receives money on, e.g. teatech@okaxis. Enables scan & pay.
    upiId: { type: STRING(100) },
    upiPayeeName: { type: STRING(100) },
    brandColor: { type: STRING(7), allowNull: false, defaultValue: '#7a4a2a' },
    // Bill printer: paper width in mm, and whether to print a "scan to pay" QR
    receiptWidth: { type: ENUM('58', '80'), allowNull: false, defaultValue: '80' },
    printPayQr: { type: BOOLEAN, allowNull: false, defaultValue: true },
    // Festival themes (Christmas, New Year): JSON of { KEY: { enabled, start 'MM-DD', end 'MM-DD', message } }
    festivals: { type: TEXT },
  },
  { tableName: 'settings' },
);

// ------------------------------------------------------------ purchases ----
// What the café buys: from suppliers (distributors, wholesalers, local shops), entered
// line by line from the supplier's bill. Stock lines add to a product's stock.
export const PURCHASE_KINDS = ['STOCK', 'RAW', 'EXPENSE']; // resale stock / ingredients & supplies / expenses
export const SUPPLIER_PAY_METHODS = ['CASH', 'UPI', 'BANK', 'CARD', 'CHEQUE'];

export const Supplier = sequelize.define(
  'Supplier',
  {
    name: { type: STRING(120), allowNull: false },
    phone: { type: STRING(20) },
    gstin: { type: STRING(15) }, // empty = unregistered supplier (charges no GST)
    address: { type: STRING(500) },
    notes: { type: STRING(255) },
    status: { type: ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
  },
  { tableName: 'suppliers' },
);

export const Purchase = sequelize.define(
  'Purchase',
  {
    // copied from the supplier at entry time, so old purchases keep the details they were billed with
    supplierName: { type: STRING(120), allowNull: false },
    supplierGstin: { type: STRING(15) },
    invoiceNumber: { type: STRING(40) },
    invoiceDate: { type: DataTypes.DATEONLY, allowNull: false },
    // supplier in another state: IGST instead of CGST + SGST
    interState: { type: BOOLEAN, allowNull: false, defaultValue: false },
    // the rates typed in already include GST (e.g. a shop receipt at MRP)
    pricesIncludeTax: { type: BOOLEAN, allowNull: false, defaultValue: false },
    taxable: money('taxable'),
    cgst: money('cgst'),
    sgst: money('sgst'),
    igst: money('igst'),
    roundOff: money('roundOff'),
    total: money('total'),
    paidAmount: money('paidAmount'),
    paymentStatus: { type: ENUM('UNPAID', 'PARTIAL', 'PAID'), allowNull: false, defaultValue: 'UNPAID' },
    notes: { type: STRING(500) },
  },
  { tableName: 'purchases', indexes: [{ fields: ['invoice_date'] }] },
);

export const PurchaseItem = sequelize.define(
  'PurchaseItem',
  {
    kind: { type: ENUM(...PURCHASE_KINDS), allowNull: false, defaultValue: 'RAW' },
    name: { type: STRING(120), allowNull: false },
    hsn: { type: STRING(10) },
    quantity: {
      type: DECIMAL(12, 3),
      allowNull: false,
      get() {
        return Number(this.getDataValue('quantity'));
      },
    },
    unit: { type: STRING(12), allowNull: false, defaultValue: 'pcs' },
    rate: money('rate'), // per unit, as typed (with or without GST - see the purchase)
    gstRate: percent('gstRate', 0),
    taxableValue: money('taxableValue'),
    taxAmount: money('taxAmount'),
    total: money('total'),
    // stock actually added (pieces, or g / ml for weight / volume items) - taken back on edit / delete
    stockAdded: { type: INTEGER, allowNull: false, defaultValue: 0 },
  },
  { tableName: 'purchase_items' },
);

export const PurchasePayment = sequelize.define(
  'PurchasePayment',
  {
    amount: money('amount'),
    method: { type: ENUM(...SUPPLIER_PAY_METHODS), allowNull: false, defaultValue: 'CASH' },
    paidOn: { type: DataTypes.DATEONLY, allowNull: false },
    reference: { type: STRING(100) },
  },
  { tableName: 'purchase_payments' },
);

// ----------------------------------------------------------- attendance ----
// One row per staff member per day (India date). Staff check in / out from their
// dashboard; admins can add or correct any day. An open check-in that was never
// closed is shown as "missed check-out" until an admin fixes it.
export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE'];
export const Attendance = sequelize.define(
  'Attendance',
  {
    date: { type: DataTypes.DATEONLY, allowNull: false },
    checkIn: { type: DATE },
    checkOut: { type: DATE },
    status: { type: ENUM(...ATTENDANCE_STATUSES), allowNull: false, defaultValue: 'PRESENT' },
    note: { type: STRING(255) },
  },
  {
    tableName: 'attendance',
    indexes: [{ unique: true, fields: ['staff_id', 'date'] }, { fields: ['date'] }],
  },
);

// --------------------------------------------------------- associations ----
const fk = (name, allowNull = false) => ({ name, allowNull });

Category.hasMany(Product, { foreignKey: fk('categoryId'), as: 'products', onDelete: 'RESTRICT' });
Product.belongsTo(Category, { foreignKey: fk('categoryId'), as: 'category', onDelete: 'RESTRICT' });

CafeTable.hasMany(Order, { foreignKey: fk('tableId'), as: 'orders', onDelete: 'RESTRICT' });
Order.belongsTo(CafeTable, { foreignKey: fk('tableId'), as: 'table', onDelete: 'RESTRICT' });

Season.hasMany(Product, { foreignKey: fk('seasonId', true), as: 'products', onDelete: 'SET NULL' });
Product.belongsTo(Season, { foreignKey: fk('seasonId', true), as: 'season', onDelete: 'SET NULL' });

Order.hasMany(OrderItem, { foreignKey: fk('orderId'), as: 'items', onDelete: 'CASCADE' });
OrderItem.belongsTo(Product, { foreignKey: fk('productId', true), as: 'product', onDelete: 'SET NULL' });

Order.hasMany(OrderStatusHistory, { foreignKey: fk('orderId'), as: 'history', onDelete: 'CASCADE' });
OrderStatusHistory.belongsTo(User, { foreignKey: fk('changedBy', true), as: 'changer', onDelete: 'SET NULL' });

Order.belongsTo(User, { foreignKey: fk('acceptedBy', true), as: 'acceptedByUser', onDelete: 'SET NULL' });
Order.belongsTo(User, { foreignKey: fk('deliveredBy', true), as: 'deliveredByUser', onDelete: 'SET NULL' });
Order.belongsTo(User, { foreignKey: fk('createdBy', true), as: 'createdByUser', onDelete: 'SET NULL' });

Bill.belongsTo(CafeTable, { foreignKey: fk('tableId'), as: 'table', onDelete: 'RESTRICT' });
Bill.belongsTo(User, { foreignKey: fk('createdBy', true), as: 'creator', onDelete: 'SET NULL' });
Bill.belongsToMany(Order, { through: BillOrder, foreignKey: 'billId', otherKey: 'orderId', as: 'orders' });
Order.belongsToMany(Bill, { through: BillOrder, foreignKey: 'orderId', otherKey: 'billId', as: 'bills' });
BillOrder.belongsTo(Bill, { foreignKey: 'billId' });
BillOrder.belongsTo(Order, { foreignKey: 'orderId' });

Bill.hasMany(Payment, { foreignKey: fk('billId'), as: 'payments', onDelete: 'CASCADE' });
Payment.belongsTo(User, { foreignKey: fk('receivedBy', true), as: 'receiver', onDelete: 'SET NULL' });

Supplier.hasMany(Purchase, { foreignKey: fk('supplierId', true), as: 'purchases', onDelete: 'SET NULL' });
Purchase.belongsTo(Supplier, { foreignKey: fk('supplierId', true), as: 'supplier', onDelete: 'SET NULL' });
Purchase.belongsTo(User, { foreignKey: fk('createdBy', true), as: 'creator', onDelete: 'SET NULL' });
Purchase.hasMany(PurchaseItem, { foreignKey: fk('purchaseId'), as: 'items', onDelete: 'CASCADE' });
PurchaseItem.belongsTo(Product, { foreignKey: fk('productId', true), as: 'product', onDelete: 'SET NULL' });
Purchase.hasMany(PurchasePayment, { foreignKey: fk('purchaseId'), as: 'payments', onDelete: 'CASCADE' });
PurchasePayment.belongsTo(User, { foreignKey: fk('createdBy', true), as: 'creator', onDelete: 'SET NULL' });

// Deleting a staff account also removes their attendance rows.
User.hasMany(Attendance, { foreignKey: fk('staffId'), as: 'attendance', onDelete: 'CASCADE' });
Attendance.belongsTo(User, { foreignKey: fk('staffId'), as: 'staff', onDelete: 'CASCADE' });
Attendance.belongsTo(User, { foreignKey: fk('editedBy', true), as: 'editor', onDelete: 'SET NULL' });

export { sequelize };
