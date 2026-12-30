import test from 'node:test';
import assert from 'node:assert/strict';
import {figures,compare,salaryByPerson,transferRate,sendable,leftFor,sharesStock,startingSend,requestLabel,requestUnits,ago} from '../src/app/franchise-model.ts';
import {subcategoriesOf} from '../src/app/finance-model.ts';

const month={from:'2026-12-01',to:'2026-12-31'};
const anna={id:'f1',name:'Anna Nagar',status:'Active',dues:5000,owesHeadOffice:120000,
 days:[{date:'2026-11-30',bills:9,billed:90000,collected:90000},{date:'2026-12-02',bills:3,billed:30000,collected:20000},{date:'2026-12-05',bills:2,billed:20000,collected:25000}],
 pnl:[{date:'2026-11-30',sales:90000,cogs:60000,expenses:{'Salaries & wages':10000}},
  {date:'2026-12-02',sales:30000,cogs:18000,expenses:{'Salaries & wages':8000,Rent:5000}},{date:'2026-12-05',sales:20000,credit:1000,cogs:12000,uncosted:1}],
 salaries:[{date:'2026-12-02',person:'Kumar',amount:5000},{date:'2026-12-02',person:'Priya',amount:3000},{date:'2026-12-20',person:'Kumar',amount:1000},{date:'2026-11-30',person:'Kumar',amount:10000}]};
const tnagar={id:'f2',name:'T Nagar',status:'Active',days:[{date:'2026-12-03',bills:10,billed:80000,collected:80000}],pnl:[{date:'2026-12-03',sales:80000,cogs:70000,expenses:{Rent:20000}}],salaries:[]};

test('A franchise month: sales, money in, profit and salaries apart from other expenses',()=>{
 const x=figures(anna,month);
 assert.equal(x.bills,5);assert.equal(x.collected,45000);
 assert.equal(x.net,49000);assert.equal(x.cogs,30000);assert.equal(x.gross,19000);
 assert.equal(x.salaries,8000);assert.equal(x.otherExpenses,5000);assert.equal(x.totalExpenses,13000);
 assert.equal(x.profit,6000);assert.equal(x.uncosted,1);assert.equal(x.avgBill,9800);
 assert.equal(figures({id:'empty'},month).profit,0);
});

test('Franchises side by side: best sales first, totals add up, a franchise that failed to load is left out',()=>{
 const {rows,total}=compare([anna,tnagar,{id:'f3',name:'Broken',error:'Could not open'}],month);
 assert.deepEqual(rows.map(r=>r.name),['T Nagar','Anna Nagar']);
 assert.equal(rows[0].profit,-10000);
 assert.equal(total.net,129000);assert.equal(total.profit,-4000);assert.equal(total.salaries,8000);
 assert.equal(total.owes,120000);assert.equal(total.dues,5000);
 assert.equal(total.margin,Math.round((10000+19000)/129000*1000)/10);
});

test('Salaries by person for the period, largest first',()=>{
 assert.deepEqual(salaryByPerson(anna,month),[{person:'Kumar',amount:6000},{person:'Priya',amount:3000}]);
 assert.deepEqual(salaryByPerson({...anna,salaries:[{date:'2026-12-01',person:'',amount:700}]},month),[{person:'Not named',amount:700}]);
});

test('Price of stock sent to a franchise follows the Franchise Settings rule',()=>{
 const p={costPaise:500,pricePaise:800,franchisePaise:650};
 assert.equal(transferRate(p,'franchise'),650);
 assert.equal(transferRate({...p,franchisePaise:0},'franchise'),500);
 assert.equal(transferRate({pricePaise:800},'franchise'),800);
 assert.equal(transferRate(p,'cost'),500);
 assert.equal(transferRate(p,'selling'),800);
 assert.equal(transferRate(undefined,'cost'),0);
});

