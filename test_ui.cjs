// Optional dependency-free view smoke test. Run with: node test_ui.cjs
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const elements = new Map();
const document = {
  querySelector(selector) {
    if (selector === '#search') return null;
    if (!elements.has(selector)) elements.set(selector, {
      innerHTML: '', textContent: '', value: '', hidden: false,
      addEventListener() {}, classList: {add() {}, remove() {}}
    });
    return elements.get(selector);
  },
  addEventListener() {}
};
const storage = {getItem() { return null; }, setItem() {}, removeItem() {}};
const context = vm.createContext({
  document, localStorage: storage, sessionStorage: storage, Intl, Date,
  setTimeout, clearTimeout, console
});
vm.runInContext(fs.readFileSync('static/app.js', 'utf8'), context);
vm.runInContext(`data = {
  today:'2026-12-19',
  products:[{id:1,name:'Oat Milk',category:'Beverages',cost:210,price:349,
    stock:12,daily:2,days_left:6,suggested:8,risk:'Reorder soon',recent:14,previous:7,trend:7}],
  chart:Array.from({length:7},(_,i)=>({day:'2026-12-19',revenue:1000+i,cost:500})),
  bills:[{id:1,day:'2026-12-19',customer:'Demo',total:349}],
  movements:[{name:'Oat Milk',kind:'Restock',quantity:4,day:'2026-12-19'}]
};`, context);
for (const [role, pages] of Object.entries({
  owner:['overview','inventory','billing','activity'],
  user:['shop','receipts'],
  admin:['overview','trends','inventory','billing']
})) {
  for (const page of pages) {
    vm.runInContext(`role=${JSON.stringify(role)};page=${JSON.stringify(page)};render();`, context);
    assert.ok(elements.get('#content').innerHTML.includes('<h1>'), role + '/' + page);
  }
}
assert.equal(vm.runInContext("esc('<test>')", context), '&lt;test&gt;');
console.log('All 10 role views rendered successfully.');
