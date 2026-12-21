# Sai Balaji Organic Farms client migration

## Local workspace

The local server uses `data/client.sqlite`. It preserves the previous user accounts and starts with a new business dataset. Prototype activity is isolated in the previous database. Some older entries could not be classified with confidence, so the original files remain intact for recovery. Customer data, source sheets, import staging, SQLite files and backups stay outside Git. No production database was reset.

The first run created no sales, invoices, payments, purchase history, suppliers, stock movements or opening balances. The dashboard shows actual activity from this workspace. Legacy totals are reference fields only. Automated outreach is off. Imported contacts start paused with no assumed consent, terms or credit limits.

## Reconciliation

| Check | Result |
|---|---|
| Product source | Menu_1797432921244 (1).xlsx · STOCK REPORT · A1:O78 |
| Operational spreadsheet rows | 76 of 77 retained with their source IDs and all 15 fields |
| Excluded | 1 inactive Demo Product, H2SHKB0I, retained in the import audit |
| Retained source statuses | 63 active, 3 sold out, 10 archived, 0 inactive |
| Additional label records | White Eggs 30 approved, Brown Eggs 6 and Duck Eggs 6 pending |
| Master records | 79 variant rows. 64 have active status. Only the 3 approved White Eggs variants are configured for draft ordering. |
| Categories | Eggs, Seafood, Spices & Masala Powders, Egg Trays, Batter |
| Selling prices | All 76 source prices present. Two label-only prices pending. No purchase rates inferred from basePrice. |
| Units | All 76 retained source rows lack an explicit unit. White Eggs mappings confirmed independently. 76 of 79 master rows await configuration or review. |
| Special review | Transport, Damage Egg and five offer entries held outside normal selling |
| Counts | 21 numeric counts staged, 55 source quantities missing. Review fractional 302.5 for K3TX3ZV before assigning a unit. |
| Customer source | customers-report (12) (1).xlsx · Customer_Report · A5:F404 |
| Customer outcome | All 399 rows staged, 389 resolved and searchable, 10 held |
| Duplicate number | Rows 196 and 197 held together with no automatic merge |
| Missing names | Rows 131, 143, 144, 148 and 191 |
| Invalid mobile numbers | Rows 303, 330 and 395 |
| Ledger | No balance posted. Confirm what the amounts represent and the effective date first. |

A separate workbook read agreed with stored product fields and customer staging after blank and whitespace normalization. Database integrity and foreign key checks passed. The local `data/migration.json` lists every pending product ID, source exception and exclusion. The private `customer_stage` table retains each row and its review reasons. Do not share raw customer staging externally.

## White Eggs

| Variant | Selling price | Loose stock consumed | ID |
|---|---:|---:|---|
| Piece | ₹5.30 | 1 | 7ZANUY46 |
| Box of 6 | ₹75 | 6 | RASFVIVS |
| Pack of 30 | ₹300 | 30 | white30 |

The reported 26,567 loose eggs are pending at the owner's request. No branch, batch, valuation or count date has been assumed. Drafts leave stock and invoices unchanged. Once ready, verify the physical count by location, unit, cost and batch with the packed-on, best-before and count dates. Post an opening balance against the loose item only. Revise unassigned drafts with an active stock location before confirmation. Credit approval is separate.

In POS, select the size, then tap the photo once per pack. The quantity badge undoes one tap. Cart quantity accepts direct input for large orders. The cart cross removes the line. A test order of 1 piece, 2 six-packs and 1 thirty-pack totaled ₹455.30 and reserved 43 pieces in a disposable database. Dispatch deducted 43. Returning one undelivered six-pack restored 6 on hand and kept those 6 reserved for redelivery.

## Barcode and packaging checks

| Label | EAN-13 | Handling |
|---|---|---|
| White 6 | 0679723020918 | Existing Excel variant |
| White 30 | 0679723020925 | Confirmed label-only variant |
| Brown 6 | 0679723020932 | Pending price and stock mapping |
| Country Chicken 6 | 0679723020949 | Excel status sold out |
| Duck 6 | 0679723020956 | Pending price and stock mapping |
| Quail 12 | 0679723020963 | Confirm unit and stock mapping |

The six original label codes were decoded as strings. All remaining rows lack a verified packaging barcode. SKU-based Code 128 labels are for internal use. Browser testing covered label rendering, keyboard barcode input followed by Enter and undo. A physical scanner and actual printer were unavailable. Before launch, scan each printed size and confirm the exact variant, amount and stock conversion. Review label text and nutrition against approved artwork before commercial printing.

## Verification and limits

The build, type check, source hygiene and 38 automated tests passed. Chrome checks covered 320, 390 and 1440 pixel widths, including Orders, Products, Billing, Masters, Dashboard, Inventory, Customers and WhatsApp. Live read checks verified customer search, catalogue-to-cart navigation and zero opening activity. The test draft was saved only in memory.

The app runs on loopback with the existing automatic local login and role selector. Keep it private. WhatsApp remains a simulation. Franchise routes remain placeholders. The brochure supplies no verified branch balances or live franchise transactions. Product-specific pricing, tax and packaging settings require approval where missing. See the [retail comparison](COMPETITOR-ANALYSIS.md).

## Repeat import and recovery

1. Stop the project server before switching files. Back up the active workspace using `npm run db:backup` with the correct `DATABASE_PATH`. The command uses SQLite VACUUM INTO. Keep any original database, WAL and SHM files together.
2. The original local migration retained `data/crm.sqlite` and created `data/pre-client-backup.sqlite` and `data/before-import-1797600187236.sqlite`. Keep these restricted. The migration command always targets `data/client.sqlite` and reads the previous local account list from `data/crm.sqlite`.
3. Use `npm run db:client` for the two original Downloads workbooks or pass their folder with `npm run db:client -- "path-to-folder"`. Imported rows and audit are committed in one transaction. A matching input digest returns the previous report. Changed initial inputs cannot overwrite a populated workspace. Product Masters imports new rows separately and holds conflicts.
4. For rollback, first preserve any client transactions entered since the switch. With the server stopped, use an unused file name for a copy of the verified standalone backup, for example `data/recovered.sqlite`. Set `$env:DATABASE_PATH='data/recovered.sqlite'` and run `npm start` from this project. To inspect the original intact workspace directly, use `data/crm.sqlite` instead. Check the account, order totals and invoices before further entries.
5. To return to the current client workspace, stop that server, set `$env:DATABASE_PATH='data/client.sqlite'`, then restart. Never use seed or reset on a business database.

