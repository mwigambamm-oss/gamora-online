import test from "node:test";
import assert from "node:assert/strict";
import { bulkUnitPrice, darEsSalaamDistanceKm, normalizeTanzaniaPhone } from "../lib/security/marketplace-pricing.mjs";
import { isPrivateAddress } from "../lib/security/network.mjs";

test("server bulk prices match the supported quantity tiers", () => {
  assert.equal(bulkUnitPrice(1000, 9), 1000);
  assert.equal(bulkUnitPrice(1000, 10), 980);
  assert.equal(bulkUnitPrice(1000, 50), 950);
  assert.equal(bulkUnitPrice(1000, 100), 900);
});

test("delivery distance is calculated from server coordinates", () => {
  assert.equal(darEsSalaamDistanceKm(-6.82669, 39.27426), 0);
  assert.ok(darEsSalaamDistanceKm(-6.8, 39.3) > 0);
});

test("Tanzanian local and international phone representations normalize equally", () => {
  assert.equal(normalizeTanzaniaPhone("0627368036"), "+255627368036");
  assert.equal(normalizeTanzaniaPhone("+255 627 368 036"), "+255627368036");
  assert.equal(normalizeTanzaniaPhone("255627368036"), "+255627368036");
  assert.equal(normalizeTanzaniaPhone("123"), null);
});

test("private, loopback and link-local addresses are blocked for remote image fetches", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.10", "169.254.169.254", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1"]) {
    assert.equal(isPrivateAddress(address), true, `${address} must be blocked`);
  }
  assert.equal(isPrivateAddress("8.8.8.8"), false);
});
