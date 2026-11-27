# Teatech Café — QR Ordering & Waiter Management

Customers scan the QR code on their table, order from their phone, watch the
status live and get a digital bill. Waiters get new orders instantly; admins
manage the menu, tables, QR codes, staff, bills and reports.

Built from `cafe-ordering-system.md` (React + Vite + Tailwind, Node + Express +
Sequelize + MySQL, Socket.IO).

## 1. First-time setup

You need Node.js (installed) and MySQL (the `MySQL80` service you use with
MySQL Workbench).

1. Open `server/.env` and set `DB_PASSWORD` to your MySQL root password (the
   one you log in to Workbench with). If you use a different MySQL user, change
   `DB_USER` too. `JWT_SECRET` has already been filled with a random value.
   If the password contains `#`, wrap it in double quotes
   (`DB_PASSWORD="abc#123"`), because `#` otherwise starts a comment.
2. Install everything and create the starter data:

   ```powershell
   npm run install:all
   npm run seed
   ```

   The `teatech` database and all tables are created automatically. You can
   browse them in MySQL Workbench.

The seed creates two logins — **change their passwords after first login**
(Admin → Staff):

| Role   | Username | Password       |
| ------ | -------- | -------------- |
| Admin  | `admin`  | `Admin@12345`  |
| Waiter | `waiter` | `Waiter@12345` |

It also adds a sample menu (Tea, Coffee, Snacks…) and tables 01–08.

## 2. Run it

```powershell
npm run dev
```

| Who      | Open                                  |
| -------- | ------------------------------------- |
| Staff    | http://localhost:5173/staff/login     |
| Admin    | http://localhost:5173/admin           |
| Waiter   | http://localhost:5173/waiter          |
| Customer | scan a table QR (Admin → Tables & QR) |

### Testing with a real phone

Phones cannot open `localhost`. When `npm run dev` starts, Vite prints a
**Network** address such as `http://192.168.1.20:5173`. Open the admin panel
with that address, then print/scan QR codes from **Tables & QR** — the codes
will point to that address. (Or set `PUBLIC_APP_URL` in `server/.env`.)
The phone must be on the same Wi-Fi, and Windows Firewall may ask to allow Node.

## 3. How it works

- **QR codes** contain only a random token (`/table/<token>`), never IDs or
  secrets. *Regenerate* makes the old printed code stop working.
- **Customers** need no account. Each phone gets an anonymous session id, so
  several people at one table order and get bills separately.
- **Prices are never trusted from the browser.** The server reloads every
  product price, checks availability and calculates discount, tax and total.
  Order items store the name and price at order time, so old bills never change.
- **Order flow:** Placed → Accepted → Preparing → Ready → Delivered (or
  Cancelled by staff before delivery). Every change is stored in
  `order_status_history` and pushed live over Socket.IO.
- **Bills:** a customer's bill is created when they tap *View my bill* after
  delivery. Staff can also make a **combined table bill** for all delivered,
  unpaid orders at a table, then record payment (Cash / UPI / Card).
  Bills can be downloaded as PDF, printed or shared.
- **Waiters** can mark menu items sold out from the *Sold out items* tab.
- **Customer didn't scan? Staff enter the order:** Waiter board → *New order*
  (or Admin → *New order*). Tap items, pick a table or *Counter / walk-in*,
  Dine-in or Parcel, optional customer name/note, then:
  - **Send to kitchen** — goes on the board, already accepted by that staff member.
  - **Bill now** — instant counter sale: served + billed, payment window opens
    (cash / UPI QR / card / print).
  Prices still come from the database. These orders show “Entered by staff”.
  Walk-in orders use a shared table called “Counter” (created automatically).
- **Counter / cashier staff role:** Admin → Staff → role *Counter*. They start
  on *New order*, have a *Bills* tab (to collect / paid today), and can add
  **custom items** (typed name + price, no limit) — waiters can't. Custom items
  are “Bill now” only, marked *Custom price* and listed in Reports with who
  entered them.
