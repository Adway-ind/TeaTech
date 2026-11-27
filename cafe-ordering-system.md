# Café QR Ordering & Waiter Management System

## 1. Project Overview

A web-based café ordering system where customers scan a QR code placed on their table, browse the digital menu, place their own orders, track order status, and view/download their bill.

Orders are sent to the waiter dashboard in real time. Waiters can accept orders, update preparation status, and mark orders as delivered. Admins can manage products, categories, tables, QR codes, staff, orders, billing, and reports.

The system should work on mobile, tablet, and desktop browsers without requiring customers to install an application.

---

## 2. Main Objectives

- Allow customers to order directly from their table.
- Identify the customer's table automatically through a QR code.
- Send new orders to the waiter dashboard instantly.
- Allow waiters to manage order status.
- Allow customers to track their order status.
- Generate a digital bill for each customer/order.
- Support individual customer orders at the same table.
- Support combining multiple orders into a single table bill.
- Provide an admin dashboard for complete café management.
- Provide real-time updates between customer and waiter interfaces.
- Keep the customer ordering process fast and simple.

---

## 3. User Roles

### Customer

Customers do not need to create an account for normal table ordering.

Customer can:

- Scan table QR code.
- View menu.
- Browse categories.
- View product details.
- Select quantity.
- Add special instructions.
- Add products to cart.
- Place an order.
- View order confirmation.
- Track order status.
- View current order.
- View bill.
- Download/print/share bill.
- Make payment if online payment is enabled.

### Waiter

Waiter can:

- Login securely.
- View new orders.
- See table number.
- See customer/order details.
- Accept orders.
- Mark orders as preparing.
- Mark orders as ready.
- Mark orders as delivered.
- View active orders.
- View completed orders.
- View order history.
- Receive real-time new-order notifications.

### Admin

Admin can:

- Login securely.
- Manage dashboard.
- Manage products.
- Manage categories.
- Manage prices.
- Upload product images.
- Enable/disable products.
- Manage tables.
- Generate table QR codes.
- Manage waiters/staff.
- View all orders.
- Manage order statuses.
- Manage bills.
- Configure taxes.
- Configure discounts.
- View sales reports.
- View popular products.
- View waiter performance.
- Manage café settings.

---

## 4. Customer Ordering Flow

```text
Customer enters café
        |
        v
Scans QR code
        |
        v
Table number detected
        |
        v
Digital Menu
        |
        v
Select Products
        |
        v
Add to Cart
        |
        v
Review Order
        |
        v
Place Order
        |
        v
Order Created
        |
        v
Waiter receives order
        |
        v
Customer tracks status
        |
        v
Order Delivered
        |
        v
View Bill
        |
        v
Payment / Download Bill
```

---

## 5. QR Code System

Every café table should have a unique QR code.

Example:

```text
Table 01
QR -> https://cafe.example.com/table/01

Table 02
QR -> https://cafe.example.com/table/02

Table 03
QR -> https://cafe.example.com/table/03
```

When the customer scans the QR code:

```text
/table/01
```

the application automatically knows that the customer is ordering from Table 01.

The customer should not have to manually enter the table number.

### QR Code Requirements

- Unique QR code for every table.
- Admin can generate QR codes.
- Admin can download QR codes.
- Admin can print QR codes.
- Admin can regenerate a QR code if required.
- QR code should remain linked to the correct table.
- QR code should not expose sensitive information.

---

## 6. Customer Interface

### Customer Pages

```text
/table/:tableId
/menu
/product/:productId
/cart
/checkout
/order/:orderId
/bill/:billId
```

### Digital Menu

Menu should contain:

- Café logo
- Café name
- Table number
- Search
- Categories
- Product cards
- Product image
- Product name
- Short description
- Price
- Add button

Example:

```text
--------------------------------
         CAFE LOGO
         TABLE 08
--------------------------------

Search food...

[Snacks] [Tea] [Coffee] [Drinks]

Chicken Sandwich
₹120
[ + Add ]

French Fries
₹90
[ + Add ]

Masala Tea
₹20
[ + Add ]

--------------------------------
        CART (3 ITEMS)
--------------------------------
```

