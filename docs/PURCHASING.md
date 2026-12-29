# Purchasing

The Purchases menu covers the whole buying cycle: order → receive goods → supplier bill → pay → return or close. Every step is recorded against the supplier and shows in Purchase History.

## Before the first purchase

1. The owner adds at least one active stock location (Settings → Branch Management). Goods are received into a location.
2. Add suppliers (Purchases → Suppliers), or add one while writing the first order. Payment terms (days) set each bill's due date.
3. Products are ordered in their loose stock unit (for example eggs, not trays). A product with no stock unit yet takes the unit typed on the order.

## Flow

| Step | Page | What happens |
|---|---|---|
| Order | Purchase Orders → New | Choose supplier and delivery location, type quantity, unit, rate and tax for each product. Save as Draft, or Place order. A draft or an order with nothing received can still be edited or cancelled (reason required). Print or share by WhatsApp. |
| Add to stock now | Purchase Orders → New, tick **Add to stock now** (on by default) | When the goods arrived with the order, **Place order & add to stock** receives every line in full at once: a goods receipt is posted (batch = PO number, invoice = the reference) and stock rises straight away. Untick it to place the order and receive later. A product with no stock unit is set up from the order line's unit (owner); otherwise the order asks you to set the unit first. |
| Receive | Order → Receive goods, or Goods Receipts | Posts a GRN with the accepted quantity. Stock rises only by accepted units. An order can be received in parts; the order moves to Partially received, then Received. Over-receiving is refused. |
| Bill | Supplier Bills, or the bill section of the receipt | The supplier's invoice number is checked for duplicates per supplier. A bill can be linked to one receipt. Due date = bill date + supplier terms. Any unused supplier credit is applied to a new bill at once. |
| Pay | Supplier Payments → New | Pays the oldest due bills first, or the amounts you choose. Tick "Advance — not for a bill yet" to pay before a bill exists; the advance is applied to the next bill. Duplicate references (same method) are refused. |
| Return | Purchase Returns | Goes through approval. On posting, "Debit note" lowers the supplier's balance (DN-####, applied to open bills automatically); "Replacement goods" changes no money. |
| Close short | Order → Close short | For a partly received order the supplier will not complete. A reason is required; the rest is no longer expected. |

Document numbers start at 1001: PO-, BILL-, PAY- and DN- each count on their own; GRN- and PR- share the stock document counter with other stock entries.

## Records and reports

- **Purchase History**: every order and direct receipt, with its steps and a dated timeline (placed, received, billed, paid, returned, closed).
- **Supplier profile**: statement with opening balance, running balance and closing balance for any period, plus the supplier's orders, bills and payments.
- **Purchase reports** (Reports → Purchases / Suppliers): by supplier, by product, monthly, rate history, payables ageing (not due, 1–30, 31–60, 61–90, 90+ days late) and supplier performance (on-time delivery, fill rate, rejection rate, lead time).
- Every list exports to Excel, CSV or Print / PDF. Filters are remembered per browser.

## Corrections

- Void a bill: owner only, and only when no payment is applied to it. The receipt becomes free for a new bill.
- Reverse a supplier payment: owner only. The payment stays on record as reversed and its amounts return to the bills.
- Debit notes cannot be reversed by hand; they follow their purchase return.

## Roles

| Role | Can do |
|---|---|
| Owner | Everything, including voids and reversals |
| Purchase Manager | Orders, receipts, bills, returns, suppliers; sees purchase costs |
| Accountant | Supplier payments and expenses; sees purchases and suppliers |
| Others | No purchase data or costs |

## Code

`backend/purchasing.ts` (orders, bills, payments, debit notes, snapshot), `backend/inventory.ts` (receipts and returns), `src/app/purchasing.tsx` and `src/app/purchase-model.ts` (pages, timeline, statement, reports). Tests: `tests/purchasing.test.ts`.
