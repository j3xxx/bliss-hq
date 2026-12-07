const http = require('node:http');
const net = require('node:net');
const activityPath = '/api/bliss/activity';
const crypto = require('node:crypto');
const secret = process.env.BLISS_ACCESS_PASSWORD;
if (!secret || secret.length < 24) { console.error('BLISS_ACCESS_PASSWORD must be configured (24+ characters)'); process.exit(1); }
const expected = crypto.createHash('sha256').update('Basic '+Buffer.from('bliss:'+secret).toString('base64')).digest();
const session=crypto.createHmac('sha256',secret).update('bliss-session-v1').digest('hex');
function basic(req){return crypto.timingSafeEqual(expected,crypto.createHash('sha256').update(req.headers.authorization || '').digest());}
function authorized(req){const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-bliss='));return basic(req)||!!cookie&&crypto.timingSafeEqual(crypto.createHash('sha256').update(cookie).digest(),crypto.createHash('sha256').update('__Host-bliss='+session).digest());}
function headers(req) { const h={...req.headers,host:'bliss-office-production.up.railway.app'}; delete h.authorization; delete h.cookie; return h; }
const cookieHeader='__Host-bliss='+session+'; Path=/; Secure; HttpOnly; SameSite=Strict';
function login(res,status=200){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"});res.end('<meta name="viewport" content="width=device-width,initial-scale=1"><title>BLISS HQ</title><style>body{background:#151923;color:white;font:18px system-ui;display:grid;place-items:center;min-height:90vh}form{width:min(85vw,340px)}input,button{box-sizing:border-box;width:100%;padding:15px;margin:8px 0;border-radius:8px;font:inherit}button{background:#b9e6bd;border:0}</style><form method="post" action="/bliss-login"><h1>BLISS HQ</h1><p>Private office</p><input type="password" name="password" autocomplete="current-password" required placeholder="Access password"><button>Enter office</button></form>');}
const server=http.createServer((req,res)=>{
 if(req.url==='/bliss-login'&&req.method==='POST'){let body='';req.on('data',chunk=>{body+=chunk;if(body.length>8192)req.destroy();});req.on('end',()=>{const password=new URLSearchParams(body).get('password')||'';if(!crypto.timingSafeEqual(crypto.createHash('sha256').update(password).digest(),crypto.createHash('sha256').update(secret).digest()))return login(res,403);res.writeHead(303,{'Location':'/','Set-Cookie':cookieHeader,'Cache-Control':'no-store'});res.end();});return;}
 if(req.url==='/bliss-login'&&req.method==='GET')return login(res);
 if (req.url === activityPath && req.method === 'POST') {
   // Only the activity route forwards a bearer header. No browser session or owner
   // token is used here, and the upstream destination is fixed to loopback.
   const headers = {};
   for (const name of ['authorization', 'content-type', 'content-length', 'origin']) {
     if (req.headers[name] !== undefined) headers[name] = req.headers[name];
   }
   const upstream = http.request({
     hostname: '127.0.0.1', port: 3100, path: activityPath, method: 'POST', headers
   }, response => {
     res.writeHead(response.statusCode, { 'Cache-Control': 'no-store' });
     response.resume();
     res.end();
   });
   upstream.setTimeout(5000, () => upstream.destroy());
   upstream.on('error', () => {
     if (!res.headersSent) res.writeHead(502, { 'Cache-Control': 'no-store' });
     res.end();
   });
   res.on('close', () => upstream.destroy());
   req.pipe(upstream);
   return;
 }
 if(!authorized(req)){if(req.method==='GET'&&req.url==='/')return login(res);res.writeHead(401,{'Cache-Control':'no-store'});return res.end('Authentication required');}
 const upstream=http.request({hostname:'127.0.0.1',port:3100,path:req.url,method:req.method,headers:headers(req)},r=>{res.writeHead(r.statusCode,{...r.headers,'cache-control':'no-store',...(basic(req)?{'set-cookie':'__Host-bliss='+session+'; Path=/; Secure; HttpOnly; SameSite=Strict'}:{})});r.pipe(res);});
 upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(upstream);
});
server.on('upgrade',(req,socket,head)=>{
 if(!authorized(req)){socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');return;}
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/ws'){try{const token=require('node:fs').readFileSync('/home/bliss/.pixel-agents/standalone-token','utf8').trim();if(!/^[A-Za-z0-9-]{16,128}$/.test(token))throw Error('invalid token');url.searchParams.set('token',token);req.url=url.pathname+url.search;}catch{return socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');}}
 const upstream=net.connect(3100,'127.0.0.1',()=>{const h=headers(req);upstream.write(req.method+' '+req.url+' HTTP/1.1\r\n'+Object.entries(h).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');if(head.length)upstream.write(head);socket.pipe(upstream).pipe(socket);});
 upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());
});
server.listen(Number(process.env.PORT||8080),'0.0.0.0');