test('What Head Office can send counts whole packs from shared loose stock, and nothing for untracked stock',()=>{
 const w={products:[{id:'egg',name:'Egg'},{id:'box6',name:'Box of 6',stockId:'egg',conversion:6},{id:'ghee',name:'Ghee'}],
  stock:[{id:'egg',locations:[{id:'main',tracked:true,available:40},{id:'shop',tracked:false,available:0}]},{id:'ghee',locations:[{id:'main',tracked:true,available:-2}]}]};
 assert.equal(sendable(w,'egg','main'),40);
 assert.equal(sendable(w,'box6','main'),6);
 assert.equal(sendable(w,'egg','shop'),null);
 assert.equal(sendable(w,'ghee','main'),0);
 assert.equal(sendable(w,'missing','main'),null);
});

test('Loose eggs and boxes of 6 in one send share the same stock',()=>{
 const w={products:[{id:'egg',name:'Egg'},{id:'box6',name:'Box of 6',stockId:'egg',conversion:6},{id:'tray',name:'Tray of 30',stockId:'egg',conversion:30},{id:'ghee',name:'Ghee'}],
  stock:[{id:'egg',name:'Egg',locations:[{id:'main',tracked:true,available:500}]},{id:'ghee',locations:[{id:'main',tracked:false}]}]};
 const asked=[{productId:'egg',qty:600},{productId:'box6',qty:10},{productId:'tray',qty:4},{productId:'ghee',qty:3}];
 // Defaults go line by line: 500 eggs use all of it, so no boxes or trays; uncounted ghee goes as asked.
 assert.deepEqual(startingSend(w,asked,'main'),[500,0,0,3]);
 const lines=[{productId:'egg',send:'440'},{productId:'box6',send:'10'},{productId:'tray',send:'0'},{productId:'ghee',send:'3'}];
 assert.equal(leftFor(w,lines,0,'main'),440);  // 500 less the 60 eggs in the boxes
 assert.equal(leftFor(w,lines,1,'main'),10);   // 60 eggs left after 440: 10 boxes
 assert.equal(leftFor(w,lines,2,'main'),0);
 assert.equal(leftFor(w,lines,3,'main'),null);
 assert.equal(leftFor(w,[{...lines[0],send:'500'},lines[1]],1,'main'),0);
 assert.equal(sharesStock(w,lines,1,'main'),true);
 assert.equal(sharesStock(w,lines,3,'main'),false);
 assert.equal(sharesStock(w,[lines[0]],0,'main'),false);
});

test('Stock request words and counts, and how long ago something happened',()=>{
 assert.equal(requestLabel('Requested'),'Waiting');assert.equal(requestLabel('Sent'),'Sent');assert.equal(requestLabel('Dispatched'),'Sent');assert.equal(requestLabel('Odd'),'Odd');
 const r={lines:[{qty:10,sent:8,received:7},{qty:5,sent:5,received:5}]};
 assert.equal(requestUnits(r),15);assert.equal(requestUnits(r,'sent'),13);assert.equal(requestUnits(r,'received'),12);
 const now=Date.parse('2026-12-29T10:00:00Z');
 assert.equal(ago('2026-12-29T09:59:30Z',now),'Just now');
 assert.equal(ago('2026-12-29T09:45:00Z',now),'15 min ago');
 assert.equal(ago('2026-12-29T07:00:00Z',now),'3 h ago');
 assert.equal(ago('2026-12-28T08:00:00Z',now),'Yesterday');
 assert.equal(ago('2026-12-20T08:00:00Z',now),'9 days ago');
});

test('Salary expenses offer the team by name as the sub-category',()=>{
 const w={settings:{expenseCategories:[{name:'Salaries & wages',subs:['Kumar']},{name:'Rent',subs:[]}]},
  team:[{id:'a',name:'Kumar',active:true},{id:'b',name:'Priya',active:true},{id:'c',name:'Old',active:false}]};
 assert.deepEqual(subcategoriesOf(w,'Salaries & wages'),['Kumar','Priya']);
 assert.deepEqual(subcategoriesOf(w,'Rent'),[]);
});
