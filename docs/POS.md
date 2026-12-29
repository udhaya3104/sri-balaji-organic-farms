# POS: sell, take payment, deliver

The POS has four tabs: **Orders** (the till), **Billing**, **Products** and **Deliveries**.

## Selling

1. On **Orders**, tap products and set quantities and rates in the cart.
2. Press **Checkout**. One popup holds everything else:
   - **Customer**: pick or change the customer there (search by name, mobile or code), or add a new one. It shows what the customer already owes.
   - **Items**: what is being billed. **Edit cart** goes back.
   - **Delivery**: *Customer takes it now* (handed over at the counter) or *Deliver to customer* (address and date; the address can be saved to the customer).
   - **Discount, charges, tax & notes**: folded away; discount in ₹ or %.
   - **Payment**: **Cash**, **UPI**, **Bank** or **Credit**.
     - Cash, UPI or Bank: the amount paid now starts at the bill total. Less than the total puts the rest on the customer's account; more than the total pays their oldest dues (up to what they owe). UPI and bank take an optional reference.
     - Credit: the whole bill goes on the customer's account.
3. **Save bill** makes the order, the invoice and the payment together. The popup then shows what was paid, what went on credit and what the customer owes now, with **Print bill**, **WhatsApp** and **New sale**.

What a customer owes shows in Customers (All Customers → To collect, and the profile's Statement).

A credit limit, when set on a customer, applies only to the part left unpaid. Over the limit the popup says how much to collect now; the owner may allow it with a reason.

## Printing the bill

**Print bill** (in the popup after Save bill, and in Billing) prints a receipt slip for a thermal receipt printer. The print dialog opens over the POS; no new tab.

- **Paper**: the small menu next to Print bill chooses **80 mm** or **58 mm**. Each counter remembers its own choice.
- **What the slip shows**: the farm logo in black, the name, address, phone and FSSAI licence number; bill number, date and time, order number; customer, code and phone; *Taken at the counter* or the delivery address and date (with vehicle once dispatched); each item as quantity × rate = amount; item and egg counts; subtotal, discount, charges and tax; the total; each payment with its method and reference; a **PAID**, **BALANCE DUE** or **ON CREDIT** stamp; the customer's total dues across all bills; who billed it.
- Everything prints in black only, because thermal printers cannot print grey or colour.

### Setting up the counter PC (once)

1. Install the printer's Windows driver and make it the **default printer**. In its *Printing preferences*, choose the 80 mm (or 58 mm) roll paper. If the driver has a *cut after each page* option, turn it on.
2. In Chrome's print dialog the first time: printer = the receipt printer, **Margins: None**, Scale: Default. Chrome remembers these.
3. **To print with no dialog at all**, start Chrome with kiosk printing: right-click the Chrome shortcut → Properties → *Target*, add ` --kiosk-printing` after `chrome.exe"` → OK. Close every Chrome window and open it again from that shortcut. Print bill now goes straight to the default printer.

The slip can also be opened on its own (Billing → the bill → *Open the bill* if printing fails); it shows a preview with 80 mm / 58 mm and Print buttons.

## Deliveries

Orders billed with *Deliver to customer* appear under **POS → Deliveries**:

| Step | What happens |
|---|---|
| To dispatch | Waiting to leave. Late ones (delivery date passed) are marked. |
| Dispatch | Pick one of your vehicles and its number, driver and driver mobile fill in (all can still be changed), or type them. Vehicle number, driver name and a 10-digit driver mobile are required. Date and time are now by default. Stock leaves the store at this point when it is tracked. |
| Delivered | Tick with the time and an optional note. If money is still due, the popup offers Record payment. |

Each row shows the customer with call and WhatsApp, the address and date, the items, the amount and what is still to collect, and the three steps with their times, vehicle, driver and driver mobile.

- **Vehicles** (top of the page): enter each vehicle once with its usual driver and mobile. Opening a vehicle shows its trips and the expenses booked under its number (Finance → Expenses, sub-category = the vehicle) with this month's figures. A removed vehicle stays on old trips.
- Filters: **Paid or not** (Paid, Part paid, Not paid) and **Paid by** (Cash, UPI, Bank, Other), together with search and the step tabs.

## Payment filters everywhere

| Screen | Paid or not | Paid by |
|---|---|---|
| POS → Billing | Status tabs: Unpaid, Partial, Paid, Overdue | **Paid by** next to the date (or *Not paid yet*) |
| POS → Deliveries | Paid or not | Paid by |
| Customers → Customer History | Bill paid? (orders) | Paid by (payments) |
| Finance → Income / Expenses | — | Method tabs / Paid by |
| Purchases → Supplier Payments | (Supplier Bills has Unpaid / Paid tabs) | Paid by |
| Team → a person's bills | Paid (… or On credit) | Paid (Cash, UPI, Bank, Other) |

## Products

- Each pack is its own tile on Orders (1 egg, 6 eggs, 30 eggs…). The category chips count products: **Eggs** shows every egg pack, **Egg Trays** only the trays.
- Product Masters and POS → Products: tick products (or **Select all in a category**) to **Edit selected** (category, sub-category, status, prices, GST, reorder level) or **Delete**.
- Delete moves products to **Trash** for 60 days; **Trash** lists them with **Restore**. A product with stock on hand, on an open order or purchase order, or that another pack takes its stock from, cannot be deleted (the popup offers to delete only the ones without stock). After 60 days unused products are removed for good; ones on old bills stay hidden.

## Stock

- Stock is checked once opening stock has been entered for a product at a location (Inventory). Before that, sales are billed without touching stock, so the farm can bill before the first count. The product tiles say "Stock not entered".
- After opening stock, every sale is checked: the popup refuses a bill the stock cannot cover, a delivery order holds the stock, and dispatch takes it out.
- With no stock location set up yet, the first sale creates one called "Main store". Rename it in Settings → Branch Management.

## Old drafts

Orders saved as drafts by the earlier POS are listed under Billing → Drafts. **Bill this draft** loads the customer, items and rates into the cart; saving the checkout closes the draft ("Billed as SO-…").

## Roles

| Role | Can do |
|---|---|
| Owner | Everything, including allowing a sale over a credit limit |
| Sales Manager, Sales Staff, Franchise Admin | Sell and take payment at checkout |
| Dispatch Manager | Dispatch and mark delivered |
| Accountant | View bills; record payments from Billing or Customers |

## Code

`backend/checkout.ts` (checkout, dispatch, delivered), `backend/service.ts` (credit check on the unpaid part, stock checked once tracked), `src/app/checkout.tsx` (the popup), `src/app/pos-deliveries.tsx` (Deliveries tab), `src/app/client-pos.tsx` (the till), `backend/receipt.ts` (the printed slip), `src/app/print-bill.tsx` (Print bill and paper width). Tests: `tests/checkout.test.ts`, `tests/http.test.ts` (the slip).
