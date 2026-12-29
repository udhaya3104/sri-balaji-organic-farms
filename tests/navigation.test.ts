import test from 'node:test';
import assert from 'node:assert/strict';
import {modules, roles} from '../backend/service.ts';
import {destinations, navigation, resolveRoute, tabPath, deliveries, shownIn} from '../src/app/navigation.ts';

test('Every destination has a distinct, reloadable URL and a server-authorized workspace',()=>{
  assert.equal(new Set(destinations.map(item=>item.path)).size, destinations.length);
  for(const group of navigation){
    for(const item of group.items){
      const route=resolveRoute('/'+item.path+'/');
      assert.equal(route.group,group);
      assert.equal(route.active,item);
      assert.ok(modules.includes(route.page));
      if(item.tab)assert.equal(tabPath(item.page,item.tab),item.path);
    }
  }
});

test('Legacy links keep their API permissions, including dispatch under POS Orders',()=>{
  for(const key of modules){
    const route=resolveRoute('/'+key);
    assert.equal(route.page,key);
    assert.ok(!route.item.pending);
    assert.deepEqual(resolveRoute(route.item.path),route);
  }
  assert.equal(resolveRoute('/').page,'dashboard');
  assert.equal(resolveRoute('deliveries').item,deliveries);
  assert.equal(resolveRoute(deliveries.path).active,deliveries);
  assert.equal(resolveRoute(deliveries.path).group.title,'POS');
  assert.equal(resolveRoute('orders').group.title,'POS');
});

test('Product administration and franchises stay separate from sales and company staff',()=>{
  const sales=roles['Sales Staff'].view;
  assert.ok(sales.includes(resolveRoute('pos/products').page));
  assert.ok(!sales.includes(resolveRoute('masters/products').page));
  const franchise=navigation.find(group=>group.title==='Franchises')!;
  // Franchises is the Head Office owner's: no other role sees it, and the server switches it off inside a franchise.
  assert.ok(franchise.items.every(item=>!item.pending && item.page==='franchises'));
  assert.deepEqual(Object.entries(roles).filter(([,r])=>r.view.includes('franchises')).map(([name])=>name),['Owner']);
  assert.equal(resolveRoute('team/members').page,'staff');
});

test('Head Office pages and franchise pages show only where they belong',()=>{
  const backup=resolveRoute('settings/backup').item,incoming=resolveRoute('inventory/head-office').item;
  assert.ok(shownIn(backup,'hq')&&!shownIn(backup,'franchise'));
  assert.ok(shownIn(incoming,'franchise')&&!shownIn(incoming,'hq'));
  assert.ok(shownIn(resolveRoute('pos/billing').item,'franchise')&&shownIn(resolveRoute('pos/billing').item,'hq'));
  assert.equal(resolveRoute('reports/franchises').page,'franchises');
});
