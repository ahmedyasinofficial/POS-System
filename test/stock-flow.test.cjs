const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');
const {JSDOM,VirtualConsole}=require('jsdom');

test('weighted stock can be received, packed, sold and managed without losing past sales',()=>{
  const html=fs.readFileSync(require('node:path').join(__dirname,'../app/index.html'),'utf8');
  const dom=new JSDOM(html,{url:'https://example.invalid/',runScripts:'outside-only',virtualConsole:new VirtualConsole()});
  try {
    const w=dom.window, d=w.document, ctx=dom.getInternalVMContext();
    w.fetch=async()=>{throw Error('offline test');};
    const events=[];
    w.addEventListener('error',e=>events.push(e.error?.message));
    const run=source=>vm.runInContext(source,ctx);
    for(const script of d.querySelectorAll('script:not([src])'))run(script.textContent);
    run(`adminSessionActive=true;curPage='stock';_cache.p=[];_cache.s=[];
    saveProducts([{id:'legacy',name:'Old Collar',category:'accessory',stock:3,price:100,costPrice:40,unit:'piece',lowThreshold:1},
      {id:'service',name:'Service',category:'service',stock:999,price:500,costPrice:0,unit:'visit',lowThreshold:1}]);
    saveSales([{id:'historic',date:new Date().toISOString(),total:100,items:[{id:'legacy',qty:1}]}]);
    renderStock(document.getElementById('main-content'));`);
    function fill(id,value){const input=d.getElementById(id);assert.ok(input,id);input.value=value;}
    fill('nn','Loose food');fill('n-stock-kind','bulk-kg');run('toggleStockKind()');
    fill('n-weight-unit','g');fill('ns','20000');fill('ncp','1000');run(`addProduct();showStockTab('restock');`);
    const bulk=run("loadData().products.find(isBulkStock)").id;
    const bulkJS=JSON.stringify(bulk);
    run(`openPackStock(${bulkJS})`);fill('pack-unit','kg');fill('pack-g','0.150');fill('pack-count','100');fill('pack-price','200');
    run(`previewPackStock(${bulkJS})`);assert.match(d.getElementById('pack-preview').textContent,/15 kg packed.*5 kg loose/);
    run(`savePackStock(${bulkJS})`);
    assert.equal(run("loadData().products.find(isBulkStock).looseGrams"),5000);
    assert.equal(run("loadData().products.find(isPackStock).stock"),100);
    fill('ri-unit-'+bulk,'g');fill('ri-'+bulk,'225');run(`applyRestockItem(${bulkJS})`);
    assert.equal(run("loadData().products.find(isBulkStock).looseGrams"),5225);
    run(`openPackStock(${bulkJS})`);fill('pack-g','150');fill('pack-count','100');run(`savePackStock(${bulkJS});closeModal('auth-modal');`);
    assert.equal(run("loadData().products.find(isBulkStock).looseGrams"),5225);
    run(`editRestockItem(${bulkJS})`);fill('re-category','food');run(`saveRestockEdit(${bulkJS})`);
    assert.equal(run("loadData().products.filter(p=>p.stockKind).every(p=>p.category==='food')"),true);
    const pack=JSON.stringify(run("loadData().products.find(isPackStock).id"));
    run(`cart=[];addToCart(${bulkJS})`);assert.equal(run('cart.length'),0);
    run(`cart=[{id:${pack},name:'150 g',qty:1,price:200,category:'food'}];processPayment()`);
    assert.equal(run("loadData().products.find(isPackStock).stock"),99);
    assert.equal(run("loadData().products.find(isBulkStock).looseGrams"),5225);
    run("adminSessionActive=false;deleteRestockItem('legacy')");
    assert.equal(run("loadData().products.some(p=>p.id==='legacy')"),true);
    run("adminSessionActive=true;deleteRestockItem('legacy');document.getElementById('confirm-btn').onclick()");
    assert.equal(run("loadData().products.some(p=>p.id==='legacy')"),false);
    assert.equal(run("loadData().sales.some(s=>s.id==='historic'&&s.items[0].id==='legacy')"),true);
    assert.equal(run("isUnlimitedStock(loadData().products.find(p=>p.id==='service'))"),true);
    assert.equal(run("isUnlimitedStock({stockKind:'weighed-pack',stock:1000})"),false);
    assert.equal(run("kgToStockGrams('1.2345')===null&&kgToStockGrams('0.001')===1&&weightEntryGrams('1.5','g')===null"),true);
    assert.equal(JSON.parse(w.localStorage.getItem('plc_products')).find(p=>p.stockKind==='bulk-kg').looseGrams,5225);
    assert.deepEqual(events,[]);
  } finally {dom.window.close();}
});
