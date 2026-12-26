# Customers

The Customers menu has three pages: **All Customers**, **Customer Follow-ups** and **Customer History**. Every customer opens in one profile, from any of those pages, from global search, from the dashboard and from POS.

## Where the customer list came from

The 389 active customers were imported from the client's report `customers-report.xlsx` (sheet Customer_Report, 399 rows). Each imported record keeps the name, mobile number and the old system's order count and order amount ("Before CRM" in the profile). Ten rows were held back: 5 had no name, 3 had an invalid mobile number and 2 repeated a mobile number already in the list. There is no demo customer in the database: every customer id starts with `client-`.

The imported list had no area, category, address or credit terms. Add them when you edit a customer; the All Customers page reminds you while more than 50 customers have no area or category.

## All Customers

- Search by name, mobile or code; filter by category and area; sort by recent purchase, name, sales, amount to collect, earlier orders or newest.
- Tabs: **Buying now** (bought in the last 30 days), **Going quiet** (bought before, nothing for 30+ days), **No orders yet** (nothing in the CRM; earlier orders may exist), **To collect** (balance due), **Archived**.
- Each row shows the mobile number with call and WhatsApp buttons, the last order, orders (and earlier orders), sales, the amount to collect, the next follow-up and the status. More columns (area, earlier sales, average order, credit limit, contact person) can be turned on from the column menu.
- Filters, sort and tab are remembered per user. Every list exports to Excel, CSV or Print / PDF.

## Adding and editing

The form asks for four things: name, mobile, category and area. Everything else is under **More details**: contact person, GST number, address, credit limit, payment days, usual reorder interval, WhatsApp consent, paused reminders and notes.

- A mobile number can belong to one customer only. The form warns while you type ("Already saved as …") and the server refuses a duplicate. `+91` or a leading `91` is removed.
- Two customers may share a name (the imported list has five such pairs); the mobile number tells them apart.
- An empty credit limit means **no limit**: sales are not checked against credit. Set a limit on a customer to have sales above it refused (the owner can still override).
- Two people editing the same customer: the second save is refused with "changed by someone else", so nothing is overwritten silently.

## The profile

Figures at the top: sales in the CRM, orders, average order, amount to collect (with overdue), last order and the earlier orders from before the CRM. Buttons: call, WhatsApp, Edit, Archive or Restore, Record payment, Plan follow-up and New sale.

| Tab | Shows |
|---|---|
| Overview | Details, the next follow-up (mark done or move it) and the products the customer usually buys |
| Orders | Every order with its items, status and payment; opens the bill |
| Payments | Every payment, how much went to bills and how much is left as advance |
| Statement | Opening balance, each bill and payment with a running balance, closing balance, for any period; exports |
| Follow-ups & notes | Every follow-up planned and its outcome, team notes, and a box to add a note |
| Timeline | Everything that happened, newest first: import, orders, payments, returns, follow-ups and notes |

**Archive** takes a customer out of the active list without deleting anything. A reason is optional and is kept in the notes. Archiving closes the open follow-up and stops WhatsApp messages. **Restore** brings the customer back.

## Follow-ups

A customer has **at most one open follow-up**.

- Planning a new one while another is open first asks **what happened** with the old one (Will order soon, Order taken, Paid, No answer, Not interested, or your own words). The answer is written to the customer's notes, the old follow-up is closed and the new one replaces it.
- **Done** asks what happened and can plan the next follow-up in the same step.
- **Move** changes the date (today or later) with an optional note.
- A sale to the customer closes the open follow-up with the order number.
- **Find customers due to reorder** plans follow-ups from each customer's usual buying interval, and skips customers who already have one.
- Tabs: Late, Today, Upcoming (any later date) and Done.

## Customer History

Every order, payment, follow-up and note, grouped by date, for any period (this month by default). Filter by customer, type or text. Choosing a customer also shows the statement summary for the period, with a link to the full statement.

## Dashboard

The dashboard was cut down to what the owner checks every day, for a chosen period (today, yesterday, last 7 days, this month, last month, this year or custom dates), each figure compared with the period before:

- Sales, orders, eggs sold and money collected.
- Sales and collections per day (per week or month for long periods).
- **Eggs sold by pack size**: single egg, box of 6 and tray of 30, with packs, eggs and sales, and a table by egg type.
- Top customers and top products.
- Money to collect (oldest first, with call and WhatsApp), today's follow-ups and egg stock.

Money figures are hidden from roles that may not see payments or reports.

## Roles

| Role | Customers | Follow-ups |
|---|---|---|
| Owner, Sales Manager, Sales Staff | Add, edit, archive, restore, notes | Plan, done, move |
| Franchise Admin | Add, edit, archive, restore and notes for its own location | — |
| Support Staff | View | Plan, done, move |
| Accountant, Dispatch Manager | View | — |

## Code

`backend/customers.ts` (save, archive, restore, notes, follow-up rules, credit check), `backend/service.ts` (command routing, roles), `src/app/customers.tsx`, `src/app/customer-form.tsx` and `src/app/customer-model.ts` (pages, profile, statement, timeline), `src/app/dashboard.tsx` and `src/app/dashboard-model.ts`. Tests: `tests/customers.test.ts`.
