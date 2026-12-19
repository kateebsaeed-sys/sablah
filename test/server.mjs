// Local stand-in for Supabase (auth, rest rpc, storage) on a real Postgres engine, with the same SQL files.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
const root=path.resolve(import.meta.dirname,'..');
export const db=new PGlite({extensions:{pgcrypto}});
await db.exec(`create schema extensions;create schema auth;create schema storage;create role anon nologin;create role authenticated nologin;
grant usage on schema public,auth,storage to anon,authenticated;grant usage on schema extensions to anon,authenticated;
create table auth.users(id uuid primary key default gen_random_uuid(),is_anonymous boolean default true,created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.uid',true),'')::uuid$$;grant execute on function auth.uid() to anon,authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner_id text,created_at timestamptz default now(),unique(bucket_id,name));
alter table storage.objects enable row level security;grant select,insert,delete on storage.objects to anon,authenticated;`);
for(const f of['01_core.sql','02_api.sql','03_lock_import.sql','04_secret.sql','05_log_admin_only.sql','06_person_photo.sql'])await db.exec(fs.readFileSync(path.join(root,'db',f),'utf8'));
await db.exec(`insert into private.settings values('setup',private.h('TEST-SETUP'))`);
const blobs=new Map(),signed=new Map();
export const as=(uid,fn)=>db.transaction(async t=>{await t.query(`select set_config('request.uid',$1,true)`,[uid||'']);await t.exec(`set local role ${uid?'authenticated':'anon'}`);return fn(t)});
const tok=r=>{const a=(r.headers.authorization||'').replace('Bearer ','');return a.startsWith('e30.')?JSON.parse(Buffer.from(a.split('.')[1],'base64url')).sub:null};
const jwt=u=>'e30.'+Buffer.from(JSON.stringify({sub:u,role:'authenticated',exp:Math.floor(Date.now()/1000)+36000})).toString('base64url')+'.x';
const body=r=>new Promise(k=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>k(Buffer.concat(c)))});
export const server=http.createServer(async(q,r)=>{if(globalThis.STALL?.test(q.url))return;const u=new URL(q.url,'http://x'),p=decodeURIComponent(u.pathname);const J=(s,o)=>{r.writeHead(s,{'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'});r.end(JSON.stringify(o))};
try{if(q.method==='OPTIONS')return J(200,{});
if(p==='/auth/v1/signup'){const{rows:[x]}=await db.query('insert into auth.users default values returning id');return J(200,{access_token:jwt(x.id),token_type:'bearer',expires_in:36000,expires_at:Math.floor(Date.now()/1000)+36000,refresh_token:x.id,user:{id:x.id,aud:'authenticated',role:'authenticated',is_anonymous:true}})}
if(p==='/auth/v1/user')return J(200,{id:tok(q),is_anonymous:true});
if(p.startsWith('/rest/v1/rpc/')){const n=p.split('/').pop();if(!/^\w+$/.test(n))return J(404,{});const a=JSON.parse((await body(q)).toString()||'{}'),k=Object.keys(a);const out=await as(tok(q),t=>t.query(`select public.${n}(${k.map((x,i)=>`${x} => $${i+1}`).join(',')}) as v`,k.map(x=>a[x]&&typeof a[x]==='object'?JSON.stringify(a[x]):a[x])));return J(200,out.rows[0].v??null)}
if(p.startsWith('/rest/v1/')){const n=p.split('/').pop();const out=await as(tok(q),t=>t.query(`select * from public.${n.replace(/\W/g,'')}`));return J(200,out.rows)}
if(p==='/storage/v1/object/sign/media'&&q.method==='POST'){const{paths}=JSON.parse(await body(q));const ok=(await as(tok(q),t=>t.query('select name from storage.objects where name=any($1)',[paths]))).rows.map(x=>x.name);return J(200,paths.map(x=>{if(!ok.includes(x))return{path:x,error:'Either the object does not exist or you do not have access to it',signedURL:null};const t=crypto.randomUUID();signed.set(t,x);return{path:x,error:null,signedURL:'/object/sign/media/'+x+'?token='+t}}))}
if(p.startsWith('/storage/v1/object/sign/media/')&&q.method==='GET'){const f=signed.get(u.searchParams.get('token')),b=f&&blobs.get(f);if(!b)return J(400,{});r.writeHead(200,{'content-type':b.t,'content-length':b.d.length,'access-control-allow-origin':'*','accept-ranges':'bytes'});return r.end(b.d)}
if(p.startsWith('/storage/v1/object/media/')&&q.method==='POST'){const f=p.slice(25),d=await body(q);await as(tok(q),t=>t.query(`insert into storage.objects(bucket_id,name,owner_id) values('media',$1,$2)`,[f,tok(q)]));let t=q.headers['content-type'],data=d;if(t.startsWith('multipart')){const s=d.indexOf('\r\n\r\n',d.lastIndexOf('Content-Type:'))+4;t=d.subarray(d.lastIndexOf('Content-Type:')+14,s-4).toString();data=d.subarray(s,d.lastIndexOf('\r\n--'))}blobs.set(f,{t,d:data});return J(200,{Key:'media/'+f,Id:'x',path:f})}
if(p==='/storage/v1/object/media'&&q.method==='DELETE'){const{prefixes}=JSON.parse(await body(q));const o=await as(tok(q),t=>t.query('delete from storage.objects where name=any($1) returning name',[prefixes]));o.rows.forEach(x=>blobs.delete(x.name));return J(200,o.rows)}
const f=path.join(root,'docs',p==='/'?'index.html':p.replace(/^\/sablah\//,'/').replace(/\/$/,'/index.html'));if(!f.startsWith(path.join(root,'docs'))||!fs.existsSync(f))return J(404,{});let d=fs.readFileSync(f);if(p.endsWith('sw.js')&&globalThis.SWV)d=String(d).replace(/V='v\d+'/,`V='${globalThis.SWV}'`);if(p.endsWith('app.js')&&globalThis.SWV)d=d+`\nwindow.REL='${globalThis.SWV}'`;if(p.endsWith('config.js'))d=`window.CFG={url:'http://localhost:${server.address().port}',key:'anon'}`;r.writeHead(200,{'content-type':{'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'}[path.extname(f)]||'application/octet-stream'});r.end(d)}catch(e){J(e.code==='42501'?403:400,{message:e.message,code:e.code})}});
export const start=port=>new Promise(k=>server.listen(port,k));
if(process.argv[1]===import.meta.filename){await start(+process.argv[2]||8787);console.log('ready')}