---

## 7. Product Details

Each product can contain:

- Product ID
- Product name
- Category
- Description
- Image
- Price
- Availability
- Optional variants
- Optional add-ons

Example:

```text
Chicken Sandwich

Fresh grilled chicken sandwich
with vegetables and sauce.

₹120

Quantity:
[-] 1 [+]

Special instructions:
"Less spicy"

[ADD TO CART]
```

---

## 8. Cart

Cart should display:

- Product name
- Product image
- Quantity
- Unit price
- Total price
- Special instructions
- Remove item
- Update quantity
- Subtotal

Example:

```text
YOUR ORDER

Chicken Sandwich
₹120 x 1 = ₹120

French Fries
₹90 x 2 = ₹180

Masala Tea
₹20 x 2 = ₹40

-------------------------
Subtotal       ₹340
Tax             ₹17
-------------------------
Total           ₹357

[PLACE ORDER]
```

---

## 9. Customer Order Status

Order status should follow:

```text
PLACED
   |
   v
ACCEPTED
   |
   v
PREPARING
   |
   v
READY
   |
   v
DELIVERED
```

Possible status meanings:

### Placed

Order has been submitted by the customer.

### Accepted

Waiter has received and accepted the order.

### Preparing

Kitchen/café staff is preparing the order.

### Ready

Order is ready for delivery.

### Delivered

Order has been delivered to the customer.

### Cancelled

Order has been cancelled by authorized staff.

---

## 10. Customer Order Tracking

Customer should see a simple status tracker.

```text
✓ Order Placed
      |
✓ Order Accepted
      |
● Preparing
      |
○ Ready
      |
○ Delivered
```

The page should update automatically without requiring the customer to refresh.

---

## 11. Waiter Dashboard

Waiter dashboard should be optimized for quick operation.

### Main sections

```text
NEW
ACCEPTED
PREPARING
READY
DELIVERED
```

Example:

```text
------------------------------------------------
WAITer DASHBOARD
------------------------------------------------

NEW ORDERS

#1042
Table 12
2 x Tea
1 x Chicken Sandwich
1 x French Fries

[ACCEPT ORDER]

------------------------------------------------

PREPARING

#1040
Table 08
1 x Burger
1 x Coffee

[MARK READY]

------------------------------------------------

READY

#1038
Table 05
2 x Coffee
1 x Cake

[MARK DELIVERED]
------------------------------------------------
```

---

## 12. Real-Time Order Notification

When a customer places an order:

```text
Customer
    |
    | POST /api/orders
    v
Backend
    |
    +----> MySQL
    |
    +----> Socket.IO
              |
              v
        Waiter Dashboard
```

The waiter should immediately receive:

```text
NEW ORDER

Table 12
Order #1042

3 Items
Total: ₹250

[VIEW ORDER]
```

A sound notification can optionally be enabled for new orders.

---

## 13. Multiple Customers at One Table

Multiple customers should be able to order independently from the same table.

Example:

```text
TABLE 08

Customer A
Order #101
Tea + Sandwich

Customer B
Order #102
Coffee + Cake

Customer C
Order #103
Burger + Fries
```

Each order should have its own order ID.

The system should support:

### Individual Bill

Each customer receives their own bill.

### Combined Table Bill

All orders from the table can be combined into one bill.

---

## 14. Billing System

The system should automatically calculate the bill.

Example:

```text
--------------------------------
             CAFE
          TABLE 08
        BILL #B10042
--------------------------------

Chicken Sandwich     ₹120
French Fries x 2     ₹180
Masala Tea x 2        ₹40
--------------------------------
Subtotal              ₹340
Discount                ₹0
Tax                    ₹17
--------------------------------
TOTAL                 ₹357
--------------------------------
Payment Status: PAID
--------------------------------
Thank you!
```

