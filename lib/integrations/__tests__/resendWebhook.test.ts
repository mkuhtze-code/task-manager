import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyResendSignature } from '../resendWebhook';

function signed(payload:string, secret='test-secret', timestamp=Math.floor(Date.now()/1000)) {
  const id='msg_test_123';
  const key=Buffer.from(secret);
  const signature=createHmac('sha256',key).update(id+'.'+timestamp+'.'+payload).digest('base64');
  return new Headers({
    'svix-id':id,
    'svix-timestamp':String(timestamp),
    'svix-signature':'v1,'+signature,
  });
}

describe('verifyResendSignature',()=>{
  it('accepts a valid Svix HMAC signature',()=>{
    const payload='{"type":"email.received"}';
    expect(verifyResendSignature(payload,signed(payload),'dGVzdC1zZWNyZXQ=')).toBe(true);
  });
  it('rejects a modified payload',()=>{
    const headers=signed('{"type":"email.received"}');
    expect(verifyResendSignature('{"type":"email.failed"}',headers,'dGVzdC1zZWNyZXQ=')).toBe(false);
  });
  it('rejects missing headers and stale timestamps',()=>{
    expect(verifyResendSignature('{}',new Headers(),'dGVzdC1zZWNyZXQ=')).toBe(false);
    const old=Math.floor(Date.now()/1000)-600;
    expect(verifyResendSignature('{}',signed('{}','test-secret',old),'dGVzdC1zZWNyZXQ=')).toBe(false);
  });
});
