import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress } from "@/lib/security/network.mjs";

export async function validatePublicImageUrl(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (!(["http:", "https:"].includes(url.protocol)) || url.username || url.password || !["", "80", "443"].includes(url.port)) return false;
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) return false;
  const directIp = isIP(hostname);
  if (directIp) return directIp !== 0 && !isPrivateAddress(hostname);
  try {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every(({ address }) => !isPrivateAddress(address));
  } catch { return false; }
}
