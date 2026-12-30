import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Store} from '../backend/db.ts';
import {initialize,usePackPhotos,useRealPhotos,packPhoto} from '../backend/import-client.ts';

test('Each egg pack size gets its own photo once; photos chosen by hand are kept',()=>{
  const s=new Store(':memory:');
  try{
    s.db.exec('DELETE FROM migrations WHERE version IN (4,6)');
    s.add('settings',{id:'business',name:'Farm'});
    const add=(id:string,image:string,pack:number)=>s.add('products',{id,name:id,family:'White Eggs',category:'Eggs',pack,image});
    add('7ZANUY46','/farm/white.png',1);add('RASFVIVS','/farm/white.png',6);add('white30','/farm/white.png',30);
    add('JSCCMIPB','/farm/quail.png',12);add('G4BHFTD','',1);add('K3TX3ZV','/farm/my-own.png',1);add('UZ5SF4NA','',1);
    initialize(s);
    const image=(id:string)=>s.get('products',id).image;
    assert.equal(image('7ZANUY46'),'/farm/photo/white-hen.webp');
    assert.equal(image('RASFVIVS'),'/farm/photo/white-6.webp');
    assert.equal(image('white30'),'/farm/photo/white-30.webp');
    assert.equal(image('JSCCMIPB'),'/farm/photo/quail-12.webp');
    assert.equal(image('G4BHFTD'),'/farm/photo/kadaknath.webp');
    assert.equal(image('K3TX3ZV'),'/farm/my-own.png','a photo chosen by hand stays');
    assert.equal(image('UZ5SF4NA'),'','non-egg products are left alone');
    s.update('products','RASFVIVS',{image:'/farm/white.png'});
    assert.equal(usePackPhotos(s),0,'runs only once');
    assert.equal(useRealPhotos(s),0,'runs only once');
    assert.equal(image('RASFVIVS'),'/farm/white.png');
  }finally{s.close()}
});

test('The drawn egg pictures give way to the realistic photos once; trays and damaged eggs get theirs',()=>{
  const s=new Store(':memory:');
  try{
    s.db.exec('DELETE FROM migrations WHERE version=6');
    const add=(id:string,image:string)=>s.add('products',{id,name:id,category:'Eggs',image});
    add('7ZANUY46','/farm/egg-white-1.webp');add('P41LLFEQ','/farm/egg-country-6.webp');add('G5NYPAH','/farm/egg-duck-1.webp');
    add('DAMAGEEGG','');add('ORR2ZLO2','');add('HHKVYE69','');add('K3TX3ZV','/farm/my-own.png');add('VTIU1A8','');
    assert.equal(useRealPhotos(s),6);
    const image=(id:string)=>s.get('products',id).image;
    assert.equal(image('7ZANUY46'),'/farm/photo/white-hen.webp');
    assert.equal(image('P41LLFEQ'),'/farm/photo/country-6.webp');
    assert.equal(image('G5NYPAH'),'/farm/photo/duck.webp');
    assert.equal(image('DAMAGEEGG'),'/farm/photo/damage-eggs.webp');
    assert.equal(image('ORR2ZLO2'),'/farm/photo/tray-30.webp');
    assert.equal(image('HHKVYE69'),'/farm/photo/tray-bundle-30.webp');
    assert.equal(image('K3TX3ZV'),'/farm/my-own.png','a photo chosen by hand stays');
    assert.equal(image('VTIU1A8'),'','products without a photo of their own are left alone');
    s.update('products','7ZANUY46',{image:'/farm/egg-white-1.webp'});
    assert.equal(useRealPhotos(s),0,'runs only once');
    assert.equal(image('7ZANUY46'),'/farm/egg-white-1.webp');
  }finally{s.close()}
});

test('Every pack photo file exists and passes the product image rule',()=>{
  for(const id of ['7ZANUY46','RASFVIVS','white30','brown6','TCE0KCX','G5NYPAH','duck6','J8YOTEM0','JSCCMIPB','K3TX3ZV','P41LLFEQ','GUDLEZ2H','G4BHFTD','SB9MBB5','EDRYTJU','3BL3UHSZ',
    'DAMAGEEGG','ORR2ZLO2','HHKVYE69','6PCT6IXJ']){
    const path=packPhoto(id);
    assert.match(path,/^\/farm\/(photo\/)?[a-z0-9.-]+$/i,id);
    assert.ok(existsSync(new URL('../public'+path,import.meta.url)),path);
  }
});
