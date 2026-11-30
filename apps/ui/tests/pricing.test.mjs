import test from 'node:test';import assert from 'node:assert/strict';
import {exampleMonth,money,parsePrices,parseVersions,unitLabel,validAmount} from '../src/pricing.ts';

const version=(sar,usd,extra={})=>({id:'v-'+sar,sar,usd,effectiveFrom:'2026-11-30T00:00:00.000Z',createdBy:'billing plan',note:'Estimated price',...extra});
test('Projects prices parse safely, reject other catalogs and give an example month',()=>{
 const products=parsePrices({products:[
  {code:'projects-medium',name:'Hosting, Medium (2 CPU, 2 GiB)',unit:'project-month',current:version('550.00','147.00'),scheduled:[version('600.00','160.00',{effectiveFrom:'2027-01-01T00:00:00.000Z',note:null})]},
  {code:'projects-staging',name:'Extra staging environment',unit:'environment-month',current:version('150.00','40.00')},
  {code:'projects-disk',name:'Extra disk',unit:'gib-month',current:version('2.00','0.53'),scheduled:[]},
  {code:'projects-large',name:'Hosting, Large',unit:'project-month',current:null}]});
 assert.equal(products[0].scheduled[0].note,null);
 assert.deepEqual(products[1].scheduled,[],'missing scheduled list is empty');
 assert.equal(products[3].current,null);
 assert.deepEqual(exampleMonth(products,'sar'),{total:740,vat:111});
 assert.equal(exampleMonth(products.slice(1),'sar'),null,'no example without a Medium price');
 assert.throws(()=>parsePrices({products:[{code:'saas-construction',name:'Kit',current:null}]}));
 assert.throws(()=>parsePrices({products:[{code:'projects-small',name:'Small',current:version('300','80.00')}]}),'amounts come with two decimals');
 assert.throws(()=>parsePrices({}));
 assert.equal(parseVersions({versions:[version('300.00','80.00')]})[0].sar,'300.00');
 assert.throws(()=>parseVersions({versions:[{id:'x'}]}));
 assert.equal(unitLabel['gib-month'],'per GiB / month');
 assert.equal(money('SAR','1000.00'),'SAR 1,000.00');
 assert.ok(['300','300.5','300.50','0.53',' 2 '].every(validAmount));
 assert.ok(!['','-1','1.234','1,000','abc','2000000'].some(validAmount));
});
