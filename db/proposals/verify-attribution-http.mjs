import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const container = process.argv[2];
const secret = process.env.PORTAL_TEST_JWT_SECRET;
const ad = "00000000-0000-4000-8000-000000000059";
const owner = "00000000-0000-4000-8000-000000000003";
const merchant = "00000000-0000-4000-8000-000000000001";

function token(role, user) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ role, sub: user, exp: Math.floor(Date.now() / 1000) + 300 })).toString("base64url");
  const signature = createHmac("sha256", secret).update(header + "." + payload).digest("base64url");
  return [header, payload, signature].join(".");
}

function request(method, path, body, jwt) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const headers = [
    method + " " + path + " HTTP/1.1", "Host: localhost",
    "Connection: close", "Content-Type: application/json",
    "Content-Length: " + Buffer.byteLength(payload),
  ];
  if (jwt) headers.push("Authorization: Bearer " + jwt);

  const response = execFileSync("docker", ["exec", "-i", container, "bash", "-c",
    "exec 3<>/dev/tcp/127.0.0.1/3000 && cat >&3 && cat <&3"], {
    input: headers.join("\r\n") + "\r\n\r\n" + payload,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 3000,
  });
  const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(response)?.[1]);
  assert(status, "Invalid response from isolated PostgREST");
  return { status, response };
}

function expectStatus(result, allowed) {
  assert(allowed.includes(result.status), result.response);
}

async function verify() {
  const serviceJwt = token("service_role", undefined);
  const browserJwt = token("authenticated", merchant);
  let ready = false;
  for (let attempt = 0; !ready && attempt < 20; attempt++) {
    try {
      ready = request("GET", "/", undefined, serviceJwt).status === 200;
    } catch {
      // The isolated API may still be starting.
    }
    if (!ready) await delay(500);
  }
  assert(ready, "The isolated PostgREST server did not become ready");

  // Models an app that has already verified the bearer and uses its server credential for one RPC.
  const saveWithActor = (actor, body, fail = false, jwt = serviceJwt) => request("POST",
    "/rpc/verify_local_save_ad_update", { p_ad_id: ad, p_actor: actor, p_body: body, p_fail: fail }, jwt);
  expectStatus(saveWithActor(owner, "Unauthorized browser call", false, browserJwt), [403, 404]);
  expectStatus(saveWithActor(merchant, "Merchant cannot write an owner update"), [403]);
  expectStatus(saveWithActor(owner, "Single authenticated transaction"), [200, 204]);
  expectStatus(saveWithActor(owner, "Rollback from authenticated transaction", true), [400]);

  // These two independent requests mirror why a setter call cannot annotate an old route.
  expectStatus(request("POST", "/rpc/set_portal_ad_actor", { p_ad_id: ad, p_actor: owner }, serviceJwt), [200, 204]);
  expectStatus(request("PATCH", "/ad_requests?id=eq." + ad, { admin_notes: "Legacy write after separate RPC" }, serviceJwt), [200, 204]);
}

verify().catch((error) => {
  process.stderr.write(error.stack + "\n");
  process.exitCode = 1;
});