### Bill Features

- Automatic bill generation.
- Unique bill number.
- Customer/order reference.
- Table number.
- Item details.
- Quantity.
- Unit price.
- Subtotal.
- Discount.
- Tax.
- Grand total.
- Payment status.
- Date/time.
- Download PDF.
- Print bill.
- Share bill.

---

## 15. Payment

Payment can initially support:

```text
Cash
UPI
Card
Online Payment
```

Payment integration can be added later using a payment gateway such as Razorpay or another supported provider.

Payment status:

```text
PENDING
PAID
FAILED
REFUNDED
```

---

## 16. Admin Dashboard

Admin dashboard should show:

```text
--------------------------------------------
             ADMIN DASHBOARD
--------------------------------------------

Today's Orders       128
Today's Sales        ₹24,850
Pending Orders         12
Completed Orders      116

--------------------------------------------

Orders Today
Sales Today
Popular Products
Busy Tables
Waiter Performance

--------------------------------------------
```

---

## 17. Product Management

Admin can:

- Add product.
- Edit product.
- Delete product.
- Upload product image.
- Set price.
- Set category.
- Add description.
- Enable product.
- Disable product.
- Mark product unavailable.

Product availability is important because staff should be able to temporarily hide an item when it is out of stock.

---

## 18. Category Management

Example categories:

```text
Tea
Coffee
Snacks
Sandwiches
Burgers
Meals
Desserts
Cold Drinks
Juices
Specials
```

Admin can create, edit, reorder, enable, or disable categories.

---

## 19. Table Management

Admin can:

- Add table.
- Edit table number/name.
- Set table capacity.
- Activate/deactivate table.
- Generate QR code.
- Download QR code.
- Print QR code.
- Regenerate QR code.

Example:

```text
Table 01 - Active
Table 02 - Active
Table 03 - Active
Table 04 - Cleaning
Table 05 - Active
```

---

## 20. Staff Management

Admin can manage waiters.

Fields:

```text
Staff ID
Name
Phone
Username
Password
Role
Status
Created At
```

Roles:

```text
ADMIN
WAITER
```

Authentication should be secure.

Passwords must never be stored as plain text.

Use password hashing such as bcrypt.

---

## 21. Reports

Admin should have access to:

### Sales Report

- Daily sales.
- Weekly sales.
- Monthly sales.
- Custom date range.

### Order Report

- Total orders.
- Completed orders.
- Cancelled orders.
- Pending orders.

### Product Report

- Best-selling products.
- Low-selling products.
- Revenue by product.

### Waiter Report

- Orders handled.
- Orders delivered.
- Average delivery time.

---

## 22. Database Design

Recommended database:

**MySQL**

Recommended ORM:

**Sequelize**

### Main Tables

```text
users
staff
categories
products
tables
table_qr_codes
orders
order_items
order_status_history
bills
bill_items
payments
settings
```

---

## 23. Users / Staff Table

```text
users
--------------------------------
id
name
email
phone
password_hash
role
status
created_at
updated_at
```

Roles:

```text
ADMIN
WAITER
```

---

## 24. Categories Table

```text
categories
--------------------------------
id
name
description
image
sort_order
status
created_at
updated_at
```

---

## 25. Products Table

```text
products
--------------------------------
id
category_id
name
description
image
price
status
created_at
updated_at
```

---

## 26. Tables Table

```text
cafe_tables
--------------------------------
id
table_number
capacity
status
created_at
updated_at
```

---

## 27. Orders Table

```text
orders
--------------------------------
id
order_number
table_id
customer_session_id
status
subtotal
discount
tax
total
payment_status
created_at
updated_at
```

Order status:

```text
PLACED
ACCEPTED
PREPARING
READY
DELIVERED
CANCELLED
```

---

## 28. Order Items Table

```text
order_items
--------------------------------
id
order_id
product_id
product_name
quantity
unit_price
total_price
special_instructions
created_at
updated_at
```

