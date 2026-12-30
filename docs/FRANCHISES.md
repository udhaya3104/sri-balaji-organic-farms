# Franchises

Head Office adds franchises in the **Franchises** menu. Each franchise is a business of its own. It has its own login, its own POS, bills, customers, stock, purchases, money, reports and team. A franchise sees only its own records, never Head Office's or another franchise's. Only Head Office's owner sees the Franchises menu.

The menu has seven pages: **Franchise Overview**, **All Franchises**, **Franchise Performance**, **Stock Requests**, **Live Activity**, **Franchise Team Members** and **Franchise Settings**.

## Adding a franchise

1. **Add franchise**: enter the franchise name, the owner's name, the owner's mobile, the area and a password of at least 8 characters. **More details** holds the address, GSTIN, opening date and notes.
2. The login ID is made from the name, for example `merchant.annanagar` for "Anna Nagar". You can change it. The start (`merchant.`) is set in Franchise Settings.
3. The popup shows what to hand over: the website, the login ID and the password, with **Copy login details**. Nothing is sent anywhere, so hand them over yourself.
4. The franchise owner signs in on the same website with that login ID and password. They are the owner inside their franchise and add their own team in **Team Members**. Each person signs in with their own login, and the owner decides what each person can use.

When a franchise is added, it gets:

- Head Office's products and prices, with no stock;
- Head Office's expense categories;
- a customer in Head Office's books called "<name> (Franchise)", which is how Head Office bills it for stock.

## Seeing how each franchise is doing

- **Franchise Overview**: today's bills, money not paid and collected, this month's sales and profit, who signed in today and the last activity, per franchise. It also shows sales by franchise and the live feed.
- **All Franchises**: the list. Click a franchise to open its page, which shows:
  - its profit & loss for any period, against the period before;
  - where the money went (expenses by category) and salaries by person;
  - month by month;
  - its team and what each person billed;
  - its stock requests and what is happening there.
- **Franchise Performance**: every franchise side by side for a period: bills, net sales, money collected, cost of goods, gross profit, salaries, other expenses, net profit, customer dues and what it owes Head Office. It can be exported.

Salaries are the franchise's expenses under the salaries category, with the person as the sub-category. The expense form offers the team's names there.

## Looking inside a franchise

**Look inside** (on a franchise card or page), or the branch picker at the top, opens that franchise's own screens: dashboard, POS, bills, stock, money and reports. A green bar says which franchise you are in.

It is read only. Nothing can be changed there, and the server refuses any change. **Back to Head Office** returns.

## Stock requests

Asking Head Office for stock is the only thing a franchise does with Head Office. Head Office is not one of the franchise's suppliers, so it does not appear in the franchise's Purchases, supplier bills or payables.

1. The franchise opens **Inventory → Stock from Head Office → Request stock**. It types how many of each product it needs in one sheet (up to 30 products), with an optional needed-by date and note. That page lists its requests: **Waiting**, **Sent** (with the courier and LR number) and **All**. Opening one only shows it; there is nothing to do there.
2. Head Office's owner is alerted within about 15 seconds, wherever they are in the app (also while looking inside a franchise): a chime, a **New stock request** popup with **Open** and **Later**, a red count beside Franchises → Stock Requests and a dot on the bell. With the tab in the background, a desktop notification shows too, once the browser has been allowed to show them (it asks on the first click). Browsers play sound only after a click on the page, so the chime may stay silent until then. Each request alerts once per browser.
3. Opening it shows what was asked and what each stock location has. Head Office then:
   - sets how many to send, never more than the franchise asked for, nor more than the location has when it counts that stock. A line that is too high turns red and says why. If the location does not count that stock, the screen says so: add the stock in Inventory to have it checked. Loose eggs and packs made from them (a box of 6, a tray of 30) are one stock: those lines are marked "Same stock as WHITE EGG", the quantities start so that together they fit, and each line can take only what the others leave. The server checks the send as a whole too, and says what it adds up to;
   - sets the rate (it starts from the rule in Franchise Settings). A rate that is not below the franchise's own selling price is marked "no margin", and the confirmation repeats it: usually the product has no franchise rate in Product Masters;
   - enters the courier or transport, the tracking/LR number and any courier charges;
   - clicks **Bill and send**. A confirmation popup first lists every product: asked, sending, the difference and the amount. Products sent short or not at all are marked, with a warning that the franchise gets, and is billed for, only what is sent. It also shows the store it goes from, the franchise it goes to, the courier and LR, and the bill total. **Yes, bill and send** makes a credit bill to the franchise and takes the stock out of that location. The amount shows in Receivables. **Go back and change** returns to the sheet.
