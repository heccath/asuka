import { chromium } from '@playwright/test';
const API='http://localhost:4004', WEB='http://localhost:3004';
const r = await fetch(`${API}/api/v1/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identifier:'super_admin@asuka.test',password:'Asuka2026!'})});
const b = await r.json();
console.log('login', r.status, Object.keys(b));
const br = await chromium.launch();
const ctx = await br.newContext();
await ctx.addInitScript(t=>window.localStorage.setItem('asuka.auth.token',t), b.token);
const p = await ctx.newPage();
p.on('console',m=>console.log('CONSOLE',m.type(),m.text().slice(0,200)));
p.on('pageerror',e=>console.log('PAGEERROR',String(e.message).slice(0,300)));
p.on('requestfailed',rq=>console.log('REQFAIL',rq.url().slice(0,120),rq.failure()?.errorText));
p.on('response',async rs=>{ if(rs.url().includes('/api/v1/')) console.log('API',rs.status(),rs.url().slice(0,120)); });
await p.goto(`${WEB}/bo`,{waitUntil:'domcontentloaded'});
for (const t of [3000,5000,10000,15000]) {
  await p.waitForTimeout(t===3000?3000:t-3000);
  console.log('--- after',t,'text:',(await p.locator('body').innerText()).replace(/\s+/g,' ').slice(0,200));
}
await br.close();
