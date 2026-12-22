/* Runs against a temporary database that is dropped afterwards. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
const { default: env } = await import("../config/env.js");
const { default: app } = await import("../app.js");
const { default: EmailVerification } = await import(
  "../models/EmailVerification.js"
);
const { mailer } = await import("../utils/mailer.js");
const { default: User } = await import("../models/User.js");

// Collects emails instead of sending them.
const outbox = [];
mailer.send = async (mail) => outbox.push(mail);
const lastCode = () => outbox.at(-1).text.match(/\d{6}/)[0];

let server;
let base;
let ann;
let bob;

const call = async (method, url, { token, verification, body } = {}) => {
  const isForm = body instanceof FormData;
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(verification && { "X-Verification-Token": verification }),
      ...(body && !isForm && { "Content-Type": "application/json" }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
};

const form = (fields, picture) => {
  const data = new FormData();
  Object.entries(fields).forEach(([key, value]) => data.append(key, value));
  if (picture) data.append("picture", picture, "photo.png");
  return data;
};
const png = () => new Blob(["fake image"], { type: "image/png" });
const person = (firstName) => ({
  firstName,
  lastName: "Tester",
  email: `${firstName}@Example.com`,
  password: "Secret123!",
});
const uploadExists = (picturePath) =>
  fs.existsSync(path.join(env.assetsDir, picturePath));

const sendCode = (email) => call("POST", "/auth/send-code", { body: { email } });
const verifyCode = (email, code) =>
  call("POST", "/auth/verify-code", { body: { email, code } });
/** Verifies the email of a person and returns their verification token. */
const verify = async (name) => {
  const details = person(name);
  assert.equal((await sendCode(details.email)).status, 200);
  const { status, data } = await verifyCode(details.email, lastCode());
  assert.equal(status, 200);
  return data.verificationToken;
};