Store the product name and price at the time of ordering so historical bills remain correct even if the product price changes later.

---

## 29. Order Status History

```text
order_status_history
--------------------------------
id
order_id
status
changed_by
created_at
```

This allows the system to keep a complete order timeline.

Example:

```text
10:32 AM - PLACED
10:33 AM - ACCEPTED
10:35 AM - PREPARING
10:41 AM - READY
10:44 AM - DELIVERED
```

---

## 30. Bills Table

```text
bills
--------------------------------
id
bill_number
order_id
table_id
subtotal
discount
tax
total
payment_status
issued_at
```

For combined table billing, the design can be extended with a separate table-billing/session relationship.

---

## 31. Payments Table

```text
payments
--------------------------------
id
bill_id
payment_method
transaction_id
amount
status
paid_at
```

---

## 32. API Structure

Recommended backend API:

```text
/api/auth
/api/categories
/api/products
/api/tables
/api/qr
/api/orders
/api/order-items
/api/order-status
/api/bills
/api/payments
/api/staff
/api/reports
/api/settings
```

### Product APIs

```text
GET    /api/products
GET    /api/products/:id
POST   /api/products
PUT    /api/products/:id
DELETE /api/products/:id
```

### Category APIs

```text
GET    /api/categories
POST   /api/categories
PUT    /api/categories/:id
DELETE /api/categories/:id
```

### Order APIs

```text
POST   /api/orders
GET    /api/orders/:id
GET    /api/orders
PATCH  /api/orders/:id/status
```

### Table APIs

```text
GET    /api/tables
POST   /api/tables
PUT    /api/tables/:id
DELETE /api/tables/:id
```

### Bill APIs

```text
GET    /api/bills/:id
POST   /api/bills
GET    /api/bills/:id/pdf
```

---

## 33. Socket.IO Events

Real-time communication should use Socket.IO.

### Customer -> Server

```text
order:create
```

### Server -> Waiter

```text
order:new
```

### Waiter -> Server

```text
order:status
```

### Server -> Customer

```text
order:updated
```

Example:

```text
Customer places order
        |
        v
order:create
        |
        v
Server
        |
        +----> Database
        |
        +----> order:new
                  |
                  v
             Waiter Screen
```

When waiter changes status:

```text
Waiter
   |
   v
order:status
   |
   v
Server
   |
   v
order:updated
   |
   v
Customer
```

---

## 34. Recommended Frontend Structure

```text
src/
│
├── components/
│   ├── Header.jsx
│   ├── ProductCard.jsx
│   ├── CategoryTabs.jsx
│   ├── CartDrawer.jsx
│   ├── OrderStatus.jsx
│   └── BillCard.jsx
│
├── pages/
│   ├── customer/
│   │   ├── TableMenu.jsx
│   │   ├── ProductDetails.jsx
│   │   ├── Cart.jsx
│   │   ├── Checkout.jsx
│   │   ├── OrderTracking.jsx
│   │   └── Bill.jsx
│   │
│   ├── waiter/
│   │   ├── Login.jsx
│   │   ├── Dashboard.jsx
│   │   ├── ActiveOrders.jsx
│   │   └── OrderDetails.jsx
│   │
│   └── admin/
│       ├── Dashboard.jsx
│       ├── Products.jsx
│       ├── Categories.jsx
│       ├── Tables.jsx
│       ├── QRManagement.jsx
│       ├── Orders.jsx
│       ├── Staff.jsx
│       ├── Bills.jsx
│       └── Reports.jsx
│
├── services/
│   ├── api.js
│   └── socket.js
│
├── context/
│   ├── CartContext.jsx
│   └── AuthContext.jsx
│
└── App.jsx
```

---

## 35. Backend Structure

