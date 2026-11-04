import { SshPacketReader } from './buffer';
import { sha256 } from './crypto';

// Host key checking (RFC 4253 section 8): the server signs the exchange hash
// with its host key. Without checking that signature and the key itself,
// anyone on the path, or a host record pointed elsewhere, receives the
// password. The key is pinned by its OpenSSH fingerprint ("SHA256:...",
// as ssh-keygen -lf prints it).

export class HostKeyError extends Error {
  constructor(
    public kind: 'unknown' | 'mismatch' | 'bad_signature',
    public fingerprint: string,
    public algorithm: string,
    public expected?: string
  ) {
    super(
      kind === 'unknown'
        ? `首次连接，需要确认主机指纹 ${fingerprint}`
        : kind === 'mismatch'
          ? `主机指纹与保存的不一致（保存的 ${expected}，现在 ${fingerprint}），可能被冒充，已中止连接，密码没有发送`
          : '主机签名校验失败，可能被冒充，已中止连接，密码没有发送'
    );
  }
}

function toB64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function toB64Url(bytes: Uint8Array): string {
  return toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hostKeyFingerprint(hostKeyBytes: Uint8Array): Promise<string> {
  return 'SHA256:' + toB64(await sha256(hostKeyBytes)).replace(/=+$/, '');
}

// stripMpint drops the sign byte and leading zeros of an SSH mpint.
function stripMpint(bytes: Uint8Array): Uint8Array {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  return bytes.slice(i);
}

function leftPad(bytes: Uint8Array, length: number): Uint8Array {
  const value = stripMpint(bytes);
  if (value.length > length) throw new Error('integer too long');
  const out = new Uint8Array(length);
  out.set(value, length - value.length);
  return out;
}

// verifyHostSignature checks the server's signature of the exchange hash.
export async function verifyHostSignature(
  hostKeyBytes: Uint8Array,
  signatureBlob: Uint8Array,
  exchangeHash: Uint8Array
): Promise<{ algorithm: string; valid: boolean }> {
  const key = new SshPacketReader(hostKeyBytes);
  const keyType = key.readString();
  const sig = new SshPacketReader(signatureBlob);
  const sigType = sig.readString();
  const sigBytes = sig.readStringBytes();
  const data = exchangeHash as unknown as BufferSource;

  if (keyType === 'ssh-ed25519' && sigType === 'ssh-ed25519') {
    const publicKey = await crypto.subtle.importKey('raw', key.readStringBytes() as unknown as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    return { algorithm: keyType, valid: await crypto.subtle.verify({ name: 'Ed25519' }, publicKey, sigBytes as unknown as BufferSource, data) };
  }
  if (keyType === 'ecdsa-sha2-nistp256' && sigType === 'ecdsa-sha2-nistp256') {
    key.readString(); // curve name
    const publicKey = await crypto.subtle.importKey('raw', key.readStringBytes() as unknown as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const parts = new SshPacketReader(sigBytes);
    const raw = new Uint8Array(64);
    raw.set(leftPad(parts.readMpint(), 32), 0);
    raw.set(leftPad(parts.readMpint(), 32), 32);
    return { algorithm: keyType, valid: await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, raw as unknown as BufferSource, data) };
  }
  if (keyType === 'ssh-rsa' && (sigType === 'rsa-sha2-256' || sigType === 'rsa-sha2-512')) {
    const e = stripMpint(key.readMpint());
    const n = stripMpint(key.readMpint());
    const hash = sigType === 'rsa-sha2-512' ? 'SHA-512' : 'SHA-256';
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: toB64Url(n), e: toB64Url(e), ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash },
      false,
      ['verify']
    );
    return { algorithm: sigType, valid: await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, leftPad(sigBytes, n.length) as unknown as BufferSource, data) };
  }
  return { algorithm: `${keyType}/${sigType}`, valid: false };
}

// checkHostKey throws HostKeyError unless the signature is valid and the
// key is the one expected; it runs before any credential is sent.
export async function checkHostKey(
  hostKeyBytes: Uint8Array,
  signatureBlob: Uint8Array,
  exchangeHash: Uint8Array,
  expected: string | undefined
): Promise<string> {
  const fingerprint = await hostKeyFingerprint(hostKeyBytes);
  let result: { algorithm: string; valid: boolean };
  try {
    result = await verifyHostSignature(hostKeyBytes, signatureBlob, exchangeHash);
  } catch {
    result = { algorithm: 'unknown', valid: false };
  }
  if (!result.valid) throw new HostKeyError('bad_signature', fingerprint, result.algorithm);
  if (!expected) throw new HostKeyError('unknown', fingerprint, result.algorithm);
  if (expected !== fingerprint) throw new HostKeyError('mismatch', fingerprint, result.algorithm, expected);
  return fingerprint;
}
