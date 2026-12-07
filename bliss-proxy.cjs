const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const secret = process.env.BLISS_ACCESS_PASSWORD;
if (!secret || secret.length < 24) { console.error('BLISS_ACCESS_PASSWORD must be configured (24+ characters)'); process.exit(1); }
const expected = crypto.createHash('sha256').update('Basic '+Buffer.from('bliss:'+secret).toString('base64')).digest();
const session=crypto.createHmac('sha256',secret).update('bliss-session-v1').digest('hex');
function basic(req){return crypto.timingSafeEqual(expected,crypto.createHash('sha256').update(req.headers.authorization || '').digest());}
function authorized(req){const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-bliss='));return basic(req)||!!cookie&&crypto.timingSafeEqual(crypto.createHash('sha256').update(cookie).digest(),crypto.createHash('sha256').update('__Host-bliss='+session).digest());}
function headers(req) { const h={...req.headers,host:'127.0.0.1:3100'}; delete h.authorization; delete h.cookie; return h; }
const server=http.createServer((req,res)=>{
 if(!authorized(req)){res.writeHead(401,{'WWW-Authenticate':'Basic realm="BLISS HQ"','Cache-Control':'no-store'});return res.end('Authentication required');}
 const upstream=http.request({hostname:'127.0.0.1',port:3100,path:req.url,method:req.method,headers:headers(req)},r=>{res.writeHead(r.statusCode,{...r.headers,'cache-control':'no-store',...(basic(req)?{'set-cookie':'__Host-bliss='+session+'; Path=/; Secure; HttpOnly; SameSite=Strict'}:{})});r.pipe(res);});
 upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(upstream);
});
server.on('upgrade',(req,socket,head)=>{
 if(!authorized(req)){socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');return;}
 const upstream=net.connect(3100,'127.0.0.1',()=>{const h=headers(req);upstream.write(req.method+' '+req.url+' HTTP/1.1\r\n'+Object.entries(h).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');if(head.length)upstream.write(head);socket.pipe(upstream).pipe(socket);});
 upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());
});
server.listen(Number(process.env.PORT||8080),'0.0.0.0');