- **Pay at the counter: customer screen or printed bill QR** (no customer phone app needed):
  - **Customer display:** put a phone/tablet on a stand at the counter, log in
    as counter staff and open `/display` (link in the admin menu and the
    waiter header). On any unpaid bill press **Show on customer screen** —
    the amount and a pay QR appear; when paid it shows **“Paid ✓ Thank you”**.
  - **Printed bill:** **Print bill** prints a thermal receipt (Settings →
    *Bill printer*: 80 mm or 58 mm) with **“Scan to pay ₹X”** QR at the bottom.
  - The QR is a **Razorpay payment link**: the customer scans with the phone
    camera and pays by GPay / PhonePe / any UPI or card. The server checks
    Razorpay every few seconds, so the bill turns **PAID automatically** — no
    website or webhook needed. If the customer pays cash instead, the open
    link is cancelled so it can't be paid twice. Without Razorpay, the café
    UPI QR is used instead (staff confirm).
- **Custom item = simple form:** *New order → + Custom item* has three plain
  boxes: **Item name**, **Weight** (any text, e.g. “250 g”, “1 kg”,
  “2 packets”; optional) and **Price (₹)**. The bill prints
  “Mixture · 250 g ….. ₹100”. Admin / counter staff only.
- **Weight + final price (no per-gram maths):** on *New order*, tapping a
  weight/volume item asks for the **weight** and the **price to charge (₹)**
  — filled in from the rate if the item has one; staff just overwrite it.
  Items saved with price **0** are “no fixed rate”: staff must type the price,
  and they are hidden from the customer QR menu. Custom items *By weight /
  By volume* are also weight + price. Only admin and counter staff can type a
  price (waiters use the rate); every typed price is marked *price entered*
  on the order and listed in Reports → *Typed prices*. Bills show just
  “Mixture · 250 g ….. ₹100”.
- **Sell by weight or volume:** Products → *Sold by*: Piece, **Weight (g / kg)**
  or **Volume (ml / L)**, and *Price is per*: **kg or gram** (weight) /
  **litre or ml** (volume) — e.g. ₹400/kg, ₹0.50/g, ₹60/L, ₹0.20/ml. Amounts
  and stock are stored in g or ml; minimum 10 g / 10 ml when priced per kg / L.
  Custom counter items can be per piece, kg, g, L or ml.
- **Sell by weight (g / kg):** Products → *Sold by: Weight*; the price is
  **per kg** (or per gram). Customers pick 100 g / 250 g / 500 g / 1 kg or type any weight
  (g or kg, minimum 10 g); staff get the same picker on *New order*. Custom
  items can also be by weight. Bills/PDF show e.g. “Mixture · 250 g ₹400/kg”.
  Stock for weight items is kept in grams and entered in kg; reports show
  weight sold (e.g. 1.6 kg).
- **Counter-only products:** Products → *Sold on: Counter only* hides an item
  (e.g. mixture packet) from the customer QR menu; staff still see it under
  *🛍️ Counter items*.
- **Stock counting (optional per product):** *Track stock* + quantity. Sales
  count down, cancellations put stock back, 0 = sold out, over-selling is
  blocked. Products → click the stock chip to *add* a delivery or *set* a count.
  Low stock shows on the dashboard and as a sidebar badge.
- **Tax on counter items is optional:** Settings → Money → *Also charge tax on
  counter items* (off by default — packet MRP usually includes tax).
- **Attendance:** waiter and counter staff tap **Check in** / **Check out**
  on their dashboard (one check-in per day). A check-in still open after 16
  hours counts as a missed check-out (0 hours) until an admin fixes it.
  Admin → Staff → **Attendance**: *Daily* sheet (present / absent / half day /
  leave, times, notes — click *Mark* / *Edit* to correct) and *Monthly report*
  (days worked, hours, per-person day list), each with CSV export. Times are
  India time; a check-out earlier than the check-in means after midnight.
- **Several waiters:** every new order shows to all waiters, but the first
  waiter to tap *Accept* owns it. If two tap at the same moment, only one
  wins; the other sees “Waiter One has already taken this order”.
  - Other waiters see the order with the owner's name but cannot move or
    cancel it. *My orders* / *All orders* on the board switches views.
  - Going on break? Open the order → *Hand back*; it shows as “No waiter”
    and anyone can tap *Take this order*.
  - Admins can move any order and reassign it to another waiter from the
    order window. Every hand-over is written in the order timeline, and
    Reports → Waiter performance counts orders per waiter.