4. The send shows in **POS → Deliveries → Dispatched**, marked "Stock to franchise" with the SR number, from the store to the franchise, with the courier and LR. Filter **Stock to franchises** (or search by SR, courier or LR) to follow them, and click **Delivered** when the courier confirms. The request's Sent view shows the same From, To, Courier and delivery status, and has a **See in Deliveries** button.
5. The stock goes into the franchise's main location at once, with the same batch dates. Its cost is the billed rate with the courier charges spread over it, so the franchise's profit & loss shows the right cost of goods. Stock Movements shows it as "Receipt from Head Office".
6. Head Office can also **Decline**. A popup asks for the reason: pick a common one (out of stock, not enough right now, will send with the next lot, quantity too high, product not available) or type what happened. The franchise sees it.
7. If something arrives broken or short, the franchise records it in **Wastage & Damage** like any loss and tells Head Office, which can give a credit note.

What a franchise owes for stock is kept at Head Office: the franchise's customer in Receivables, and "Owes Head Office" on its card. Record their payments there.

Franchises made before December 2026's change had Head Office as a supplier. At start-up the server removes it where nothing uses it, and adds any stock that was sent but not yet counted in.

## Live Activity

Everything that happens in Head Office and every franchise, newest first: bills, payments, expenses, stock, deliveries, stock requests, customers and team changes. It refreshes every 15 seconds while the page is open. Filter it by branch or by kind; sign-ins show only when **Show sign-ins** is ticked.

## Franchise Team Members

Every franchise's team in one list: role, login, whether they can sign in, last sign-in, and billing today and this month. People who are turned off are under **Inactive**. Head Office can set a new password for anyone, or turn someone off or on again (a popup asks first, with an optional reason). Both are written to that franchise's activity log as done by Head Office, with the reason.

## Franchise Settings

- **Login IDs start with**: `merchant.` by default.
- **Price of stock sent to franchises**: franchise rate (from Product Masters), purchase cost or selling price. It only fills in the rate; you can change any rate when sending.
- **What every franchise can use**: POS, products, stock, customers, money, reports, team and company profile are always on. Deliveries, buying from their own suppliers, suppliers, customer follow-ups and WhatsApp can be switched off for all franchises.
- **Send products to all franchises**: adds products Head Office created later, and can also update names, photos and prices of the products they have.

## Pausing a franchise

**Pause** opens a popup that asks for the reason. It signs everyone in that franchise out at once, and nobody there can sign in until **Resume**. Their records stay.

## Bills

A franchise's bills carry its own name, address, phone and bill numbers. The FSSAI licence printed on them is the one the franchise enters in **Settings → Company Profile → Edit details** (14 digits); until it does, none is printed. Head Office's licence stays on the product labels, where Head Office is the packer.

## How it is built

- Each franchise has its own database: in PostgreSQL, a schema `fr_<id>` in the same database (one more connection per franchise); locally, a file `franchises/<id>.sqlite` beside the main database. See `backend/franchise.ts`.
- One sign-in page serves everyone. The server finds which business a login belongs to, so a login ID, email or mobile can belong to one business only.
- The nightly backup includes every franchise and checks each restore.
