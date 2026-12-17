// perps-sign.mjs
import { schnorr } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
const u8 = (n) => Uint8Array.of(n);
const bool = (b) => u8(b ? 1 : 0);
const u16 = (n) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; };
const u32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const u64 = (n) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; };
const i64 = (n) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, BigInt(n), true); return b; };
const key = (hex) => hexToBytes(hex);
const KIND = { market: 0, rfq: 1, limit: 2, trigger: 3 };
function orderKind(kind) {
  switch (kind.type) {
    case "rfq": return concatBytes(u8(KIND.rfq), u64(kind.rfq_id));
    case "trigger": return concatBytes(u8(KIND.trigger), u64(kind.trigger_price), bool(kind.above));
    default: return u8(KIND[kind.type]);
  }
}
// Each returns [tag, bytes].
export const encode = {
  order(o) {
    const bytes = concatBytes(
      key(o.account), u16(o.market), u8(o.side === "buy" ? 0 : 1), u64(o.lots), orderKind(o.kind),
      u64(o.limit_price), bool(o.reduce_only), u64(o.expires_at_ms), u64(o.nonce), u64(o.isolated_margin),
    );
    if (BigInt(o.slippage_margin ?? 0) === 0n && !o.builder) return ["arch-perps/order/v1", bytes];
    const builder = o.builder ? concatBytes(u8(1), key(o.builder.builder), u32(o.builder.fee_ppm)) : u8(0);
    return ["arch-perps/order/v2", concatBytes(bytes, u64(o.slippage_margin ?? 0), builder)];
  },
  orderWithExits(w) {
    const [tag, bytes] = encode.order(w.order);
    const exitsTag = tag === "arch-perps/order/v1" ? "arch-perps/order-with-exits/v1" : "arch-perps/order-with-exits/v2";
    return [exitsTag, concatBytes(bytes, u64(w.take_profit), u64(w.stop_loss))];
  },
  rfq: (r) => ["arch-perps/rfq/v1", concatBytes(key(r.account), u16(r.market), u64(r.lots), u64(r.nonce))],
  cancel: (c) => ["arch-perps/cancel/v1", concatBytes(key(c.account), u64(c.order_id))],
  margin: (m) => ["arch-perps/margin/v1", concatBytes(key(m.account), u16(m.market), i64(m.delta), u64(m.nonce))],
  leverage: (l) => ["arch-perps/leverage/v1", concatBytes(key(l.account), u16(l.market), u32(l.leverage_x100), u64(l.nonce))],
  auth: (a) => ["arch-perps/auth/v1", concatBytes(key(a.account), u64(a.expires_at_ms))],
  approveApiKey: (a) => ["arch-perps/api-key-approve/v1", concatBytes(key(a.account), key(a.agent), u64(a.valid_until_ms), u64(a.expires_at_ms), u64(a.nonce))],
  revokeApiKey: (r) => ["arch-perps/api-key-revoke/v1", concatBytes(key(r.account), key(r.agent), u64(r.expires_at_ms), u64(r.nonce))],
  approveBuilderFee: (a) => ["arch-perps/builder-fee-approve/v1", concatBytes(key(a.account), key(a.builder), u32(a.max_fee_ppm), u64(a.expires_at_ms), u64(a.nonce))],
};
// sha256(sha256(tag) ‖ sha256(tag) ‖ exchange ‖ borsh(message))
export function digest(exchange, [tag, bytes]) {
  const t = sha256(utf8ToBytes(tag));
  return sha256(concatBytes(t, t, hexToBytes(exchange), bytes));
}
// The request body: the message's fields, the signer's public key and the signature.
// Not for approveApiKey, revokeApiKey or approveBuilderFee, which the owner's wallet signs with BIP-322.
export function sign(exchange, secretKeyHex, message, encoded) {
  const secret = hexToBytes(secretKeyHex);
  return {
    ...message,
    signer: bytesToHex(schnorr.getPublicKey(secret)),
    signature: bytesToHex(schnorr.sign(digest(exchange, encoded), secret)),
  };
}
