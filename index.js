import mongoose from "mongoose";
import app from "./app.js";
import env from "./config/env.js";

try {
  await mongoose.connect(env.mongoUrl);
} catch (err) {
  console.error(`Could not connect to MongoDB: ${err.message}`);
  process.exit(1);
}

const server = app.listen(env.port, () =>
  console.log(`Server Port: ${env.port}`)
);
server.on("error", (err) => {
  console.error(`Could not start the server: ${err.message}`);
  process.exit(1);
});
