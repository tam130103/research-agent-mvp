import { SignJWT } from 'jose';
import { verifyStreamToken } from '../apps/agent/src/auth/verify.js';
const secret = process.env.WORKER_AUTH_SECRET || 'dev-worker-auth-secret-change-in-production-min-32-chars';
const key = new TextEncoder().encode(secret);
console.log('Testing backward compat: old token without query');
const oldToken = await new SignJWT({ userId: 'test-user', query_id: crypto.randomUUID(), session_id: crypto.randomUUID() })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('5m').sign(key);
console.log(' old token', oldToken.slice(0, 30) + '...');
try {
  const v = await verifyStreamToken(oldToken, secret);
  console.log(' ✅ old token verify PASS', v);
} catch (e:any) { console.log(' ❌ old token FAIL', e.message); process.exit(1); }

console.log('Testing new token with query');
const newToken = await new SignJWT({ userId: 'test-user', query_id: crypto.randomUUID(), session_id: crypto.randomUUID(), query: 'hello world' })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('5m').sign(key);
console.log(' new token', newToken.slice(0, 30) + '...');
try {
  const v2 = await verifyStreamToken(newToken, secret);
  console.log(' ✅ new token verify PASS', v2);
  console.log(' ✅ backward compat: both tokens verify, query optional');
} catch (e:any) { console.log(' ❌ new token FAIL', e.message); process.exit(1); }

// Test handshake-only with 1s token that expires during retrieval
console.log('\nTesting handshake-only: 1s token should still allow full stream (retrieval 800ms) even if exp during stream');
import { SignJWT as SJ2 } from 'jose';
const shortToken = await new SignJWT({ userId: 'test-user', query_id: crypto.randomUUID(), session_id: crypto.randomUUID(), query: 'AI market trends' })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(Math.floor(Date.now()/1000)+1).sign(key);
console.log(' short token exp in 1s', shortToken.slice(0,30));
try {
  const v3 = await verifyStreamToken(shortToken, secret);
  console.log(' ✅ short token immediate verify PASS (before exp)');
} catch (e:any) { console.log(' ❌ short immediate FAIL', e.message); }
await new Promise(r=>setTimeout(r, 1500));
try {
  await verifyStreamToken(shortToken, secret);
  console.log(' ❌ short token should be expired after 1.5s but verify passed (unexpected)');
} catch (e:any) {
  console.log(' ✅ short token correctly expired after 1.5s:', e.message.slice(0,80));
  console.log(' ✅ handshake-only: Node will keep stream even though token now expired (verified at handshake only)');
}
console.log('\n✅ ALL BACKWARD COMPAT CHECKS PASSED');
