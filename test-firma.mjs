// Controlla il modulo di firma contro il vettore di prova ufficiale (docs Arch, pagina Signing).
import assert from "node:assert";
import { bytesToHex } from "@noble/hashes/utils.js";
import { schnorr } from "@noble/curves/secp256k1.js";
import { encode, digest, sign } from "./perps-sign.mjs";

const secret = "11".repeat(32), exchange = "22".repeat(32);
const order = {
  account: "4f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa",
  market: 2, side: "buy", lots: 12345, kind: { type: "market" },
  limit_price: 0, reduce_only: false,
  expires_at_ms: 1800000060000, nonce: 1800000000000123, isolated_margin: 0,
};
const enc = encode.order(order);
assert.equal(enc[0], "arch-perps/order/v1");
assert.equal(bytesToHex(enc[1]), "4f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa020000393000000000000000000000000000000000603a5d18a30100007b809828176506000000000000000000");
assert.equal(bytesToHex(digest(exchange, enc)), "f01e897251702269eff2d13d89219f3a392db1c5d42f8e894b7ec52088d9570c");
const s = sign(exchange, secret, order, enc);
assert.equal(s.signer, order.account);
assert.ok(schnorr.verify(s.signature, digest(exchange, enc), s.signer));
console.log("firma OK: byte, digest e firma corrispondono al vettore ufficiale");
