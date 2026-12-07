#!/usr/bin/env node
// Generate a VAPID keypair for browser Web Push and print the env lines to
// paste into .env (production secrets) — keys are never written to disk by
// this script. Re-running generates a fresh pair; replacing production keys
// invalidates existing device subscriptions (users will be re-prompted).

import { generateKeyPairSync } from "node:crypto";

function jwkCoordinateToBuffer(value) {
  return Buffer.from(value, "base64url");
}

const { publicKey, privateKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});

const publicJwk = publicKey.export({ format: "jwk" });
const privateJwk = privateKey.export({ format: "jwk" });

const uncompressedPoint = Buffer.concat([
  Buffer.from([0x04]),
  jwkCoordinateToBuffer(publicJwk.x),
  jwkCoordinateToBuffer(publicJwk.y),
]);

console.log("Paste these into your server environment (.env):");
console.log(`VAPID_PUBLIC_KEY="${uncompressedPoint.toString("base64url")}"`);
console.log(`VAPID_PRIVATE_KEY="${privateJwk.d}"`);
console.log('VAPID_SUBJECT="https://infaanmarketplace.vercel.app"');