- **Paying from the customer's phone:** once an order is delivered the
  customer sees *Pay now · ₹X* on their order page and a “Your bill is ready”
  banner on the menu. It opens their bill with the *Pay with UPI app* button.
- **Pay online (Razorpay) - confirmed automatically:** with Razorpay keys in
  `server/.env` and *ONLINE* switched on in Admin → Settings → Payment
  methods, customers get **Pay ₹X online** on their bill (UPI, cards,
  netbanking, wallets). When Razorpay confirms, the bill turns **PAID by
  itself** — admin panel, waiter board (“Table 8 paid ₹189 online ✓”) and
  the customer's phone all update. Nobody has to check.
  - The server checks Razorpay's signature *and* asks Razorpay directly, so
    a faked “success” can't mark a bill paid. Amounts come from the database.
  - If the customer closes the page after paying, the bill is still
    confirmed when they reopen it, or staff tap *Check with Razorpay*.
  - Paid twice (cash + online)? The online payment is refunded automatically.
  - **Test mode** (`rzp_test_…` keys): no real money. Pay with UPI ID
    `success@razorpay`, test netbanking, or Razorpay's test cards.
  - **Going live:** finish KYC in Razorpay, swap in the `rzp_live_…` keys,
    and (once the app runs on a real https domain) add a webhook to
    `https://your-domain/api/payments/razorpay/webhook` for
    `payment.captured` + `order.paid` and set `RAZORPAY_WEBHOOK_SECRET`.
- **Tax is optional:** Admin → Settings → Money → *Charge tax* on/off, with a
  tax name (e.g. GST) and %. When off, no tax is added and bills show no tax
  line. Changes affect new orders only.
- **UPI scan & pay:** set your café UPI ID in Admin → Settings → *UPI scan & pay*,
  then use *Test with ₹1* to check it. Use a business/merchant UPI ID — apps
  often block pre-filled amounts to personal IDs. On Android the customer gets
  one *Pay with UPI app* button; on iPhone, GPay / PhonePe / Paytm buttons
  (iPhones ignore plain `upi://` links); on a computer, the QR code.
  - On their bill, customers get **Pay with UPI app** (opens GPay / PhonePe /
    Paytm with the exact amount filled in) or a **QR code** to scan from
    another phone.
  - At the counter, staff open the bill, pick **UPI**, and a QR with the
    exact amount appears for the customer to scan.
  - After paying, the customer can enter the UPI transaction ID (UTR) and tap
    *I've paid*. The waiter board shows an alert and a *UPI payments to
    confirm* list. **The bill only becomes PAID when staff confirm** the
    money reached the café account — a customer's claim is never trusted on
    its own. (Automatic confirmation needs a payment gateway such as
    Razorpay, which can be added later.)
- **Dine-in or parcel:** in the cart the customer chooses *Eat here* or
  *Parcel* (takeaway). Parcel orders get an orange PARCEL tag on the waiter
  board, “Packed - ready” / “Hand over parcel” buttons, and PARCEL printed on
  the bill. Reports split sales into dine-in vs parcel.
- **Cancelling orders:**
  - A customer can cancel their own order (with an optional reason) until a
    waiter accepts it. The waiter board shows a red alert so nobody prepares it.
  - After that, only staff can cancel (any time before delivery, not once
    paid), choosing a reason such as *Item out of stock*.
  - Cancelled orders are never billed. Admin → Orders has a *Cancelled* tab,
    and Reports lists cancellations by customer vs staff with reasons.

## 4. Production

```powershell
npm run build
npm start
```

The server then serves the built app and the API together on port 4000.
Set `NODE_ENV=production`, `CLIENT_URL` and `PUBLIC_APP_URL` to your real
domain, and run behind HTTPS.

## Project layout

```
server/   Express API, Sequelize models, Socket.IO, PDF bills, seed script
client/   React app: pages/customer, pages/waiter, pages/admin
```
#   T e a T e c h  
 