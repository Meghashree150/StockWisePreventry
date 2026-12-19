const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cash = n => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const icons = {
  grid:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="14" y="3" width="7" height="8" rx="2"/><rect x="3" y="14" width="8" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  box:'<path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/>',
  bill:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
  chart:'<path d="M3 20h18M6 16v-5M12 16V5M18 16V8"/>',
  wallet:'<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M4 7V5l13-2v3M16 13h5"/>',
  trend:'<path d="m3 17 6-6 4 4 8-9M15 6h6v6"/>',
  shop:'<path d="M3 10h18l-2-6H5zM5 10v10h14V10M9 20v-6h6v6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};
const icon = key => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${icons[key] || icons.grid}</svg>`;
const roleLabels = {owner:'Shop owner',user:'User',admin:'Admin'};
const menus = {
  owner:[['overview','Overview','grid'],['inventory','Inventory','box'],['billing','Billing','bill'],['activity','Stock activity','clock']],
  user:[['shop','Browse products','shop'],['receipts','My bills','bill']],
  admin:[['overview','Overview','grid'],['trends','Product trends','trend'],['inventory','Stock health','box'],['billing','Sales & bills','bill']]
};
let role='owner', page='overview', data=null, cart={}, search='', toastTimer;
let session=JSON.parse(sessionStorage.getItem('preventry-session') || 'null');
let myBills = JSON.parse(localStorage.getItem('stockwise-bills') || '[]');
let personalBills=[];
const product = id => data.products.find(p=>p.id===Number(id));
const todayChart = () => data.chart.at(-1);
const badge = p => `<span class="badge ${p.risk==='Out of stock'?'danger':p.risk==='Reorder soon'?'warn':''}">${esc(p.risk)}</span>`;
const tile = name => `<span class="tile">${esc(name.slice(0,2).toUpperCase())}</span>`;
function toast(message) {
  const t=$('#toast'); t.textContent=message; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.classList.remove('show'),3200);
}
async function api(path, body) {
  const response=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok) throw Error(result.error || 'Request failed.');
  return result;
}
async function refresh() {data=await api('dashboard'); render();}
function heading(kicker,title,subtitle,actions='') {
  return `<div class="heading"><div><p class="eyebrow">${kicker}</p><h1>${title}</h1><p class="sub">${subtitle}</p></div>${actions}</div>`;
}
function button(action,label,primary=false,id='') {
  return `<button class="btn ${primary?'primary':''}" data-action="${action}" data-id="${id}">${label}</button>`;
}
function metrics() {
  const day=todayChart(), stock=data.products.reduce((s,p)=>s+p.stock,0);
  const cards=[['Today’s sales',cash(day.revenue),'wallet'],['Gross profit',cash(day.revenue-day.cost),'trend'],['Units in stock',stock,'box'],['Stock alerts',data.products.filter(p=>p.risk!=='Healthy').length,'clock']];
  return `<div class="metrics">${cards.map(([label,value,i])=>`<div class="metric"><div class="metric-top"><span class="muted">${label}</span><span class="metric-icon">${icon(i)}</span></div><div class="metric-value">${value}</div></div>`).join('')}</div>`;
}
function chart() {
  const max=Math.max(1,...data.chart.map(d=>d.revenue));
  return `<section class="panel"><div class="panel-head"><div><h2>Sales performance</h2><p class="sub">Revenue over the last 7 days</p></div></div>
  <div class="chart">${data.chart.map((d,i)=>`<div class="bar-group"><div class="bar-space" title="${esc(d.day)} · ${cash(d.revenue)}"><div class="bar ${i===6?'last':''}" style="height:${Math.max(1,100*d.revenue/max)}%"></div></div><span class="bar-label">${new Date(d.day+'T12:00:00').toLocaleDateString('en-US',{weekday:'short'})}</span></div>`).join('')}</div>
  <div class="legend"><span class="dot"></span> Revenue · hover for daily totals</div></section>`;
}
function finance() {
  const revenue=data.chart.reduce((s,d)=>s+d.revenue,0);
  const cost=data.chart.reduce((s,d)=>s+d.cost,0);
  const profit=revenue-cost;
  return `<section class="panel section-gap"><div class="panel-head"><div><h2>Financial summary</h2><p class="sub">Last 7 days · recorded cost of goods</p></div></div>
    <div class="receipt-line"><span>Revenue</span><strong>${cash(revenue)}</strong></div>
    <div class="receipt-line"><span>Cost of goods</span><strong>${cash(cost)}</strong></div>
    <div class="receipt-line"><span>Gross profit</span><strong>${cash(profit)}</strong></div>
    <div class="receipt-line"><span>Gross margin</span><strong>${revenue?(100*profit/revenue).toFixed(1):'0.0'}%</strong></div>
  </section>`;
}
function trends(limit=4) {
  const list=[...data.products].sort((a,b)=>b.trend-a.trend || b.recent-a.recent).slice(0,limit);
  return `<section class="panel"><div class="panel-head"><div><h2>Trending products</h2><p class="sub">Change in units sold vs. prior week</p></div></div>
  ${list.map((p,i)=>`<div class="rank-row">${tile(p.name)}<div class="grow"><strong>${esc(p.name)}</strong><span class="muted">${p.recent} units this week</span></div><span class="badge ${p.trend<0?'warn':''}">${p.trend>0?'+':''}${p.trend}</span></div>`).join('')}</section>`;
}
function stockTable() {
  const rows=data.products.filter(p=>(p.name+' '+p.category+' '+p.risk).toLowerCase().includes(search.toLowerCase()));
  return `<section class="panel"><div class="panel-head"><div><h2>Inventory register</h2><p class="sub">Stock levels and demand forecasts</p></div>${role==='owner'?button('product','+ Add product',true):''}</div>
  <div class="toolbar"><input id="search" placeholder="Search products or status" value="${esc(search)}" aria-label="Search inventory"></div>
  <div class="table-wrap"><table><thead><tr><th>Product</th><th>Stock</th><th>Cost</th><th>Price</th><th>Daily demand</th><th>Forecast</th><th>Suggested order</th>${role==='owner'?'<th></th>':''}</tr></thead>
  <tbody>${rows.map(p=>`<tr><td><span class="product-name">${esc(p.name)}</span><br><span class="muted">${esc(p.category)}</span></td><td>${p.stock}</td><td>${cash(p.cost)}</td><td>${cash(p.price)}</td><td>${p.daily}</td><td>${badge(p)}</td><td>${p.suggested} units</td>${role==='owner'?`<td>${button('restock','Restock',false,p.id)}</td>`:''}</tr>`).join('') || '<tr><td colspan="8" class="empty">No matching products.</td></tr>'}</tbody></table></div></section>`;
}
function bills(list) {
  return `<section class="panel"><div class="panel-head"><div><h2>Recent bills</h2><p class="sub">Completed sales and receipts</p></div></div><div class="table-wrap"><table><thead><tr><th>Bill</th><th>Date</th><th>Customer</th><th>Total</th><th></th></tr></thead><tbody>
  ${list.map(b=>`<tr><td>#${b.id}</td><td>${esc(b.day)}</td><td>${esc(b.customer)}</td><td>${cash(b.total)}</td><td>${button('receipt','View',false,b.id)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No bills yet.</td></tr>'}</tbody></table></div></section>`;
}
function cartPanel() {
  const entries=Object.entries(cart).filter(([id,q])=>q>0 && product(id));
  const total=entries.reduce((s,[id,q])=>s+product(id).price*q,0);
  return `<section class="panel"><div class="panel-head"><div><h2>Bill builder</h2><p class="sub">Choose quantities, then complete the sale.</p></div></div>
  ${data.products.map(p=>`<div class="cart-line"><span><strong>${esc(p.name)}</strong><br><small class="muted">${cash(p.price)} · ${p.stock} available</small></span><input type="number" min="0" max="${p.stock}" value="${cart[p.id]||0}" data-qty="${p.id}" aria-label="Quantity for ${esc(p.name)}"></div>`).join('')}
  <div class="receipt-line"><strong>Total</strong><strong id="cart-total">${cash(total)}</strong></div>
  <div class="fields section-gap"><label>Customer name (optional)<input id="customer" maxlength="80" placeholder="Walk-in customer"></label>
  ${button('checkout','Complete sale',true)}</div></section>`;
}
function shop() {
  return `<div class="cards">${data.products.map(p=>`<article class="panel shop-card"><div class="shop-icon">${esc(p.category.slice(0,1))}</div><p class="eyebrow">${esc(p.category)}</p><h3>${esc(p.name)}</h3><p class="muted">${p.stock} available</p><div class="price">${cash(p.price)}</div>
  <button class="btn primary" data-action="add-cart" data-id="${p.id}" ${(cart[p.id]||0)>=p.stock?'disabled':''}>Add to bill</button></article>`).join('')}</div>
  <div class="section-gap">${cartPanel()}</div>`;
}
function render() {
  if(!data)return;
  $('#role-name').textContent=roleLabels[role];
  $('#navigation').innerHTML=menus[role].map(([id,name,i])=>`<button data-page="${id}" class="${page===id?'active':''}">${icon(i)}${name}</button>`).join('');
  let html='';
  if(page==='overview') {
    html=heading('Business dashboard',role==='admin'?'Admin overview':'Store overview','Monitor sales, profit and stock health.',`<span class="date">${esc(data.today)}</span>`) +
      metrics()+`<div class="grid">${chart()}${trends()}</div>`+
      `<section class="panel"><div class="panel-head"><div><h2>Prevent stock shortages</h2><p class="sub">Products needing attention based on recent demand</p></div></div>
      ${data.products.filter(p=>p.risk!=='Healthy').map(p=>`<div class="rank-row">${tile(p.name)}<div class="grow"><strong>${esc(p.name)}</strong><span class="muted">Suggested order · ${p.suggested} units</span></div>${badge(p)}</div>`).join('') || '<p class="empty">All products have healthy stock levels.</p>'}</section>`+finance();
  } else if(page==='inventory') html=heading('Inventory',role==='admin'?'Stock health':'Manage stock','Review quantities, costs and suggested replenishment.')+
    '<div class="notice">Forecasts use weighted sales from the last 14 days. Suggested orders cover lead time, buffer and one extra week.</div>'+stockTable();
  else if(page==='billing') html=heading('Transactions','Sales & billing','Create bills and review completed sales.')+(role==='owner'?`<div class="grid">${cartPanel()}${bills(data.bills)}</div>`:bills(data.bills));
  else if(page==='trends') html=heading('Demand analysis','Product trends','Compare the latest seven days with the previous seven.')+metrics()+`<div class="grid">${chart()}${trends(data.products.length)}</div>`;
  else if(page==='shop') html=heading('Customer workspace','Browse products','Add products to your bill to complete a purchase.')+shop();
  else if(page==='receipts') html=heading('Customer workspace','My bills','Receipts created in this browser.')+bills(personalBills);
  else if(page==='activity') html=heading('Inventory','Stock activity','Recent opening stock, restocks and sales.')+
    `<section class="panel"><div class="table-wrap"><table><thead><tr><th>Product</th><th>Type</th><th>Quantity</th><th>Date</th></tr></thead><tbody>${data.movements.map(m=>`<tr><td>${esc(m.name)}</td><td>${esc(m.kind)}</td><td>${m.quantity>0?'+':''}${m.quantity}</td><td>${esc(m.day)}</td></tr>`).join('')}</tbody></table></div></section>`;
  $('#content').innerHTML=html;
  const input=$('#search'); if(input) input.addEventListener('input',e=>{
    const pos=e.target.selectionStart;search=e.target.value;render();const next=$('#search');next.focus();next.setSelectionRange(pos,pos);
  });
}
function modal(title,body) {
  $('#dialog-content').innerHTML=`<div class="dialog-head"><h2>${title}</h2><button class="close" data-action="close" aria-label="Close">×</button></div>${body}`;
  if(!$('#dialog').open) $('#dialog').showModal();
}
function productForm() {
  modal('Add product',`<form class="fields" data-form="product"><label>Product name<input name="name" required maxlength="80"></label>
  <label>Category<input name="category" required maxlength="40"></label><div class="field-pair"><label>Unit cost ($)<input name="cost" type="number" min="0" step=".01" required></label>
  <label>Sale price ($)<input name="price" type="number" min="0" step=".01" required></label></div>
  <label>Opening stock<input name="stock" type="number" min="0" value="0" required></label>
  <div class="field-pair"><label>Lead time (days)<input name="lead_days" type="number" min="1" max="365" value="3" required></label>
  <label>Buffer (days)<input name="buffer" type="number" min="0" max="365" value="2" required></label></div><button class="btn primary">Save product</button></form>`);
}
function restockForm(id) {
  const p=product(id);
  modal('Restock '+esc(p.name),`<form class="fields" data-form="restock"><input type="hidden" name="product_id" value="${p.id}">
  <label>Quantity received<input name="quantity" type="number" min="1" value="${Math.max(1,p.suggested)}" required></label>
  <label>Cost per unit ($)<input name="cost" type="number" min="0" step=".01" value="${(p.cost/100).toFixed(2)}" required></label><button class="btn primary">Receive stock</button></form>`);
}
function showReceipt(b) {
  modal('Receipt #'+b.id,`<p class="muted">${esc(b.day)} · ${esc(b.customer)}</p>
  ${b.lines.map(l=>`<div class="receipt-line"><span>${esc(l.name)} × ${l.quantity}</span><strong>${cash(l.price*l.quantity)}</strong></div>`).join('')}
  <div class="receipt-line"><strong>Total</strong><strong>${cash(b.total)}</strong></div>
  <button class="btn primary no-print section-gap" data-action="print">Print receipt</button>`);
}
async function checkout() {
  const lines=Object.entries(cart).filter(([,q])=>q>0).map(([id,q])=>({product_id:Number(id),quantity:q}));
  if(!lines.length) throw Error('Add a quantity to the bill first.');
  const receipt=await api('checkout',{lines,customer:$('#customer')?.value || 'Walk-in customer'});
  myBills.unshift(receipt.id);localStorage.setItem('stockwise-bills',JSON.stringify(myBills));
  cart={};await refresh();showReceipt(receipt);toast('Sale recorded and stock updated.');
}
document.addEventListener('click',async e=>{
  const nav=e.target.closest('[data-page]');
  if(nav){
    page=nav.dataset.page;search='';render();
    if(page==='receipts'){
      try{personalBills=await Promise.all(myBills.slice(0,100).map(id=>api('bills/'+id)));if(page==='receipts')render();}
      catch(err){toast(err.message);}
    }
    return;
  }
  const el=e.target.closest('[data-action]');if(!el)return;
  const id=el.dataset.id;
  try {
    switch(el.dataset.action) {
      case 'close':$('#dialog').close();break;
      case 'product':productForm();break;
      case 'restock':restockForm(id);break;
      case 'receipt':showReceipt(await api('bills/'+id));break;
      case 'print':window.print();break;
      case 'add-cart':cart[id]=(cart[id]||0)+1;render();toast('Added to bill.');break;
      case 'checkout':await checkout();break;
    }
  } catch(err){toast(err.message);}
});
document.addEventListener('change',e=>{
  if(e.target.id==='role'){role=e.target.value;page=menus[role][0][0];search='';render();}
  if(e.target.dataset.qty){
    const id=e.target.dataset.qty,p=product(id);
    const q=Math.max(0,Math.min(p.stock,Math.floor(Number(e.target.value)||0)));
    cart[id]=q;e.target.value=q;
    const total=Object.entries(cart).reduce((s,[pid,n])=>s+(product(pid)?.price||0)*n,0);
    if($('#cart-total'))$('#cart-total').textContent=cash(total);
  }
});
document.addEventListener('submit',async e=>{
  const form=e.target;if(!form.dataset.form)return;e.preventDefault();
  try{
    await api(form.dataset.form==='product'?'products':'restock',Object.fromEntries(new FormData(form)));
    $('#dialog').close();await refresh();toast('Inventory updated.');
  }catch(err){toast(err.message);}
});
function enterWorkspace() {
  role=session.role;page=menus[role][0][0];
  $('#role').value=role;$('#session-name').textContent=session.username;
  $('#welcome').hidden=true;$('#workspace').hidden=false;
  refresh().catch(err=>{$('#content').innerHTML='<p>Could not load the workspace. Please reload the page.</p>';toast(err.message);});
}
$('#entry-form').addEventListener('submit',e=>{
  e.preventDefault();
  const fields=new FormData(e.target);
  session={username:String(fields.get('username')).trim(),role:String(fields.get('role'))};
  if(!session.username || !menus[session.role])return;
  sessionStorage.setItem('preventry-session',JSON.stringify(session));
  e.target.reset();enterWorkspace();
});
function exitWorkspace() {
  sessionStorage.removeItem('preventry-session');session=null;cart={};
  $('#workspace').hidden=true;$('#welcome').hidden=false;
}
$('#signout').addEventListener('click',exitWorkspace);
$('#exit-top').addEventListener('click',exitWorkspace);
if(session && menus[session.role])enterWorkspace();
