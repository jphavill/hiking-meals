"""Small offline API reference; the planner never requires CDN documentation assets."""
from fastapi import APIRouter
from fastapi.responses import HTMLResponse

router = APIRouter()


@router.get('/api/docs', include_in_schema=False, response_class=HTMLResponse)
def docs():
    return '''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Hiking Meals API</title>
<style>body{font:16px system-ui;max-width:1000px;margin:40px auto;padding:0 20px;color:#234535}
table{border-collapse:collapse;width:100%}td,th{padding:10px;border-bottom:1px solid #ddd;text-align:left}
pre{white-space:pre-wrap;background:#f2f5ef;padding:20px;font-size:13px}a{color:#27633f}</style>
<h1>Hiking Meals API</h1><p>Decimal nutrition and weights are represented as strings.
Mutating existing trips requires the current revision; stale writes return 409.</p>
<p><a href="../">Open planner</a> · <a href="openapi.json">OpenAPI JSON</a></p>
<table><thead><tr><th>Method</th><th>Endpoint</th><th>Operation</th></tr></thead><tbody id="routes"></tbody></table>
<details><summary>Complete schemas and contracts</summary><pre id="schema">Loading…</pre></details>
<script>fetch('openapi.json').then(r=>r.json()).then(api=>{
for(const [path,methods] of Object.entries(api.paths))for(const [method,op] of Object.entries(methods)){
const row=document.createElement('tr');for(const value of [method.toUpperCase(),path,op.summary||'']){
const cell=document.createElement('td');cell.textContent=value;row.appendChild(cell);}document.querySelector('#routes').appendChild(row);}
document.querySelector('#schema').textContent=JSON.stringify(api,null,2);
}).catch(()=>{document.querySelector('#schema').textContent='Unable to load OpenAPI. Check backend health.';});</script></html>'''
