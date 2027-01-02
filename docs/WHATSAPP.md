# WhatsApp

One WhatsApp number, owned by Head Office, serves Head Office and every franchise. Customers see one number; each message names the outlet it is from (that outlet's name and phone fill the template's blanks). Built on Meta's WhatsApp Cloud API, with no other provider in between.

## Connecting the number (Head Office's owner, once)

1. **WhatsApp → WhatsApp Settings → step 1.** Copy the **Callback URL** and **Verify token**. In Meta for Developers → your app → WhatsApp → Configuration → Webhook → Edit, paste them and click **Verify and save**. Then subscribe to: `messages`, `message_template_status_update`, `phone_number_quality_update`, `account_update` (and `smb_message_echoes` only if the number also stays on the WhatsApp Business app).
2. **Step 2.** Paste from Meta: WhatsApp Business Account ID and Phone number ID (API Setup), a **permanent** access token (Business settings → Users → System users → Generate token, with `whatsapp_business_messaging` and `whatsapp_business_management`), the App Secret (App settings → Basic), and the App ID (needed only for templates with a photo, video or PDF). Save. The token and the App Secret are encrypted on the server and never shown again.
3. **Step 3. Check connection.** It checks the IDs and token, switches on updates for the app and reads the templates.
4. **Send a test message** to a phone of yours (Meta's ready-made `hello_world`).

## The pages

| Page | What it is for |
|---|---|
| WhatsApp Inbox | Every chat, with unread counts. Reply with text, photos, videos, documents and voice notes; click Reply on a message to quote it. The owner sees every outlet and can move a chat; other staff see their own outlet. After 24 hours without a customer message, only a template can be sent (the chat says so). |
| Message Templates | Templates Meta approves once: ten ready-made ones (bill, order confirmed, out for delivery, delivered, payment pending/received, time to order again, offer with a photo, new outlet, festival wishes). Status changes (approved, rejected with the reason) arrive by themselves. |
| Bulk Messages | One approved template to many customers: choose outlets, areas, customer types, now or later. Shows who gets it, who is left out and why, and the likely charge. Pause, resume or cancel what is not sent yet. |
| Automations | Automatic messages: bill after a counter sale, order confirmed, out for delivery, delivered, payment received, order cancelled, and two daily reminders (payment pending, time to order again). Each uses an approved template; blanks fill in from the sale. |
| Usage & Billing | Messages sent, delivered, read, failed and received, and Meta's likely charge, outlet by outlet and day by day, with export. |
| Failed & Logs | Every failure and Meta warning as it happens; a red count on the menu and a pop-up for new failures. "Send again" on a failed message. |

The checkout's **Bill saved** and the **Billing** page show the bill's WhatsApp ticks, or a **Send on WhatsApp** button once the bill template is chosen in Automations.

## Rules the app keeps

- Bulk and automatic messages go only to customers marked **Agreed to WhatsApp messages** (Customers → edit). Imported customers start as not agreed, with automatic reminders paused.
- **STOP** stops every message until the customer sends **START**. **Stop offers** (a button on marketing templates) stops marketing only; bills and updates still go.
- Offers wait out the quiet hours (Settings, default 9 pm to 8 am India time).
- Replies inside 24 hours of a customer's message are free; outside that, only templates. Meta charges per delivered template: about ₹0.115 for utility and ₹0.86 for marketing, before 18% GST (rates are editable in Settings).

## For developers

| Part | File |
|---|---|
| Meta calls, webhook, sending queue, templates, usage, encryption | `backend/whatsapp.ts` |
| Signed-in API (settings, inbox, files, templates, bulk, automations) | `backend/whatsapp-routes.ts` |
| Bulk audience, cost, quiet hours, pause/resume/cancel | `backend/whatsapp-bulk.ts` |
| Automatic messages and daily reminders | `backend/whatsapp-auto.ts` (listens to `onCustomerEvent` in `backend/service.ts`) |
| Pages | `src/app/whatsapp.tsx`, `wa-inbox.tsx`, `wa-templates.tsx`, `wa-bulk.tsx`, `wa-automations.tsx`, `wa-usage.tsx`, `wa-template-form.tsx`, `wa-bill.tsx`, `wa-alerts.tsx`, `wa-voice.ts` |
| Tests (a fake Meta; nothing real is called) | `tests/whatsapp.test.ts` |

All WhatsApp data lives in Head Office's database (`wa_*` tables); each record names its outlet. Chrome records voice notes as WebM, which WhatsApp refuses, so `wa-voice.ts` rewraps them as Ogg Opus in the browser. Security details are in `docs/security-checklist.md`.
