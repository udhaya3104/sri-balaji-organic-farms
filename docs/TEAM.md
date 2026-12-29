# Team

The Team Members menu has three pages: **All Team Members**, **Daily Billing** and **Roles & Permissions**. Only the owner sees them.

## Adding a person

1. **Add team member**: full name, **login email**, a password of at least 8 characters and a role.
2. The login email is just the ID they type to sign in. It is not checked (any text of 3–100 characters works, for example `kumar@saibalaji.in` or `kumar.counter`) and nothing is ever sent to it. It is stored in lower case, so `Kumar@Farm.in` and `kumar@farm.in` are the same login.
3. The popup then shows what to hand over: the website, the login email and the password, with **Copy login details**. Hand them over yourself.
4. They open the website and sign in with that login email and password. There is no OTP, no invite link and no mobile number.

A login email can belong to one person only; the form says who already uses it. The owner (and anyone added before December 2026 with a mobile number) can still sign in with that mobile number. One login works on one device at a time; signing in on another device asks first and signs the first device out.

## What each person can use

The form has a **What they can use** section with every feature and three choices: **Off**, **View** or **Change**.

- It starts from the role (Sales Staff, Accountant…). Change any feature and that person gets their own list; **Same as role** puts it back.
- **Dashboard** is always on. **Team** and **Settings** (including Product Masters) stay with the owner and cannot be given to anyone.
- The server enforces it: a feature that is Off is missing from the menu and its data is not sent; View shows it without the buttons that change things; a command for a feature set to View is refused.
- People with their own list show **Own features** in the list, and Roles & Permissions names them under their role.
- Changing someone's role goes back to the new role's features.

## Managing a person

Click a person to see their details, what they can use, and their billing.

- **Edit or reset password**: change the name, login email, role or features, or set a new password. A new password signs them out everywhere.
- **Turn off**: they can no longer sign in and are signed out at once. Their bills keep their name. **Turn on** lets them sign in again. You cannot turn yourself off.
- The list shows each person's login, role, whether they can sign in, when they last signed in, and what they billed today and this month.
- The bills list in a person's view has a **Paid** filter (Cash, UPI, Bank, Other or On credit).

## Daily Billing (who billed what)

Every bill is saved under the login that made it, so each person must have their own login.

- Pick a day (with **Previous day** / **Next day**) or a period. The top shows bills, total billed, money taken (cash / UPI / bank) and the amount given on credit.
- One row per person: bills, billed, cash taken, UPI taken, bank taken, given on credit and the time of the last bill.
- A row opens that person: figures for today, yesterday, last 7 days, this month or last month, and the list of their bills.
- **Billing** (POS) shows the name under each order number and has a **Billed by** filter; **Income** shows who received each payment.

"Money taken" counts payments received by that person on those dates, including dues they collected for older bills, so it can be more than the day's bills minus credit. Payments saved before December 2026 did not record who took them; they are credited to the person who made the bill they paid.

## Roles

Pick the role that matches the job. Each role opens only the screens its people need, and the server enforces it.

| Role | What they do |
|---|---|
| Owner | Everything: sales, money, stock, purchases, team and settings |
| Sales Manager | Sells at the POS, manages customers, follow-ups and WhatsApp, and sees all reports. Cannot change the team or settings |
| Sales Staff | Bills at the POS and takes payment at checkout, adds customers and follow-ups |
| Purchase Manager | Raises purchase orders, receives goods and manages suppliers; sees stock |
| Warehouse Staff | Adds and moves stock; sees orders and deliveries |
| Dispatch Manager | Dispatches orders with the vehicle number and marks them delivered |
| Accountant | Records payments, expenses and petty cash; sees bills, purchases and reports |
| Support Staff | Handles follow-ups and WhatsApp messages |

**Roles & Permissions** shows the same list with exactly which screens each role can open and change, and who has each role. Franchise Admin appears only once franchises are set up. Franchises added in the Franchises menu have their own Team Members page, run by their owner; see [Franchises](FRANCHISES.md).

## Sample people removed

The imported data had six sample people (Divya, Selvam, Revathi, Naveen, Murugan, Priya) with no mobile number or password. They were removed on the next start. One with records attached would be turned off instead, so its history keeps a name.
