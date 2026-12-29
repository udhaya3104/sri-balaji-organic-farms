# Finance

The Finance menu has six pages: **Financial Overview**, **Income**, **Expenses**, **Petty Cash**, **Receivables** and **Payables**. Every list has a date filter and exports to Excel, CSV or Print / PDF. Filters are remembered per user.

Money is kept in paise (whole numbers) everywhere, so totals never drift by a paisa.

## Financial Overview

One page that answers "how is the money doing?" for any period (today, yesterday, last 7 days, this month, last month, this financial year from 1 April, all time or custom dates).

- **Top figures:** sales billed, money received (cash / UPI / bank), money paid out (expenses + suppliers), and the amount still to collect.
- **Money in and out:** received by method, paid out by type, and the difference.
- **Where things stand:** to collect from customers, to pay suppliers, cash in hand (from Petty Cash), and a rough profit (sales − supplier bills − expenses; stock left over is not counted). Each line opens its page.
- **Day by day:** one row per day. A row opens the day: every bill (with who made it), every payment and every expense.

## Income (payments received)

Every customer payment, newest first, with the customer, method, reference, the bills it paid and **who received it**.

- Tabs by method (All, Cash, UPI, Bank, Other) and **Reversed**. Filter by who received the money.
- A payment opens its details. If part of it is still an advance, **Use advance for bills** applies it to unpaid bills.
- **Reverse** (Owner and Accountant only) needs a reason. The payment stays in the list as reversed and the bills it paid become unpaid again. Use this only for a payment entered by mistake.

### Receive payment

One popup is used everywhere money comes in: Finance → **Receive payment**, **Collect** on Receivables, **Record payment** on a bill in Billing, and on the customer profile.

1. Pick the customer. The list is sorted by who owes the most and shows each one's dues.
2. **Pay for:** all dues (oldest bill first) or one bill. **All dues** / **Full bill** fills the amount.
3. Choose Cash, UPI or Bank, add the reference if needed, then save.
4. The popup shows exactly which bills will be paid. Anything above the dues is kept as an advance for the next bills.

## Expenses

Money spent on running the business: diesel, vehicle repair, wages, loading, packaging, rent, electricity, phone, tea and food, or any other category you type.

- **Add expenses** opens a sheet: one date, then up to 30 rows (category, sub-category, amount, paid by, paid to, note). Empty rows are skipped. All rows are saved together or not at all.
- **Masters → Expense Categories** (or **Categories** on this page) is where the owner or accountant keeps the list: add, rename or remove categories and give each its own sub-categories (for example *Diesel & fuel → Generator*). Changes save together with **Save changes**. Past expenses keep the names they were saved with. **Other** is always there for a one-off, typed when adding.
- Fuel and vehicle categories (names with diesel, petrol, fuel, vehicle, tyre, van or truck) list the vehicles from Deliveries → Vehicles as sub-categories by themselves, so each cost is booked under a vehicle number and shows in that vehicle's history.
- Filters: period, category, sub-category (once a category is chosen) and paid by.
- A row opens the expense to correct it. **Void** needs a reason: the expense stays in the list under **Voided** and leaves every total.
- "Where the money went" shows the spend per category for the period.
- Stock wastage is a stock loss, not money paid, so it stays in Inventory and is not counted here.

## Petty Cash (the cash drawer)

Follows the cash in the shop drawer without double entry.

1. **Enter opening cash** once: the cash in the drawer today. The cash book starts from that day.
2. From then on these are added by themselves: cash payments from customers (in), cash expenses and cash paid to suppliers (out).
3. **Move cash** records cash you add to the drawer, deposit in the bank, or the owner takes.
4. **Count cash** at day end: type what is in the drawer. The page shows **Matched**, **Short ₹…** or **Extra ₹…** against what should be there.

The next day starts from the counted amount, so a difference shows once, on the day it happened, and is not carried into every later day. A day opens to show every entry; a cash entry or a count can be voided there with a reason.

## Receivables (to collect)

Customers who owe money, the oldest unpaid bill first.

- Tabs by age of the oldest bill: 0–7 days, 8–30, 31–60, over 60. Sort by amount, oldest bill or name.
- **Collect** opens Receive payment for that customer. **Remind** opens WhatsApp with a ready message listing the bills and the amount (nothing is sent until you press send in WhatsApp).
- A customer opens their unpaid bills, with **Collect** per bill and a link to the statement.

## Profit & Loss (Reports → Profit & Loss)

For the owner, accountant and purchase manager (it uses stock costs). Pick a period; it is compared with the same number of days just before.

| Line | Where it comes from |
|---|---|
| Sales billed, less returns and credit notes = **Net sales** | Bills dated in the period |
| Cost of the goods sold | The stock cost of what left the shelves for those bills (customer returns put it back). Stock is a cost when it is sold, not when it is bought. |
| **Gross profit** (and margin %) | Net sales − cost of goods |
| Stock written off, stock count difference | Wastage documents and stock adjustments at their stock cost |
| Expenses, by category | Finance → Expenses (costs added to a goods receipt are already in the stock cost) |
| **Net profit** (or loss) | Gross profit − write-offs ± count difference − expenses |

Bills whose stock had no cost recorded (opening stock entered without a price) are counted and a warning says the profit is overstated until the cost is added. Long periods also get a month-by-month table. Both export to Excel, CSV or PDF.

## Payables

Money owed to suppliers. This is the payables page from Purchases (supplier bills, ageing and payments); see [purchasing](PURCHASING.md).

## Who can do what

| Role | Finance pages | Can record |
|---|---|---|
| Owner | All | Payments, reversals, expenses, petty cash |
| Accountant | All | Payments, reversals, expenses, petty cash |
| Sales Manager | All, to view | Nothing in Finance (takes payment at POS checkout) |
| Sales Staff | None | Takes payment at POS checkout only |

The server checks every action against the role, whatever the screen shows.

## What was removed

The old Finance placeholders **Credits** and **Settlements** were removed. Credit given to a customer is their dues (Receivables); settlement is Receive payment.
