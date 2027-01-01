import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import trash from "../api/trmnl/trash.js";
import fragment from "../api/trmnl/fragment/trash.js";

const outputs = [
  { name: "/trmnl/trash", handler: trash },
  {
    name: "/trmnl/trash?fragment=1",
    handler: trash,
    query: { fragment: "1" },
    jsonFields: ["html", "refresh_rate", "updated_at"],
  },
  {
    name: "/trmnl/fragment/trash",
    handler: fragment,
    jsonFields: ["html"],
  },
];

const inactiveCases = [
  ["2026-12-31T09:00", "Next: Sun Jan 3, Trash"],
  ["2027-01-03T05:59", "Next: Sun Jan 3, Trash"],
  ["2027-01-03T21:30", "Next: Sun Jan 10, Trash + Recycle"],
  ["2027-01-04T09:00", "Next: Sun Jan 10, Trash + Recycle"],
  ["2027-01-09T23:59", "Next: Sun Jan 10, Trash + Recycle"],
  ["2026-11-01T21:30", "Next: Sun Nov 8, Trash"],
  ["2027-03-13T12:00", "Next: Sun Mar 14, Trash"],
  ["2027-03-14T21:30", "Next: Sun Mar 21, Trash + Recycle"],
];

// SHA-256 of the exact response bodies at base commit 16eabbc, in outputs order.
const activeCases = [
  ["2027-01-03T06:01", [
    "fe43955478a0af421ef80a30262d391154ec4e427aaa217837801378236b5ea8",
    "0a7c9842f6398207e9db820b9dd96bcdeacc26d0e65db4e63fcb87da1a76ada3",
    "ddd06cdffb1aea7ddd1ef591108c828f7fd1055ddf31dfb30e2f6c109726fc21",
  ]],
  ["2027-01-03T21:29", [
    "618457ff7eda7ad176d8a4e6bf3fe994cfa81d7c148784676212d4aa222c522c",
    "3a20dfd54875cf714dc7b2eb298c5338fadfb426e9cc820e7e5bba05466f7f09",
    "b7fa0295e7f1be031c5955b3f12aed82a14c317dab7b39971ccb593d93db7c53",
  ]],
];

function request(output, query) {
  const headers = {};
  let body;
  const res = {
    setHeader(name, value) {
      headers[name] = value;
    },
    status(code) {
      assert.equal(code, 200);
      return this;
    },
    send(value) {
      body = value;
    },
  };
  output.handler({
    method: "GET",
    headers: { host: "example.test" },
    query: { ...output.query, ...query },
  }, res);
  return { body, headers };
}

function htmlFrom(output, body) {
  return output.jsonFields ? JSON.parse(body).html : body;
}

function assertNextPickup(html, expected) {
  assert.deepEqual(html.match(/Next: [^<]+/g), [expected]);
  assert.match(html, /class="instance">Inactive</);
  assert.doesNotMatch(html, /<(svg|img)\b/);
}

for (const [date, expected] of inactiveCases) {
  test(`inactive outputs at ${date}`, () => {
    for (const output of outputs) {
      const { body } = request(output, { date });
      assertNextPickup(htmlFrom(output, body), expected);
    }
  });
}

for (const [date, hashes] of activeCases) {
  test(`active outputs match the base at ${date}`, () => {
    for (const [index, output] of outputs.entries()) {
      const { body } = request(output, { date });
      const html = htmlFrom(output, body);
      assert.match(html, /class="instance">Sunday</, output.name);
      assert.doesNotMatch(html, /Next:/, output.name);
      assert.equal(createHash("sha256").update(body).digest("hex"), hashes[index], output.name);
    }
  });
}

test("force=recycle changes the inactive pickup type on all outputs", () => {
  for (const output of outputs) {
    const { body } = request(output, { date: "2026-12-31T09:00", force: "recycle" });
    assertNextPickup(htmlFrom(output, body), "Next: Sun Jan 3, Trash + Recycle");
  }
});

test("inactive outputs preserve response headers, JSON fields and fragment subtitles", () => {
  for (const output of outputs) {
    const { body, headers } = request(output, { date: "2026-12-31T09:00" });
    assert.deepEqual(headers, {
      "Content-Type": output.jsonFields ? "application/json; charset=utf-8" : "text/html; charset=utf-8",
      "Cache-Control": "no-store, must-revalidate",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    }, output.name);
    if (output.jsonFields) {
      assert.deepEqual(Object.keys(JSON.parse(body)), output.jsonFields, output.name);
      assert.match(htmlFrom(output, body), /Sun 06:00-21:30 \| Updated Dec 31, 9:00 am/, output.name);
    }
  }
});

test("the fragment endpoint includes the next pickup in base64 HTML", () => {
  const { body } = request(outputs[2], { date: "2026-12-31T09:00", b64: "1" });
  const payload = JSON.parse(body);
  assert.deepEqual(Object.keys(payload), ["html_base64", "encoding"]);
  assert.equal(payload.encoding, "base64");
  const html = Buffer.from(payload.html_base64, "base64").toString("utf8");
  assertNextPickup(html, "Next: Sun Jan 3, Trash");
});

const activeWindowDates = ["2027-03-14", "2026-11-01", "2027-01-03"];
const activeWindowCases = [
  ["05:00:00", "Inactive"],
  ["05:59:00", "Inactive"],
  ["06:00:00", "Sunday"],
  ["06:59:00", "Sunday"],
  ["21:29:00", "Sunday"],
  ["21:30:00", "Inactive"],
];

for (const [timezone, januaryOffset] of [["UTC", 0], ["America/Los_Angeles", 480]]) {
  test(`active window with server TZ=${timezone}`, async (t) => {
    const originalTimezone = process.env.TZ;
    process.env.TZ = timezone;
    try {
      assert.equal(new Date("2027-01-03T12:00:00Z").getTimezoneOffset(), januaryOffset);

      for (const sunday of activeWindowDates) {
        for (const [time, expected] of activeWindowCases) {
          const date = `${sunday}T${time}`;
          await t.test(`${date} in Los Angeles renders ${expected}`, () => {
            for (const output of outputs) {
              const { body } = request(output, { date });
              const html = htmlFrom(output, body);
              assert.ok(html.includes(`class="instance">${expected}</span>`), output.name);
            }
          });
        }
      }
    } finally {
      if (originalTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimezone;
    }
  });
}
