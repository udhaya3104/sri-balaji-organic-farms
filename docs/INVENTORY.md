# Inventory operations

## First use

1. In Settings → Branch Management, configure each real stock location, its type and ownership. Assign Franchise Admin users to their franchise.
2. In Product Masters confirm packs, prices, tax and reorder levels. A pack consumes its linked product in base units. In Masters → Business Rules configure divisions, loss and adjustment reasons and optional fields.
3. Choose Inventory → Stock Overview → Add Stock and the entry type Opening stock. Choose the location and count date. Every product is listed once: type the counted quantity and the cost per unit, and leave the rest empty. Fill from stock report copies the imported quantities (zero rows are skipped). Egg products need a best-before date, filled in from Product Masters shelf days when set. Use + Batch on a row for a second batch of the same product.
4. A product without a stock unit shows a unit dropdown (owner only). The unit is suggested from the category or the name (a box is counted in boxes). It is saved to Product Masters when you post, as a loose product sold per that unit. A unit that would duplicate another sellable variant of the same family is flagged before posting; set packs up in Product Masters instead.
5. Batch number (automatic), packed-on date, allocation, verifier, remarks, attachment and the Excel template are under More details. The template takes up to 300 rows. Keep SKU and barcode cells as text, use rupees per base unit and ISO dates.
6. Review, then Confirm & post stock. Only the owner records opening stock, so this review is the approval. Opening balances create no purchase or payable. Once a product has moved at a location, use Adjust Stock there.

## Daily work

- Add Stock → Received from supplier posts accepted units only. Choose the location, supplier and invoice number, then type the quantities. Cost per unit comes from Product Masters or the purchase order. Rejected quantity, discount and tax per product, and the supplier bill, are under More details. An order may be received in parts with distinct supplier invoice references. Purchase returns require approval and reduce the original supplier batch. On posting, a return settled by debit note lowers the supplier balance (DN-####); a replacement changes no money. See `docs/PURCHASING.md`.
- Adjust, transfer and wastage forms add products from a dropdown and choose the batch that expires first. For a full count, choose Add all products with stock. Only rows that differ from the system are submitted.
- Transfers between company locations reserve stock at approval. Dispatch deducts it from the source. The destination can confirm partial deliveries. Remaining units stay in transit. Only the owner can record a verified return to source. Supply independently owned locations by invoice.
- For a stock count, select the batch and enter the physical count. The server calculates variance and checks the current lot again on approval. Use Wastage & Damage for losses and avoid a second adjustment. Loss approval creates an expense. Confirmed recovery offsets it once.
- A confirmed order reserves stock, dispatch releases the hold and issues stock, and delivery does not reissue it. Counter sales issue immediately. Sellable returns restore the original layers. Damaged returns remain quarantined.
- Reports & Analytics → Inventory Reports supports Excel, CSV and browser Print / Save as PDF. End dates control balance views. Start dates apply to period activity. Movement order is by posting date, then insertion order. Compare quantities within the same unit.

## Valuation and access

The implementation uses actual lot cost and selects the earliest unexpired best-before date first, then receipt date. Receipt discount reduces cost, rounded to paise per base unit. Taxes and extra charges affect the invoice only. Potential retail uses the base product's configured price. Finance compares period invoices net of credits with period issues net of sellable returns. The profitability report follows invoice lines through the selected end date. Unfulfilled invoices may show revenue before issue cost. Review these conventions before financial sign-off.

The local demo supports role switching. Use it only on a trusted computer. Production requires separate reviewed authentication and deployment. The original non-demo sign-in supports the owner. This change does not deploy a production service.

## Implementation and verification

Migration 3 adds stock documents, evidence files and uniqueness constraints. The existing SQLite movements table is append-only. Commands use an immediate transaction, request key, document version and audit event. The inventoryDoc command handles posting and workflow changes. Stock preview and attachment routes under /api/stock require a session and authorization. The subscriptionOrder command deduplicates a subscription ID and occurrence date, then uses normal order fulfillment. Scheduling recurring plans remains a responsibility of the subscription module.

Run npm run check with Node 24. The inventory tests use an isolated database and cover approvals, duplicate submissions, partial transfers, returns, FEFO, Excel validation, franchise boundaries, wastage, recovery and stock reconciliation.

## Stock from Head Office (franchises)

A franchise asks Head Office for stock in Inventory → Stock from Head Office, follows it on the way (courier and LR number) and counts it in when it arrives; it then goes into the franchise's main location with Head Office's bill. See [Franchises](FRANCHISES.md).
