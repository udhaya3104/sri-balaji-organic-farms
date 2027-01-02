import {
  BarChart3, Boxes, Building2, Contact, LayoutDashboard, MessageCircle,
  Package, Settings, ShoppingBag, ShoppingCart, Ticket, Users, Wallet,
  type LucideIcon,
} from 'lucide-react';

// The server authorizes the original workspace keys. A URL never grants a role
// or registers a new API module. Unbuilt destinations render a static notice.
export type WorkspaceKey = 'dashboard' | 'orders' | 'deliveries' | 'inventory' |
  'purchases' | 'suppliers' | 'customers' | 'follow-ups' | 'payments' | 'expenses' |
  'whatsapp' | 'campaigns' | 'automations' | 'reports' | 'settings' | 'staff' | 'franchises';

export type Destination = {
  path: string;
  title: string;
  page: WorkspaceKey;
  pending?: boolean;
  tab?: string;
  create?: string;
  /** Shown only at Head Office, or only inside a franchise. */
  only?: 'hq' | 'franchise';
};
type Group = { title: string; icon: LucideIcon; items: Destination[]; direct?: boolean };
const planned = (path: string, title: string, page: WorkspaceKey): Destination =>
  ({path, title, page, pending: true});

// POS → Deliveries: dispatch with the vehicle number, then mark delivered (src/app/pos-deliveries.tsx).
export const deliveries: Destination = {
  path:'pos/deliveries', title:'Deliveries', page:'deliveries',
};
export const navigation: Group[] = [
  {title:'Dashboard', icon:LayoutDashboard, direct:true, items:[
    {path:'dashboard', title:'Business Overview', page:'dashboard'},
  ]},
  {title:'POS', icon:ShoppingCart, items:[
    {path:'pos/orders', title:'Orders', page:'orders', create:'order'},
    {path:'pos/billing', title:'Billing', page:'orders'},
    {path:'pos/products', title:'Products', page:'orders', create:'order'},
    deliveries,
  ]},
  {title:'Inventory', icon:Package, items:[
    {path:'inventory/overview', title:'Stock Overview', page:'inventory', create:'stock'},
    {path:'inventory/movements', title:'Stock Movements', page:'inventory', create:'stock'},
    {path:'inventory/transfers', title:'Stock Transfers', page:'inventory', create:'transfer'},
    {path:'inventory/damage', title:'Wastage & Damage', page:'inventory', create:'stock'},
    {path:'inventory/adjustments', title:'Stock Adjustments', page:'inventory', create:'stock'},
    {path:'inventory/head-office', title:'Stock from Head Office', page:'inventory', only:'franchise'},
  ]},
  {title:'Purchases', icon:ShoppingBag, items:[
    {path:'purchases/orders', title:'Purchase Orders', page:'purchases', create:'purchase'},
    {path:'purchases/receipts', title:'Goods Receipts', page:'purchases', create:'receive'},
    {path:'purchases/bills', title:'Supplier Bills', page:'purchases', create:'bill'},
    {path:'purchases/payments', title:'Supplier Payments', page:'purchases', create:'supplierPayment'},
    {path:'purchases/returns',title:'Purchase Returns',page:'purchases'},
    {path:'purchases/history', title:'Purchase History', page:'purchases'},
    {path:'purchases/suppliers', title:'Suppliers', page:'suppliers', create:'supplier'},
  ]},
  {title:'Customers', icon:Contact, items:[
    {path:'customers/all', title:'All Customers', page:'customers', create:'customer'},
    {path:'customers/follow-ups', title:'Customer Follow-ups', page:'follow-ups', create:'task'},
    {path:'customers/history', title:'Customer History', page:'customers'},
  ]},
  // No subscription permissions exist yet. Limit these empty
  // workspaces to the existing owner-only configuration permission.
  {title:'Subscriptions', icon:Ticket, items:[
    planned('subscriptions/plans','Membership Plans','settings'),
    planned('subscriptions/active','Active Memberships','settings'),
    planned('subscriptions/vouchers','Gift Vouchers','settings'),
    planned('subscriptions/offers','Discounts & Offers','settings'),
    planned('subscriptions/referrals','Referral Management','settings'),
    planned('subscriptions/renewals','Renewals','settings'),
  ]},
  // Head Office only (src/app/franchises.tsx). Inside a franchise this section is switched off by the server.
  {title:'Franchises', icon:Building2, items:[
    {path:'franchises/overview', title:'Franchise Overview', page:'franchises', create:'franchise'},
    {path:'franchises/all', title:'All Franchises', page:'franchises', create:'franchise'},
    {path:'franchises/performance', title:'Franchise Performance', page:'franchises'},
    {path:'franchises/requests', title:'Stock Requests', page:'franchises'},
    {path:'franchises/activity', title:'Live Activity', page:'franchises'},
    {path:'franchises/team', title:'Franchise Team Members', page:'franchises'},
    {path:'franchises/settings', title:'Franchise Settings', page:'franchises'},
  ]},
  {title:'Finance', icon:Wallet, items:[
    {path:'finance/overview', title:'Financial Overview', page:'payments'},
    {path:'finance/income', title:'Income', page:'payments'},
    {path:'finance/expenses', title:'Expenses', page:'expenses'},
    {path:'finance/petty-cash', title:'Petty Cash', page:'payments'},
    {path:'finance/receivables', title:'Receivables', page:'payments'},
    {path:'finance/payables', title:'Payables', page:'payments'},
  ]},
  // One Head Office number for every outlet (src/app/whatsapp.tsx, backend/whatsapp.ts).
  {title:'WhatsApp', icon:MessageCircle, items:[
    {path:'whatsapp/inbox', title:'WhatsApp Inbox', page:'whatsapp', create:'message'},
    planned('whatsapp/templates','Message Templates','whatsapp'),
    {path:'whatsapp/campaigns', title:'Campaigns', page:'campaigns', create:'campaign'},
    {path:'whatsapp/automations', title:'Automations', page:'automations'},
    {path:'whatsapp/usage', title:'Usage & Billing', page:'settings'},
    {path:'whatsapp/logs', title:'Failed & Logs', page:'settings'},
    {path:'whatsapp/settings', title:'WhatsApp Settings', page:'settings', only:'hq'},
  ]},
  {title:'Reports & Analytics', icon:BarChart3, items:[
    {path:'reports/sales', title:'Sales Reports', page:'reports', tab:'Areas'},
    planned('reports/orders','Order Reports','reports'),
    {path:'reports/products', title:'Product Reports', page:'reports', tab:'Products'},
    {path:'reports/inventory',title:'Inventory Reports',page:'reports'},
    {path:'reports/purchases', title:'Purchase Reports', page:'reports'},
    {path:'reports/wastage',title:'Wastage Reports',page:'reports'},
    {path:'reports/customers', title:'Customer Reports', page:'reports', tab:'Customers'},
    {path:'reports/suppliers', title:'Supplier Reports', page:'reports'},
    planned('reports/subscriptions','Subscription Reports','reports'),
    {path:'reports/franchises', title:'Franchise Reports', page:'franchises'},
    {path:'reports/financial', title:'Financial Reports', page:'reports', tab:'Aging'},
    {path:'reports/pnl', title:'Profit & Loss', page:'reports'},
    planned('reports/staff','Staff Performance Reports','reports'),
  ]},
  {title:'Masters', icon:Boxes, items:[
    {path:'masters/products', title:'Product Masters', page:'settings', create:'product'},
    {path:'masters/expenses', title:'Expense Categories', page:'expenses'},
    planned('masters/categories','Categories & Subcategories','settings'),
    planned('masters/units','Units & Quantities','settings'),
    planned('masters/pricing','Pricing & Discounts','settings'),
    planned('masters/gst','GST & Billing','settings'),
    planned('masters/customers','Customer Categories','settings'),
    planned('masters/suppliers','Supplier Categories','settings'),
    planned('masters/payments','Payment Methods','settings'),
    planned('masters/statuses','Order & Delivery Statuses','settings'),
    planned('masters/barcodes','Barcode & Labels','settings'),
    planned('masters/fields','Custom Fields','settings'),
    {path:'masters/rules',title:'Business Rules',page:'settings'},
  ]},
  {title:'Team Members', icon:Users, items:[
    {path:'team/members', title:'All Team Members', page:'staff'},
    {path:'team/billing', title:'Daily Billing', page:'staff'},
    {path:'team/roles', title:'Roles & Permissions', page:'staff'},
  ]},
  {title:'Settings', icon:Settings, items:[
    {path:'settings/company', title:'Company Profile', page:'settings', create:'settings'},
    {path:'settings/branches', title:'Branch Management', page:'settings', create:'warehouse'},
    {path:'settings/business', title:'Business Configuration', page:'settings', create:'settings'},
    {path:'settings/whatsapp', title:'WhatsApp Integration', page:'settings', only:'hq'},
    planned('settings/printing','Billing & Printing','settings'),
    planned('settings/notifications','Notifications','settings'),
    {path:'settings/audit', title:'Security & Audit Logs', page:'staff'},
    {path:'settings/backup', title:'Backup & Restore', page:'settings', only:'hq'},
  ]},
];