```text
server/
│
├── config/
│   ├── database.js
│   └── env.js
│
├── models/
│   ├── User.js
│   ├── Category.js
│   ├── Product.js
│   ├── CafeTable.js
│   ├── Order.js
│   ├── OrderItem.js
│   ├── OrderStatusHistory.js
│   ├── Bill.js
│   └── Payment.js
│
├── controllers/
│   ├── authController.js
│   ├── productController.js
│   ├── categoryController.js
│   ├── tableController.js
│   ├── orderController.js
│   ├── billController.js
│   └── reportController.js
│
├── routes/
│   ├── authRoutes.js
│   ├── productRoutes.js
│   ├── categoryRoutes.js
│   ├── tableRoutes.js
│   ├── orderRoutes.js
│   ├── billRoutes.js
│   └── reportRoutes.js
│
├── middleware/
│   ├── auth.js
│   ├── errorHandler.js
│   └── rateLimiter.js
│
├── sockets/
│   └── orderSocket.js
│
└── server.js
```

---

## 36. Recommended Technology Stack

### Frontend

```text
React
Vite
Tailwind CSS
React Router
Axios
Socket.IO Client
Lucide React
```

### Backend

```text
Node.js
Express.js
Sequelize
MySQL
Socket.IO
JWT
bcrypt
Helmet
express-rate-limit
dotenv
```

### Bill Generation

Use a PDF generation library on the backend or a reliable browser/PDF solution for customer invoices.

---

## 37. Security Requirements

The system should include:

- JWT authentication for staff.
- Password hashing with bcrypt.
- Role-based access control.
- Input validation.
- API rate limiting.
- Helmet security headers.
- CORS configuration.
- Secure environment variables.
- SQL injection protection through Sequelize.
- Authorization checks on admin/waiter APIs.
- No sensitive information inside QR codes.
- Server-side price validation.
- Server-side total calculation.

The frontend must never be trusted for final pricing.

For example, the customer should not be able to change:

```text
₹120
```

to:

```text
₹1
```

by modifying the browser request.

The backend must retrieve the actual product price from the database and calculate the final amount.

---

## 38. Important Order Validation

When an order is received, the backend should:

1. Validate table.
2. Validate products.
3. Check product availability.
4. Retrieve current product prices.
5. Calculate item totals.
6. Calculate subtotal.
7. Apply authorized discounts.
8. Calculate tax.
9. Calculate grand total.
10. Create order.
11. Create order items.
12. Record initial status.
13. Notify waiter through Socket.IO.

---

## 39. Customer Session

Customers do not need a permanent account.

A temporary customer session can be generated:

```text
customer_session_id
```

This session can be used to associate multiple orders with the same customer/device during the table visit.

The system should not unnecessarily collect personal information.

---

## 40. UX Requirements

The customer interface should be:

- Mobile-first.
- Fast loading.
- Easy to understand.
- Large touch-friendly buttons.
- Clear product images.
- Clear pricing.
- Minimal checkout steps.
- No unnecessary registration.
- No complicated navigation.

Recommended customer flow:

```text
SCAN
 ↓
MENU
 ↓
ADD
 ↓
CART
 ↓
ORDER
 ↓
TRACK
 ↓
BILL
```

---

## 41. Responsive Design

The application should support:

```text
Mobile
Tablet
Desktop
```

Customer UI should primarily target mobile devices.

Waiter dashboard should support:

```text
Tablet
Desktop
Mobile
```

Admin dashboard should primarily target:

```text
Desktop
Tablet
```

---

## 42. Suggested Visual Style

The café application should have a premium but simple design.

Recommended:

- Clean typography.
- Large product photography.
- Rounded cards.
- Clear price hierarchy.
- Soft shadows.
- Smooth transitions.
- Minimal animations.
- High contrast buttons.
- Café brand colors configurable from admin settings.

The customer menu should prioritize usability over decorative design.

---

## 43. Notifications

### Waiter

Notify waiter when:

```text
New order received
Customer adds another order
Order requires attention
```

### Customer

Notify customer when:

```text
Order accepted
Order is preparing
Order is ready
Order is delivered
Bill is generated
Payment completed
```

Browser notifications can be added later if required.

---

## 44. Order History

Customer should be able to see current session orders.

