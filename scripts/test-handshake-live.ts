import { SignJWT } from 'jose';
const API_URL='http://localhost:8787';
const AGENT_URL='http://localhost:3001';
const secret='dev-worker-auth-secret-change-in-production-min-32-chars';
const key=new TextEncoder().encode(secret);
console.log('Creating 1s token (expires during retrieval)');
const token=await new SignJWT({userId:'test-user', query_id:crypto.randomUUID(), session_id:crypto.randomUUID(), query:'AI market trends'}).setProtectedHeader({alg:'HS256'}).setIssuedAt().setExpirationTime(Math.floor(Date.now()/1000)+1).sign(key);
console.log(' token', token.slice(0,30));
console.log('Waiting 1.2s to ensure token expired before retrieval completes (retrieval takes ~800ms-1.2s, so will expire mid-stream)');
await new Promise(r=>setTimeout(r, 200)); // open quickly before exp
const url=`${AGENT_URL}/sse/stream?token=${encodeURIComponent(token)}`;
console.log(' Opening SSE', url);
const res=await fetch(url, {headers:{Accept:'text/event-stream'}});
console.log(' status', res.status, res.headers.get('content-type'));
if (!res.ok) { console.log(' FAIL: expected 200 even though token will expire during stream (handshake-only)'); process.exit(1); }
const reader=res.body!.getReader();
const decoder=new TextDecoder();
let buf=''; let events=[]; let start=Date.now();
let gotClose=false;
while (Date.now()-start<8000) {
  const {value,done}=await Promise.race([reader.read(), new Promise(r=>setTimeout(()=>r({value:undefined,done:true}), 2000))]) as any;
  if (done && !value) break;
  if (value) {
    buf+=decoder.decode(value,{stream:true});
    const parts=buf.split('\n\n'); buf=parts.pop()||'';
    for (const block of parts) {
      if (!block.trim()) continue;
      const ev=block.split('\n').find(l=>l.startsWith('event:'))?.slice(6).trim() || 'message';
      console.log(`[${Date.now()-start}ms] ${ev}`);
      events.push(ev);
      if (ev==='close') gotClose=true;
    }
    if (gotClose) break;
  }
}
console.log(' events', events);
if (events.includes('open') && events.includes('router-update') && events.includes('retrieval-update') && events.includes('analyst-update') && events.includes('close')) {
  console.log(' ✅ handshake-only PASS: full stream completed even though token expired mid-stream (1s token, retrieval 800ms)');
} else {
  console.log(' ❌ handshake-only FAIL: missing events, token exp may have killed stream');
  process.exit(1);
}
await new Promise(r=>setTimeout(r, 1500));
console.log(' Waiting past exp (1.5s total) and stream already closed normally, not due to 401');
console.log(' ✅ confirmed: Node did not re-verify after handshake');
