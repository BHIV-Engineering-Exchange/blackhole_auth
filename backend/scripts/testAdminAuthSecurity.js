/**
 * Security Regression Suite: Admin Privilege-Escalation Prevention (Phase 2B)
 */

const assert = require("assert");
const http = require("http");
const app = require("../src/app");

const PORT = 9101;

function request(method, path, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: PORT, method, path, headers },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          let parsed = data;
          try {
            parsed = JSON.parse(data);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, body: parsed });
        });
      }
    );
    req.on("error", reject);
    if (body) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

async function login(email) {
  return request(
    "POST",
    "/api/login",
    { "Content-Type": "application/json" },
    { email }
  );
}

function startServer(port) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port);
    const onError = (err) => {
      if (err && err.code === "EADDRINUSE") {
        reject(new Error(`Port ${port} is already in use (EADDRINUSE)`));
      } else {
        reject(err);
      }
    };
    server.once("error", onError);
    server.once("listening", () => {
      server.off("error", onError);
      resolve(server);
    });
  });
}

async function runTests() {
  let server = null;
  const origEnvAdmins = process.env.ADMIN_EMAILS;

  try {
    server = await startServer(PORT);
    // 1. admin@example.com without allowlisting -> denied admin
    const r1 = await login("admin@example.com");
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.body.user.roles.includes("admin"), false);
    assert.deepStrictEqual(r1.body.user.roles, ["candidate"]);

    // 2. myadmin@gmail.com -> denied admin
    const r2 = await login("myadmin@gmail.com");
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.body.user.roles.includes("admin"), false);

    // 3. badminton@student.edu -> denied admin
    const r3 = await login("badminton@student.edu");
    assert.strictEqual(r3.status, 200);
    assert.strictEqual(r3.body.user.roles.includes("admin"), false);

    // 4. Explicitly allowlisted admin (with case/whitespace) -> receives admin role
    const r4 = await login("  Admin@BlackholeInfiverse.com  ");
    assert.strictEqual(r4.status, 200);
    assert.deepStrictEqual(r4.body.user.roles, ["admin"]);
    assert.ok(r4.body.user.allowedApps.includes("niyantran"));

    // 5. Normal Sampada candidate -> receives candidate role, not admin
    const r5 = await login("candidate.mssu@test.bhiv.com");
    assert.strictEqual(r5.status, 200);
    assert.deepStrictEqual(r5.body.user.roles, ["candidate"]);
    assert.strictEqual(r5.body.user.institute_code, "MSSU");

    // 6. Unknown email cannot bypass Sampada verification
    const r6 = await login("unknown.user@gmail.com");
    assert.strictEqual(r6.status, 200);
    assert.deepStrictEqual(r6.body.user.roles, ["candidate"]);
    assert.strictEqual(r6.body.user.candidate_id, null);

    // 7. Malformed/whitespace env ADMIN_EMAILS normalized safely
    process.env.ADMIN_EMAILS = " , , OPS.LEAD@BLACKHOLEINFIVERSE.COM , ";
    const r7 = await login("ops.lead@blackholeinfiverse.com");
    assert.strictEqual(r7.status, 200);
    assert.deepStrictEqual(r7.body.user.roles, ["admin"]);

    // 8. Newly authorized admin@blackhole.com receives admin; admin.fake@example.com is denied
    const r8a = await login("admin@blackhole.com");
    assert.strictEqual(r8a.status, 200);
    assert.deepStrictEqual(r8a.body.user.roles, ["admin"]);
    assert.ok(r8a.body.user.allowedApps.includes("niyantran"));

    const r8b = await login("admin.fake@example.com");
    assert.strictEqual(r8b.status, 200);
    assert.strictEqual(r8b.body.user.roles.includes("admin"), false);
    assert.deepStrictEqual(r8b.body.user.roles, ["candidate"]);

    console.log("All 8 Phase 2B admin privilege-escalation regression tests passed.");
  } finally {
    if (origEnvAdmins === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = origEnvAdmins;
    if (server) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