Example:

```text
Order #1042
Table 08
₹250
Delivered

Order #1043
Table 08
₹180
Preparing
```

---

## 45. Admin Settings

Admin should be able to configure:

```text
Café Name
Logo
Address
Phone
Email
Currency
Tax Percentage
Invoice Prefix
Order Prefix
Payment Methods
Opening Hours
```

Example:

```text
Café Name: ABC Café
Currency: INR
Tax: 5%
Order Prefix: ORD
Invoice Prefix: INV
```

---

## 46. Future Features

The architecture should allow future additions such as:

- Online payment.
- Kitchen Display System (KDS).
- Kitchen staff login.
- Customer login.
- Loyalty points.
- Coupons.
- Offers.
- Table reservations.
- Takeaway orders.
- Delivery orders.
- WhatsApp bill sharing.
- Printer integration.
- Thermal receipt printing.
- Inventory management.
- Ingredient stock management.
- Multi-branch cafés.
- Multi-language menu.
- Malayalam/English language switch.
- Analytics dashboard.
- Customer feedback.
- Rating system.

---

## 47. Recommended Development Phases

### Phase 1 - Core System

Build:

- React frontend.
- Node/Express backend.
- MySQL database.
- Product management.
- Category management.
- Table management.
- QR code generation.
- Customer menu.
- Cart.
- Order creation.

### Phase 2 - Waiter System

Build:

- Waiter login.
- Waiter dashboard.
- New orders.
- Order acceptance.
- Status updates.
- Real-time Socket.IO notifications.
- Customer order tracking.

### Phase 3 - Billing

Build:

- Automatic bill generation.
- Tax calculation.
- Bill page.
- PDF bill.
- Print bill.
- Payment status.

### Phase 4 - Admin

Build:

- Dashboard.
- Staff management.
- Reports.
- Sales analytics.
- Product analytics.
- Settings.

### Phase 5 - Advanced Features

Add:

- Online payment.
- Kitchen display.
- Inventory.
- Loyalty.
- Offers.
- Multi-branch support.

---

## 48. MVP Definition

The first production-ready version should include:

```text
CUSTOMER
✓ QR table entry
✓ Digital menu
✓ Categories
✓ Product details
✓ Cart
✓ Place order
✓ Order tracking
✓ Bill

WAITER
✓ Login
✓ New orders
✓ Accept order
✓ Preparing
✓ Ready
✓ Delivered
✓ Order history

ADMIN
✓ Login
✓ Dashboard
✓ Products
✓ Categories
✓ Tables
✓ QR codes
✓ Orders
✓ Waiters
✓ Bills
```

Real-time functionality:

```text
✓ Customer -> Waiter order notification
✓ Waiter -> Customer status update
```

---

## 49. Core Business Logic

The most important rule is:

```text
Customer places order
        ↓
Order saved in database
        ↓
Order assigned to table
        ↓
Waiter notified immediately
        ↓
Waiter updates status
        ↓
Customer sees live status
        ↓
Order delivered
        ↓
Bill generated
        ↓
Customer views/downloads bill
```

This should be the foundation of the entire application.

---

## 50. Final Product Concept

The finished application should provide a complete digital café ordering experience:

```text
                 CUSTOMER
                    |
                 SCAN QR
                    |
                    v
               DIGITAL MENU
                    |
                    v
                 ORDER
                    |
                    v
          +-------------------+
          |     BACKEND       |
          | Node + Express    |
          |      MySQL        |
          |     Socket.IO     |
          +-------------------+
             |             |
             v             v
          WAITER          BILL
          DASHBOARD         |
             |              v
             |          CUSTOMER
             v
       ORDER DELIVERY
```

### Final customer experience

**Scan QR → Browse Menu → Add Snacks → Place Order → Waiter Receives → Track Status → Food Delivered → View/Download Bill**

The system should be designed as a scalable foundation so that payment, kitchen management, inventory, loyalty, and multi-branch functionality can be added later without rebuilding the core application.
