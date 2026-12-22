# Socialgram server

The Socialgram API, built with Express and MongoDB. The website is in the
`socialgram-client` repository.

## Setup

1. Start MongoDB.
2. Copy `.env.example` to `.env` and fill in the values. `CLIENT_URL` must be
   the address of the website, or browsers will block its requests.
3. Run `npm install`.

## Commands

| Command        | Purpose                                      |
| -------------- | -------------------------------------------- |
| `npm run dev`  | Start the API and restart it on changes      |
| `npm start`    | Start the API                                |
| `npm run seed` | Add sample users and posts                   |
| `npm test`     | Run the tests on a temporary database        |
