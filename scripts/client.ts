import {join} from 'node:path';
import {homedir} from 'node:os';
import {writeFileSync,existsSync} from 'node:fs';
import {Store} from '../backend/db.ts';
import {initialize,readProducts,readCustomers,importRecords} from '../backend/import-client.ts';

const folder=process.argv[2]||join(homedir(),'Downloads');
const products=await readProducts(join(folder,'Menu_1797432921244 (1).xlsx'));
const customers=await readCustomers(join(folder,'customers-report (12) (1).xlsx'));
if(products.length!==77||customers.length!==399)throw Error('Workbook counts changed. Review before migrating.');
const source=new Store('data/crm.sqlite');
const dest='data/client.sqlite';
if(!existsSync(dest))source.db.prepare('VACUUM INTO ?').run('data/before-import-'+Date.now()+'.sqlite');
const store=new Store(dest);
initialize(store);
const result=store.tx(()=>{
  for(const user of source.all('users')){
    if(!store.all('users').some(u=>u.id===user.id))store.add('users',user);
    else if(!store.all('customers').length)store.update('users',user.id,user);
  }
  return importRecords(store,products,customers);
});
console.log(JSON.stringify(result));
writeFileSync('data/migration.json',JSON.stringify(result,null,2));
source.close();store.close();