export const destinations = navigation.flatMap(group => group.items);
// Served by the Purchases workspace (src/app/purchasing.tsx).
export const purchasePaths = ['purchases/orders','purchases/receipts','purchases/bills','purchases/payments','purchases/history',
  'purchases/suppliers','reports/purchases','reports/suppliers','finance/payables'];
// Served by the Finance workspace (src/app/finance.tsx); payables are in Purchases.
export const financePaths = ['finance/overview','finance/income','finance/expenses','finance/petty-cash','finance/receivables','masters/expenses'];
// Served by the Team workspace (src/app/team.tsx).
export const teamPaths = ['team/members','team/billing','team/roles'];
// Served by the Franchises workspace (src/app/franchises.tsx).
export const franchisePaths = ['franchises/overview','franchises/all','franchises/performance','franchises/requests','franchises/activity',
  'franchises/team','franchises/settings','reports/franchises'];
// Served by the Customers workspace (src/app/customers.tsx).
export const customerPaths = ['customers/all','customers/follow-ups','customers/history'];
const byPath = new Map(destinations.map(item => [item.path, item]));
const aliases: Record<WorkspaceKey, string> = {
  dashboard:'dashboard', orders:'pos/orders', deliveries:deliveries.path,
  inventory:'inventory/overview', purchases:'purchases/orders', suppliers:'purchases/suppliers',
  customers:'customers/all', 'follow-ups':'customers/follow-ups', payments:'finance/receivables',
  expenses:'finance/expenses', whatsapp:'whatsapp/inbox', campaigns:'whatsapp/campaigns',
  automations:'whatsapp/automations', reports:'reports/sales', staff:'team/members', settings:'settings/company',
  franchises:'franchises/overview',
};
for (const [key, path] of Object.entries(aliases)) byPath.set(key, byPath.get(path)!);

export function resolveRoute(pathname: string) {
  const path = pathname.replace(/^\/+|\/+$/g,'');
  const item = byPath.get(path) ?? byPath.get('dashboard')!;
  const active = item;
  const group = navigation.find(group => group.items.includes(active))!;
  return {item, active, group, page:item.page};
}

/** Whether a page belongs where the person is working: Head Office or a franchise. */
export const shownIn = (item: Destination, kind?: string) => !item.only || item.only === (kind || 'hq');

export function tabPath(page: WorkspaceKey, tab: string) {
  return destinations.find(item => item.page === page && item.tab === tab)!.path;
}