const signUp = async (name) => {
  const registered = await call("POST", "/auth/register", {
    verification: await verify(name),
    body: form(person(name), png()),
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.password, undefined);
  assert.ok(uploadExists(registered.data.picturePath));

  const { status, data } = await call("POST", "/auth/login", {
    body: { email: person(name).email, password: "Secret123!" },
  });
  assert.equal(status, 200);
  assert.equal(data.user.password, undefined);
  return { token: data.token, id: data.user._id, pic: data.user.picturePath };
};

describe("API", () => {
  before(async () => {
    await mongoose.connect(env.mongoUrl, { dbName: `social_test_${Date.now()}` });
    await Promise.all([User.init(), EmailVerification.init()]);
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://localhost:${server.address().port}`;
    ann = await signUp("Ann");
    bob = await signUp("Bob");
  });

  after(async () => {
    for (const user of [ann, bob]) {
      if (user) fs.rmSync(path.join(env.assetsDir, user.pic), { force: true });
    }
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    server?.close();
  });

  test("login rejects bad credentials", async () => {
    const attempts = [
      { email: "ann@example.com", password: "wrong" },
      { email: "nobody@example.com", password: "Secret123!" },
    ];
    for (const body of attempts) {
      assert.equal((await call("POST", "/auth/login", { body })).status, 401);
    }
    const injected = { email: { $ne: null }, password: "Secret123!" };
    const res = await call("POST", "/auth/login", { body: injected });
    assert.ok([400, 401].includes(res.status));
  });

  test("failed registration leaves no file behind", async () => {
    const count = () => fs.readdirSync(env.uploadsDir).length;
    const start = count();
    const res = await call("POST", "/auth/register", {
      verification: "made-up",
      body: form(person("Cat"), png()),
    });
    assert.equal(res.status, 403);
    const badType = form(person("Cat"), new Blob(["x"], { type: "text/html" }));
    assert.equal(
      (await call("POST", "/auth/register", { body: badType })).status,
      400
    );
    assert.equal(count(), start);
  });

  test("a profile photo is optional", async () => {
    const { status, data } = await call("POST", "/auth/register", {
      verification: await verify("Dan"),
      body: form(person("Dan")),
    });
    assert.equal(status, 201);
    assert.equal(data.picturePath, "");
  });

  test("registering needs a token for that same email", async () => {
    const register = (name, verification) =>
      call("POST", "/auth/register", { verification, body: form(person(name)) });
    assert.equal((await register("Eve")).status, 403);
    assert.equal((await register("Fay", await verify("Eve"))).status, 403);
    assert.equal((await sendCode("ANN@example.com")).status, 409);
  });

  test("weak passwords are refused", async () => {
    const weak = ["Ab1!", "secret123!", "SECRET123!", "Secretabc!", "Secret1234"];
    for (const password of weak) {
      const body = form({ ...person("Ivy"), password });
      const res = await call("POST", "/auth/register", { body });
      assert.equal(res.status, 400, password);
    }
  });

  test("codes are limited, expire and work once", async () => {
    const email = "gus@example.com";
    const change = (fields) =>
      EmailVerification.updateOne({ email }, { $set: fields });
    const wrong = () => (lastCode() === "000000" ? "111111" : "000000");

    assert.equal((await sendCode(email)).status, 200);
    assert.equal((await sendCode(email)).status, 429, "resend too soon");
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await verifyCode(email, wrong())).status, 400);
    }
    assert.equal((await verifyCode(email, lastCode())).status, 400, "locked");

    await change({ lastSentAt: 0 });
    assert.equal((await sendCode(email)).status, 200);
    await change({ codeExpiresAt: Date.now() - 1 });
    assert.equal((await verifyCode(email, lastCode())).status, 400, "expired");

    await change({ lastSentAt: 0 });
    assert.equal((await sendCode(email)).status, 200);
    assert.equal((await verifyCode(email, lastCode())).status, 200);
    assert.equal((await verifyCode(email, lastCode())).status, 400, "reused");

    await change({ lastSentAt: 0, sentInWindow: 5 });
    assert.equal((await sendCode(email)).status, 429, "hourly limit");
  });

  test("a failed email can be retried straight away", async () => {
    const { send } = mailer;
    mailer.send = async () => {
      throw new Error("SMTP down (expected in this test)");
    };
    try {
      assert.equal((await sendCode("hal@example.com")).status, 502);
    } finally {
      mailer.send = send;
    }
    assert.equal((await sendCode("hal@example.com")).status, 200);
    const record = await EmailVerification.findOne({ email: "hal@example.com" });
    assert.equal(record.sentInWindow, 1, "failed emails are not counted");
  });

  test("private routes need a valid token", async () => {
    assert.equal((await call("GET", "/posts")).status, 401);
    assert.equal((await call("GET", "/posts", { token: "bad" })).status, 401);
  });

  test("another person's email stays private", async () => {
    const { data } = await call("GET", `/users/${bob.id}`, { token: ann.token });
    assert.equal(data.firstName, "Bob");
    assert.equal(data.email, undefined);
    assert.equal(data.viewedProfile, 1);
    assert.equal(data.postCount, 0);
  });

  test("missing and malformed ids", async () => {
    const { token } = ann;
    assert.equal((await call("GET", "/users/nope", { token })).status, 400);
    const missing = `/users/${new mongoose.Types.ObjectId()}`;
    assert.equal((await call("GET", missing, { token })).status, 404);
  });

  test("search matches full names and escapes symbols", async () => {
    const search = (q) =>
      call("GET", `/users/search?q=${encodeURIComponent(q)}`, ann);
    assert.equal((await search("bob test")).data.length, 1);
    assert.equal((await search(".*")).data.length, 0);
  });

  test("friendship is mutual, and unfriending keeps other friends", async () => {
    const other = String(new mongoose.Types.ObjectId());
    await User.updateOne({ _id: bob.id }, { $set: { friends: [other] } });
    const url = `/users/${ann.id}/${bob.id}`;

    assert.deepEqual((await call("PATCH", url, ann)).data.friends, [bob.id]);
    assert.deepEqual([...(await User.findById(bob.id)).friends], [other, ann.id]);
    assert.deepEqual((await call("PATCH", url, ann)).data.friends, []);
    assert.deepEqual([...(await User.findById(bob.id)).friends], [other]);

    assert.equal((await call("PATCH", url, bob)).status, 403);
    const self = `/users/${ann.id}/${ann.id}`;
    assert.equal((await call("PATCH", self, ann)).status, 400);
  });

  test("post, like, comment and delete", async () => {
    const body = form({ description: "Hello", userId: bob.id }, png());
    const { status, data: post } = await call("POST", "/posts", {
      token: ann.token,
      body,
    });
    assert.equal(status, 201);
    assert.equal(post.userId, ann.id, "author comes from the token");

    const like = () => call("PATCH", `/posts/${post._id}/like`, bob);
    assert.deepEqual((await like()).data.likes, { [bob.id]: true });
    assert.deepEqual((await like()).data.likes, {});

    const comment = (text) =>
      call("POST", `/posts/${post._id}/comments`, {
        token: bob.token,
        body: { text },
      });
    assert.equal((await comment("Nice")).data.comments[0].name, "Bob Tester");
    assert.equal((await comment("  ")).status, 400);

    assert.equal((await call("DELETE", `/posts/${post._id}`, bob)).status, 403);
    assert.equal((await call("DELETE", `/posts/${post._id}`, ann)).status, 204);
    assert.equal(uploadExists(post.picturePath), false);
    const empty = form({ description: " " });
    const res = await call("POST", "/posts", { token: ann.token, body: empty });
    assert.equal(res.status, 400);
  });

  test("the feed is paged, newest first", async () => {
    for (let i = 1; i <= 12; i += 1) {
      const body = form({ description: `Post ${i}` });
      await call("POST", "/posts", { token: ann.token, body });
    }
    // Only friends' posts are in the feed; Explore has everybody else's.
    assert.equal((await call("GET", "/posts", bob)).data.posts.length, 0);
    const explore = (user) => call("GET", "/posts/explore", user);
    assert.equal((await explore(bob)).data.posts.length, 10);
    assert.equal((await explore(ann)).data.posts.length, 0);
    await call("PATCH", `/users/${bob.id}/${ann.id}`, bob);

    const first = (await call("GET", "/posts", bob)).data;
    assert.equal(first.posts.length, 10);
    assert.equal(first.posts[0].description, "Post 12");
    assert.equal(first.hasMore, true);
    const next = `/posts?before=${first.posts.at(-1)._id}`;
    const second = (await call("GET", next, bob)).data;
    assert.deepEqual(
      second.posts.map((post) => post.description),
      ["Post 2", "Post 1"]
    );
    assert.equal(second.hasMore, false);
  });

  test("suggestions leave out friends and count mutual ones", async () => {
    const zed = await User.create({ ...person("Zed"), friends: [ann.id] });
    const { data } = await call("GET", "/users/suggestions", bob);
    const ids = data.map((user) => user._id);
    assert.ok(!ids.includes(ann.id), "already a friend");
    assert.ok(!ids.includes(bob.id), "the caller");
    assert.equal(ids[0], zed.id);
    assert.equal(data[0].mutualCount, 1);
    assert.equal(data[0].email, undefined);
  });

  test("editing a profile also updates old posts and comments", async () => {
    const edit = (user, fields, picture) =>
      call("PATCH", `/users/${ann.id}`, {
        token: user.token,
        body: form(fields, picture),
      });
    const fields = { firstName: "Anna", lastName: "Tester", bio: "Hi" };
    const uploads = () => fs.readdirSync(env.uploadsDir).length;
    const start = uploads();
    assert.equal((await edit(bob, fields, png())).status, 403);
    assert.equal((await edit(ann, { ...fields, firstName: " " })).status, 400);

    const mine = (await call("GET", "/posts", ann)).data.posts[0];
    await call("POST", `/posts/${mine._id}/comments`, {
      token: ann.token,
      body: { text: "Mine" },
    });
    const { status, data } = await edit(ann, fields, png());
    assert.equal(status, 200);
    assert.equal(data.bio, "Hi");
    assert.equal(data.password, undefined);
    assert.equal(uploads(), start, "the old picture is replaced");
    assert.equal(uploadExists(ann.pic), false);
    ann.pic = data.picturePath;

    const post = (await call("GET", "/posts", ann)).data.posts[0];
    assert.equal(post.firstName, "Anna");
    assert.equal(post.userPicturePath, data.picturePath);
    assert.equal(post.comments[0].name, "Anna Tester");
    assert.equal((await edit(ann, { ...fields, bio: "" })).data.bio, "");
  });
});
