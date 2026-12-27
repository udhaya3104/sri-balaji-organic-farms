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

## Deliveries

Orders billed with *Deliver to customer* appear under **POS → Deliveries**:

| Step | What happens |
|---|---|
| To dispatch | Waiting to leave. Late ones (delivery date passed) are marked. |
| Dispatch | Date and time (now by default), vehicle number (required) and driver name. Stock leaves the store at this point when it is tracked. |
| Delivered | Tick with the time and an optional note. If money is still due, the popup offers Record payment. |

Each row shows the customer with call and WhatsApp, the address and date, the items, the amount and what is still to collect, and the three steps with their times and vehicle.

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

`backend/checkout.ts` (checkout, dispatch, delivered), `backend/service.ts` (credit check on the unpaid part, stock checked once tracked), `src/app/checkout.tsx` (the popup), `src/app/pos-deliveries.tsx` (Deliveries tab), `src/app/client-pos.tsx` (the till). Tests: `tests/checkout.test.ts`.
