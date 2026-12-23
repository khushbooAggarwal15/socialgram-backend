/* Runs against a temporary database that is dropped afterwards. */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";
import sharp from "sharp";
import { io as connect } from "socket.io-client";

process.env.NODE_ENV = "test";
process.env.TRUST_PROXY = "1"; // lets a test choose its address
const { default: env } = await import("../config/env.js");
const { default: app } = await import("../app.js");
const { default: EmailVerification } = await import(
  "../models/EmailVerification.js"
);
const { default: Comment } = await import("../models/Comment.js");
const { default: Post } = await import("../models/Post.js");
const { moveComments } = await import("../scripts/moveComments.js");
const { default: Story } = await import("../models/Story.js");
const { razorpay } = await import("../utils/razorpay.js");
const { startRealtime } = await import("../utils/realtime.js");
const { removeExpiredStories } = await import("../utils/storyCleanup.js");
const { mailer } = await import("../utils/mailer.js");
const { default: User } = await import("../models/User.js");

// Collects emails instead of sending them.
const outbox = [];
mailer.send = async (mail) => outbox.push(mail);
const lastCode = () => outbox.at(-1).text.match(/\d{6}/)[0];

let server;
let io;
let base;
let ann;
let bob;

const call = async (method, url, { token, verification, body, ip } = {}) => {
  const isForm = body instanceof FormData;
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(ip && { "X-Forwarded-For": ip }),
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
const image = await sharp({
  create: { width: 8, height: 8, channels: 3, background: "red" },
})
  .png()
  .toBuffer();
const png = () => new Blob([image], { type: "image/png" });
const person = (firstName) => ({
  firstName,
  lastName: "Tester",
  email: `${firstName}@Example.com`,
  password: "Secret123!",
});
const uploadExists = (picturePath) =>
  fs.existsSync(path.join(env.assetsDir, picturePath));

const requestIds = {};
const askCode = async (path, email, ip) => {
  const res = await call("POST", `/auth/${path}`, { body: { email }, ip });
  if (res.data.requestId) requestIds[email.toLowerCase()] = res.data.requestId;
  return res;
};
const sendCode = (email, ip) => askCode("send-code", email, ip);
const verifyCode = (email, code, requestId = requestIds[email.toLowerCase()]) =>
  call("POST", "/auth/verify-code", { body: { requestId, email, code } });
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
    io = startRealtime(server);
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
    io?.close();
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
    const verification = await verify("Cat");
    const fakes = [
      new Blob(["x"], { type: "text/html" }),
      new Blob(["<script></script>"], { type: "image/png" }),
    ];
    for (const fake of fakes) {
      const body = form(person("Cat"), fake);
      const refused = await call("POST", "/auth/register", { verification, body });
      assert.equal(refused.status, 400);
    }
    // The picture is fine here, but the name is not.
    const body = form({ ...person("Cat"), firstName: " " }, png());
    const invalid = await call("POST", "/auth/register", { verification, body });
    assert.equal(invalid.status, 400);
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
    // Strangers cannot tell that this account exists; its owner is told.
    const taken = await sendCode("ANN@example.com");
    const free = await sendCode("nobody2@example.com");
    assert.equal(taken.status, 200);
    assert.deepEqual(Object.keys(taken.data), Object.keys(free.data));
    assert.match(outbox.at(-2).subject, /already have/);
    assert.equal((await verifyCode("ann@example.com", "123456")).status, 400);
  });

  test("weak passwords are refused", async () => {
    const weak = ["Ab1!", "secret123!", "SECRET123!", "Secretabc!", "Secret1234"];
    const verification = await verify("Ivy");
    for (const password of weak) {
      const body = form({ ...person("Ivy"), password });
      const res = await call("POST", "/auth/register", { verification, body });
      assert.equal(res.status, 400, password);
    }
  });

  test("codes are limited, expire and work once", async () => {
    const email = "gus@example.com";
    const change = (fields) =>
      EmailVerification.updateOne(
        { requestId: requestIds[email] },
        { $set: fields }
      );
    // Moves everything sent so far into the past.
    const wait = async (ms) => {
      for (const { _id, createdAt } of await EmailVerification.find({ email })) {
        const fields = { createdAt: createdAt - ms, slot: String(_id) };
        await EmailVerification.updateOne({ _id }, { $set: fields });
      }
    };
    const wrong = () => (lastCode() === "000000" ? "111111" : "000000");

    assert.equal((await sendCode(email)).status, 200);
    assert.equal((await sendCode(email)).status, 429, "resend too soon");
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await verifyCode(email, wrong())).status, 400);
    }
    assert.equal((await verifyCode(email, lastCode())).status, 400, "locked");

    await wait(61000);
    assert.equal((await sendCode(email)).status, 200);
    await change({ codeExpiresAt: Date.now() - 1 });
    assert.equal((await verifyCode(email, lastCode())).status, 400, "expired");

    await wait(61000);
    assert.equal((await sendCode(email)).status, 200);
    assert.equal((await verifyCode(email, lastCode())).status, 200);
    assert.equal((await verifyCode(email, lastCode())).status, 400, "reused");

    for (let i = 4; i <= 5; i += 1) {
      await wait(61000);
      assert.equal((await sendCode(email)).status, 200);
    }
    await wait(61000);
    assert.equal((await sendCode(email)).status, 429, "hourly limit");
    assert.equal((await sendCode(email, "10.0.0.1")).status, 200, "elsewhere");
  });

  test("simultaneous requests send one code", async () => {
    const sent = outbox.length;
    const all = await Promise.all(
      [1, 2, 3].map(() => sendCode("ida@example.com", "10.0.0.2"))
    );
    assert.equal(all.filter(({ status }) => status === 200).length, 1);
    assert.equal(outbox.length, sent + 1);
  });

  test("a stranger cannot use up somebody else's code", async () => {
    const email = "jon@example.com";
    const own = (await sendCode(email, "10.0.0.3")).data.requestId;
    const code = lastCode();
    const wrong = code === "000000" ? "111111" : "000000";
    const other = (await sendCode(email, "10.0.0.4")).data.requestId;
    for (const id of [other, "made-up"]) {
      for (let i = 0; i < 5; i += 1) {
        assert.equal((await verifyCode(email, wrong, id)).status, 400);
      }
    }
    assert.equal((await verifyCode(email, code, other)).status, 400);
    assert.equal((await verifyCode(email, code, own)).status, 200);
  });

  test("guessing passwords is limited, without locking the owner out", async () => {
    const logIn = (password, ip) =>
      call("POST", "/auth/login", {
        ip,
        body: { email: "bob@example.com", password },
      });
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await logIn("wrong", "10.0.0.5")).status, 401);
    }
    assert.equal((await logIn("Secret123!", "10.0.0.5")).status, 429);
    assert.equal((await logIn("Secret123!", "10.0.0.6")).status, 200);
  });

  test("broken uploads do not stop the server", async () => {
    const part = (name) =>
      `--x\r\nContent-Disposition: form-data; name="${name}"; filename="a.png"\r\nContent-Type: image/png\r\n\r\nabc`;
    const bodies = [part("picture"), `${part("evil")}\r\n--x\r\n\r\n\r\n--x--\r\n`];
    for (const body of bodies) {
      const res = await fetch(`${base}/posts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ann.token}`,
          "Content-Type": "multipart/form-data; boundary=x",
        },
        body,
      });
      assert.ok(res.status >= 400);
    }
    assert.equal((await call("GET", "/posts", ann)).status, 200);
  });

  test("pictures lose their hidden details", async () => {
    const photo = await sharp(image)
      .jpeg()
      .withExif({ IFD0: { Copyright: "secret-place" } })
      .toBuffer();
    assert.ok(photo.includes("secret-place"));
    const picture = new Blob([photo], { type: "image/jpeg" });
    const { data } = await call("POST", "/posts", {
      token: ann.token,
      body: form({}, picture),
    });
    const saved = fs.readFileSync(path.join(env.assetsDir, data.picturePath));
    assert.ok(!saved.includes("secret-place"));
    assert.equal((await sharp(saved).metadata()).format, "jpeg");
    await call("DELETE", `/posts/${data._id}`, ann);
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
    const count = await EmailVerification.countDocuments({
      email: "hal@example.com",
    });
    assert.equal(count, 1, "failed emails are not counted");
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

  test("a friend has to accept the request", async () => {
    const other = String(new mongoose.Types.ObjectId());
    await User.updateOne({ _id: bob.id }, { $set: { friends: [other] } });
    const act = (user, method, target, action) =>
      call(method, `/users/${target.id}/${action}`, user);
    const state = async (user) => (await call("GET", "/users/requests", user)).data;
    const friendsOf = async ({ id }) => [...(await User.findById(id)).friends];

    // Asking is not enough, and nobody can accept their own request.
    const asked = await act(ann, "POST", bob, "request");
    assert.deepEqual(asked.data, { friends: [], sent: [bob.id], received: [] });
    await act(ann, "POST", bob, "request");
    const { received } = await state(bob);
    assert.deepEqual(received.map((user) => user._id), [ann.id]);
    assert.equal(received[0].email, undefined);
    assert.equal((await act(ann, "POST", bob, "accept")).status, 404);
    assert.deepEqual(await friendsOf(bob), [other]);
    const old = `/users/${ann.id}/${bob.id}`;
    assert.equal((await call("PATCH", old, ann)).status, 404, "no instant way");

    // Declining leaves nothing behind.
    await act(bob, "DELETE", ann, "request");
    assert.deepEqual((await state(ann)).sent, []);
    assert.equal((await act(bob, "POST", ann, "accept")).status, 404);

    await act(ann, "POST", bob, "request");
    const accepted = await act(bob, "POST", ann, "accept");
    assert.deepEqual(accepted.data.friends, [other, ann.id]);
    assert.deepEqual(accepted.data.received, []);
    assert.deepEqual(await friendsOf(ann), [bob.id]);

    // Unfriending removes both sides and keeps other friends.
    await act(ann, "DELETE", bob, "friend");
    assert.deepEqual(await friendsOf(ann), []);
    assert.deepEqual(await friendsOf(bob), [other]);

    // When both ask, they become friends.
    await act(ann, "POST", bob, "request");
    await act(bob, "POST", ann, "request");
    assert.deepEqual(await friendsOf(ann), [bob.id]);
    assert.deepEqual((await state(ann)).sent, []);
    await act(ann, "DELETE", bob, "friend");

    assert.equal((await act(ann, "POST", ann, "request")).status, 400);
    const nobody = { id: other };
    assert.equal((await act(ann, "POST", nobody, "request")).status, 404);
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
    const { comment: saved, commentCount } = (await comment("Nice")).data;
    assert.equal(commentCount, 1);
    const page = (query = "") =>
      call("GET", `/posts/${post._id}/comments${query}`, ann);
    assert.deepEqual((await page()).data, { comments: [saved], hasMore: false });
    assert.equal(saved.name, "Bob Tester");
    assert.equal(saved.picturePath, bob.pic);
    assert.equal(saved.isPremium, false);
    assert.equal((await comment("  ")).status, 400);

    for (let i = 1; i <= 18; i += 1) await comment(`Comment ${i}`);
    assert.equal((await comment("Too many")).status, 429);
    await Comment.create([1, 2].map((i) => ({ postId: post._id, text: `Old ${i}` })));
    const latest = (await page()).data;
    assert.equal(latest.comments.length, 20);
    assert.equal(latest.hasMore, true);
    const older = (await page(`?before=${latest.comments[0]._id}`)).data;
    assert.deepEqual(older.comments.map(({ text }) => text), ["Nice"]);
    assert.equal((await page("?before=nope")).status, 400);

    assert.equal((await call("DELETE", `/posts/${post._id}`, bob)).status, 403);
    assert.equal((await call("DELETE", `/posts/${post._id}`, ann)).status, 204);
    assert.equal(uploadExists(post.picturePath), false);
    assert.equal(await Comment.countDocuments({ postId: post._id }), 0);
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
    await call("POST", `/users/${ann.id}/request`, bob);
    await call("POST", `/users/${bob.id}/accept`, ann);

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

    await call("POST", `/users/${zed.id}/request`, bob);
    const later = (await call("GET", "/users/suggestions", bob)).data;
    assert.ok(!later.some((user) => user._id === zed.id), "already asked");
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
    const { comments } = (await call("GET", `/posts/${post._id}/comments`, bob)).data;
    assert.equal(comments[0].name, "Anna Tester");
    assert.equal((await edit(ann, { ...fields, bio: "" })).data.bio, "");
  });

  test("comments inside older posts are moved out, in order", async () => {
    const createdAt = new Date("2024-01-01");
    const comments = [
      "First",
      { userId: bob.id, name: "Bob Tester", text: "Second", createdAt },
      { userId: bob.id, name: "Bob Tester", text: "Third", createdAt },
    ];
    const { insertedId } = await Post.collection.insertOne({
      userId: ann.id,
      firstName: "Anna",
      lastName: "Tester",
      createdAt: new Date("2023-01-01"),
      comments,
    });
    const old = { _id: insertedId };
    const url = `/posts/${ann.id}/posts`;
    const find = async () =>
      (await call("GET", `${url}?before=${"f".repeat(24)}`, bob)).data.posts.find(
        (post) => post._id === String(insertedId)
      );
    assert.equal((await find()).comments, undefined, "too big for a feed");

    assert.equal(await moveComments(), 3);
    // As if it had stopped before the post itself was changed.
    await Post.collection.updateOne(old, { $set: { comments } });
    await moveComments();
    assert.equal(await moveComments(), 0);

    assert.equal((await find()).commentCount, 3);
    const moved = (await call("GET", `/posts/${insertedId}/comments`, bob)).data;
    assert.deepEqual(
      moved.comments.map(({ text, name }) => [text, name]),
      [["First", undefined], ["Second", "Bob Tester"], ["Third", "Bob Tester"]]
    );
    await Post.deleteOne(old);
  });

  const setFriends = (friends) =>
    Promise.all([
      User.updateOne({ _id: ann.id }, { friends: friends ? [bob.id] : [] }),
      User.updateOne({ _id: bob.id }, { friends: friends ? [ann.id] : [] }),
    ]);

  test("stories are for friends, count viewers and expire", async () => {
    await setFriends(true);
    const share = (picture) =>
      call("POST", "/stories", { token: ann.token, body: form({}, picture) });
    assert.equal((await share()).status, 400);
    const { status, data: story } = await share(png());
    assert.equal(status, 201);

    // The picture needs a signed link, and is not in the public folder.
    const file = path.join(env.storiesDir, path.basename((await Story.findById(story._id)).picturePath));
    assert.ok(fs.existsSync(file));
    assert.equal(story.picturePath, undefined);
    const open = async (url) => (await fetch(base + url)).status;
    const picture = await fetch(base + story.pictureUrl);
    assert.equal(picture.status, 200);
    assert.equal(picture.headers.get("content-type"), "image/png");
    assert.equal(await open(`/stories/${story._id}/picture`), 403);
    assert.equal(await open(story.pictureUrl.replace("expires=1", "expires=2")), 403);
    assert.equal(await open(`${story.pictureUrl.slice(0, -4)}0000`), 403);
    assert.equal(await open(`/assets/stories/${path.basename(file)}`), 404);

    const seenByBob = async () => (await call("GET", "/stories", bob)).data;
    assert.equal((await seenByBob())[0].stories[0].isSeen, false);
    const view = () => call("POST", `/stories/${story._id}/view`, bob);
    assert.equal((await view()).status, 204);
    assert.equal((await view()).status, 204);
    const [group] = await seenByBob();
    assert.equal(group.stories[0].isSeen, true);
    assert.equal(group.stories[0].viewers, undefined);
    assert.equal(group.stories[0].viewCount, undefined);
    assert.equal((await call("GET", "/stories", ann)).data[0].stories[0].viewCount, 1);

    const viewers = `/stories/${story._id}/viewers`;
    assert.equal((await call("GET", viewers, bob)).status, 403);
    assert.equal((await call("GET", viewers, ann)).data[0].firstName, "Bob");
    assert.equal((await call("DELETE", `/stories/${story._id}`, bob)).status, 403);

    await setFriends(false);
    assert.equal((await seenByBob()).length, 0);
    assert.equal((await view()).status, 403);

    await Story.updateOne({ _id: story._id }, { expiresAt: Date.now() - 1 });
    assert.equal((await call("GET", "/stories", ann)).data.length, 0);
    assert.equal(await open(story.pictureUrl), 404);
    await removeExpiredStories();
    assert.equal(fs.existsSync(file), false);
  });

  test("friends can chat in real time", async () => {
    const write = (from, to, text) =>
      call("POST", `/messages/${to.id}`, { token: from.token, body: { text } });
    assert.equal((await write(ann, bob, "Hi")).status, 403, "not friends");
    await setFriends(true);

    const socket = connect(base, { auth: { token: bob.token } });
    const refused = connect(base, { auth: { token: "bad" }, forceNew: true });
    const next = (target, event) =>
      new Promise((resolve) => target.once(event, resolve));
    try {
      await Promise.all([next(socket, "connect"), next(refused, "connect_error")]);
      const received = next(socket, "message");
      assert.equal((await write(ann, bob, " Hi ")).status, 201);
      assert.equal((await received).text, "Hi");
      assert.equal((await write(ann, bob, "  ")).status, 400);

      const list = (user) => call("GET", "/messages", user);
      const [chat] = (await list(bob)).data;
      assert.equal(chat.unreadCount, 1);
      assert.equal(chat.user._id, ann.id);
      assert.equal(chat.user.email, undefined);
      assert.equal((await list(ann)).data[0].unreadCount, 0);

      const read = next(socket, "read");
      await call("POST", `/messages/${ann.id}/read`, bob);
      assert.equal((await read).reader, bob.id);
      assert.equal((await list(bob)).data[0].unreadCount, 0);
    } finally {
      socket.close();
      refused.close();
    }

    for (let i = 0; i < 30; i += 1) await write(bob, ann, `Message ${i}`);
    const page = (query = "") => call("GET", `/messages/${bob.id}${query}`, ann);
    const latest = (await page()).data;
    assert.equal(latest.messages.length, 30);
    assert.equal(latest.messages.at(-1).text, "Message 29");
    const older = (await page(`?before=${latest.messages[0]._id}`)).data;
    assert.deepEqual(older.messages.map(({ text }) => text), ["Hi"]);
    assert.equal(older.hasMore, false);
  });

  test("Premium needs a confirmed payment and shows a badge", async () => {
    const saved = [
      env.razorpay,
      env.paymentsTestMode,
      razorpay.request,
      env.paymentsEnabled,
    ];
    const post = (path, body) =>
      call("POST", `/premium${path}`, { token: ann.token, body });
    try {
      env.paymentsEnabled = false;
      env.razorpay = null;
      env.paymentsTestMode = true;
      const plan = (await call("GET", "/premium", ann)).data;
      assert.equal(plan.mode, "off", "coming soon");
      assert.equal((await post("/order", {})).status, 503);

      env.paymentsEnabled = true;
      env.paymentsTestMode = false;
      assert.equal((await post("/order", {})).status, 503);

      env.razorpay = { keyId: "key", keySecret: "secret" };
      let status = "failed";
      razorpay.request = async (path, body) => {
        if (path === "/orders") return { id: "order_1" };
        if (path.endsWith("/capture")) status = "captured";
        return { status, amount: body?.amount ?? env.premium.price * 100 };
      };
      const { data: order } = await post("/order", {});
      assert.equal(order.amount, env.premium.price * 100);
      const signature = crypto
        .createHmac("sha256", "secret")
        .update("order_1|pay_1")
        .digest("hex");
      const paid = { orderId: "order_1", paymentId: "pay_1", signature };
      const forged = { ...paid, signature: "00" };
      assert.equal((await post("/confirm", forged)).status, 400);
      assert.equal((await post("/confirm", paid)).status, 400, "payment failed");
      const stolen = { token: bob.token, body: paid };
      assert.equal((await call("POST", "/premium/confirm", stolen)).status, 404);

      status = "authorized";
      const first = await post("/confirm", paid);
      assert.equal(first.data.isPremium, true);
      const again = await post("/confirm", paid);
      assert.equal(again.data.premiumUntil, first.data.premiumUntil);

      const seen = (await call("GET", `/users/${ann.id}`, bob)).data;
      assert.equal(seen.isPremium, true);
      assert.equal(seen.premiumUntil, undefined);
      const feed = (await call("GET", "/posts", bob)).data.posts;
      assert.equal(feed.find((p) => p.userId === ann.id).isPremium, true);

      await User.updateOne({ _id: ann.id }, { premiumUntil: Date.now() - 1 });
      const later = (await call("GET", `/users/${ann.id}`, bob)).data;
      assert.equal(later.isPremium, false, "the badge ends with the plan");
    } finally {
      [
        env.razorpay,
        env.paymentsTestMode,
        razorpay.request,
        env.paymentsEnabled,
      ] = saved;
    }
  });

  test("a forgotten password can be reset with an emailed code", async () => {
    const email = "gina@example.com";
    await call("POST", "/auth/register", {
      verification: await verify("Gina"),
      body: form(person("Gina")),
    });
    const logIn = (password) =>
      call("POST", "/auth/login", { body: { email, password } });
    const session = (await logIn("Secret123!")).data;
    assert.equal((await call("GET", "/posts", session)).status, 200);
    // The session has to be older than the reset, which counts in seconds.
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const forgot = (address) => askCode("forgot-password", address);
    const reset = (address, password, verification) =>
      call("POST", "/auth/reset-password", {
        verification,
        body: { email: address, password },
      });
    assert.equal((await forgot("nobody@example.com")).status, 200);
    assert.match(outbox.at(-1).subject, /No Socialgram account/);
    assert.equal((await forgot("GINA@example.com")).status, 200);
    assert.match(outbox.at(-1).text, /Reset your password/);
    const { data } = await verifyCode(email, lastCode());
    const token = data.verificationToken;

    assert.equal((await reset(email, "NewSecret1!")).status, 403, "no code");
    assert.equal((await reset("ann@example.com", "NewSecret1!", token)).status, 403);
    assert.equal((await reset(email, "weak", token)).status, 400);
    assert.equal((await reset(email, "NewSecret1!", token)).status, 204);
    assert.equal((await reset(email, "Another12!", token)).status, 403, "used");

    assert.equal((await logIn("Secret123!")).status, 401);
    assert.equal((await call("GET", "/posts", session)).status, 401, "ended");
    const fresh = await logIn("NewSecret1!");
    assert.equal(fresh.status, 200);
    assert.equal(fresh.data.user.passwordChangedAt, undefined);
    assert.equal((await call("GET", "/posts", fresh.data)).status, 200);
  });
});
