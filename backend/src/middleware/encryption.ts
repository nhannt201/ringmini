import { Request, Response, NextFunction } from 'express';
import * as crypto from 'crypto';

function deriveKeyFromToken(token: string) {
  // deterministic 32-byte key from token
  return crypto.createHash('sha256').update(String(token)).digest();
}

function encryptObject(obj: any, token: string) {
  const keyBuf = deriveKeyFromToken(token);
  // use KeyObject from raw buffer (cast to any to satisfy types)
  const keyObj = crypto.createSecretKey(keyBuf as any);
  const ivBuf = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyObj as any, ivBuf as any);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const u1 = cipher.update(plaintext as any) as any;
  const u2 = cipher.final() as any;
  const u1Buf = Buffer.isBuffer(u1) ? u1 : Buffer.from(String(u1));
  const u2Buf = Buffer.isBuffer(u2) ? u2 : Buffer.from(String(u2));
  const ct = Buffer.concat([u1Buf as any, u2Buf as any]) as Buffer;
  const tag = cipher.getAuthTag();
  // format: iv (12) | tag (16) | ciphertext
  const tagBuf = tag && Buffer.isBuffer(tag) ? tag : Buffer.alloc(0);
  // use original ivBuf for concatenation (Buffer)
  return (Buffer.concat(([ivBuf, tagBuf, ct] as any)) as any).toString('base64');
}

function decryptToObject(b64: string, token: string) {
  const keyBuf = deriveKeyFromToken(token);
  const keyObj = crypto.createSecretKey(keyBuf as any);
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 12 + 16) throw new Error('invalid payload');

  // Try two common AES-GCM serializations:
  // 1) [iv(12) | tag(16) | ciphertext]
  // 2) [iv(12) | ciphertext | tag(16)] (WebCrypto often appends tag to ciphertext)
  const tryShapes = [
    // middle tag
    { ivStart: 0, ivLen: 12, tagStart: 12, tagLen: 16, ctStart: 28 },
    // tag at end
    { ivStart: 0, ivLen: 12, tagStart: -16, tagLen: 16, ctStart: 12 }
  ];

  for (const shape of tryShapes) {
    try {
      const iv = buf.subarray(shape.ivStart, shape.ivStart + shape.ivLen);
      const tag = shape.tagStart >= 0 ? buf.subarray(shape.tagStart, shape.tagStart + shape.tagLen) : buf.subarray(buf.length - shape.tagLen);
      const ct = buf.subarray(shape.ctStart, shape.tagStart >= 0 ? shape.tagStart : buf.length - shape.tagLen);
      try { console.debug('encryption: trying decrypt shape', { shape, ivLen: iv.length, tagLen: tag.length, ctLen: ct.length }); } catch (e) {}
      const decipher = crypto.createDecipheriv('aes-256-gcm', keyObj as any, iv as any);
      decipher.setAuthTag(tag as any);
      const d1 = decipher.update(ct as any) as any;
      const d2 = decipher.final() as any;
      const d1Buf = Buffer.isBuffer(d1) ? d1 : Buffer.from(String(d1));
      const d2Buf = Buffer.isBuffer(d2) ? d2 : Buffer.from(String(d2));
      const pt = Buffer.concat([d1Buf as any, d2Buf as any]) as Buffer;
      return JSON.parse(pt.toString('utf8'));
    } catch (e) {
      try { console.debug('encryption: decrypt shape failed', { err: (e as any)?.message || e }); } catch (ee) {}
      // try next shape
    }
  }
  throw new Error('decryption failed for all known shapes');
}

// Middleware to decrypt incoming JSON payloads with shape { data: '<base64>' }
// and to wrap res.json to encrypt outgoing responses when the request had X-ENCRYPTED: 1
export default function encryptionMiddleware(req: Request, res: Response, next: NextFunction) {
  const wantEncrypted = String(req.headers['x-encrypted'] || '') === '1';
  const token = String(req.headers['x-rnm-token'] || req.headers['x-rnm-token'] || '');

  // decrypt incoming body if present
  if (wantEncrypted && token && req.body && typeof req.body === 'object' && typeof (req.body as any).data === 'string') {
    try {
      const obj = decryptToObject((req.body as any).data, token);
      req.body = obj;
    } catch (e) {
      // decryption failed -> respond with 400
      return res.status(400).json({ error: 'invalid encrypted payload' });
    }
  }

  // wrap res.json to encrypt responses when requested
  const origJson = res.json.bind(res) as any;
  (res as any).json = (body: any) => {
    try {
      if (wantEncrypted && token) {
        const enc = encryptObject(body, token);
        res.setHeader('X-ENCRYPTED', '1');
        return origJson({ data: enc });
      }
    } catch (e) {
      // fallthrough
    }
    return origJson(body);
  };

  return next();
}

export { encryptObject, decryptToObject };
