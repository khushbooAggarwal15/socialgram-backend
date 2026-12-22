/* Runs against a temporary database that is dropped afterwards. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
const { default: env } = await import("../config/env.js");
const { default: app } = await import("../app.js");
const { default: User } = await import("../models/User.js");

let server;
let base;
let ann;
let bob;

const call = async (method, url, { token, body } = {}) => {
  const isForm = body instanceof FormData;
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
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
  password: "secret123",
});
const uploadExists = (picturePath) =>
  fs.existsSync(path.join(env.assetsDir, picturePath));

const signUp = async (name) => {
  const body = form(person(name), png());
  const registered = await call("POST", "/auth/register", { body });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.password, undefined);
  assert.ok(uploadExists(registered.data.picturePath));

  const { status, data } = await call("POST", "/auth/login", {
    body: { email: person(name).email, password: "secret123" },
  });
  assert.equal(status, 200);
  assert.equal(data.user.password, undefined);
  return { token: data.token, id: data.user._id, pic: data.user.picturePath };
};

describe("API", () => {
  before(async () => {
    await mongoose.connect(env.mongoUrl, { dbName: `social_test_${Date.now()}` });
    await User.init();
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
      { email: "nobody@example.com", password: "secret123" },
    ];
    for (const body of attempts) {
      assert.equal((await call("POST", "/auth/login", { body })).status, 401);
    }
    const injected = { email: { $ne: null }, password: "secret123" };
    const res = await call("POST", "/auth/login", { body: injected });
    assert.ok([400, 401].includes(res.status));
  });

  test("failed registration leaves no file behind", async () => {
    const count = () => fs.readdirSync(env.uploadsDir).length;
    const start = count();
    const duplicate = form(person("Ann"), png());
    const res = await call("POST", "/auth/register", { body: duplicate });
    assert.equal(res.status, 409);
    const badType = form(person("Cat"), new Blob(["x"], { type: "text/html" }));
    assert.equal(
      (await call("POST", "/auth/register", { body: badType })).status,
      400
    );
    assert.equal(count(), start);
  });

  test("a profile photo is optional", async () => {
    const body = form(person("Dan"));
    const { status, data } = await call("POST", "/auth/register", { body });
    assert.equal(status, 201);
    assert.equal(data.picturePath, "");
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
});
