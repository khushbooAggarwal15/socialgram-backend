# Socialgram server

The Socialgram API, built with Express and MongoDB. The website is in
[Socialgram-frontend](https://github.com/khushbooAggarwal15/Socialgram-frontend).

## Setup

1. Start MongoDB.
2. Copy `.env.example` to `.env` and fill in the values. `CLIENT_URL` must be
   the address of the website, or browsers will block its requests.
3. Set the `SMTP_*` values so sign-up codes can be emailed. For Gmail, use an
   [App Password](https://myaccount.google.com/apppasswords). Without them,
   codes are printed in the terminal (development only).
4. Premium says "Coming soon" until `PAYMENTS_ENABLED=true`. To take payments,
   also set the `RAZORPAY_*` keys. Without them, set
   `PAYMENTS_TEST_MODE=true` to try the plan without paying (never in public).
5. Behind a proxy such as nginx or Render, set `TRUST_PROXY=1`.
6. Run `npm install`.
7. For a database from before comments had their own collection, run
   `npm run move-comments` once. Older comments are hidden until then.

## Commands

| Command        | Purpose                                      |
| -------------- | -------------------------------------------- |
| `npm run dev`  | Start the API and restart it on changes      |
| `npm start`    | Start the API                                |
| `npm run seed` | Add sample users and posts                   |
| `npm run move-comments` | Move comments out of older posts   |
| `npm test`     | Run the tests on a temporary database        |
