import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Store} from '../backend/db.ts';
import {initialize,usePackPhotos,packPhoto} from '../backend/import-client.ts';

test('Each egg pack size gets its own photo once; photos chosen by hand are kept',()=>{
  const s=new Store(':memory:');
  try{
    s.db.exec('DELETE FROM migrations WHERE version=4');
    s.add('settings',{id:'business',name:'Farm'});
    const add=(id:string,image:string,pack:number)=>s.add('products',{id,name:id,family:'White Eggs',category:'Eggs',pack,image});
    add('7ZANUY46','/farm/white.png',1);add('RASFVIVS','/farm/white.png',6);add('white30','/farm/white.png',30);
    add('JSCCMIPB','/farm/quail.png',12);add('G4BHFTD','',1);add('K3TX3ZV','/farm/my-own.png',1);add('UZ5SF4NA','',1);
    initialize(s);
    const image=(id:string)=>s.get('products',id).image;
    assert.equal(image('7ZANUY46'),'/farm/egg-white-1.webp');
    assert.equal(image('RASFVIVS'),'/farm/egg-white-6.webp');
    assert.equal(image('white30'),'/farm/egg-white-30.webp');
    assert.equal(image('JSCCMIPB'),'/farm/egg-quail-12.webp');
    assert.equal(image('G4BHFTD'),'/farm/egg-kadaknath-1.webp');
    assert.equal(image('K3TX3ZV'),'/farm/my-own.png','a photo chosen by hand stays');
    assert.equal(image('UZ5SF4NA'),'','non-egg products are left alone');
    s.update('products','RASFVIVS',{image:'/farm/white.png'});
    assert.equal(usePackPhotos(s),0,'runs only once');
    assert.equal(image('RASFVIVS'),'/farm/white.png');
  }finally{s.close()}
});

test('Every pack photo file exists and passes the product image rule',()=>{
  for(const id of ['7ZANUY46','RASFVIVS','white30','brown6','TCE0KCX','G5NYPAH','duck6','J8YOTEM0','JSCCMIPB','K3TX3ZV','P41LLFEQ','GUDLEZ2H','G4BHFTD','SB9MBB5','EDRYTJU','3BL3UHSZ']){
    const path=packPhoto(id);
    assert.match(path,/^\/farm\/[a-z0-9.-]+$/i,id);
    assert.ok(existsSync(new URL('../public'+path,import.meta.url)),path);
  }
});
