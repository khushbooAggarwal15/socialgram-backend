import mongoose from "mongoose";
import { Server } from "socket.io";
import env from "../config/env.js";
import { readToken } from "./session.js";
import { areFriends } from "./users.js";

let io = null;

/** Lets signed-in users receive events, each in a room named after their id. */
export const startRealtime = (server) => {
  io = new Server(server, { cors: { origin: env.clientUrls } });

  io.use(async (socket, next) => {
    try {
      const session = await readToken(socket.handshake.auth?.token);
      if (!session) throw new Error("Please log in");
      socket.data.userId = session.id;
      next();
    } catch (err) {
      next(err);
    }
  });

  io.on("connection", (socket) => {
    const { userId } = socket.data;
    socket.join(userId);
    socket.on("typing", async (to) => {
      try {
        if (typeof to !== "string" || !mongoose.isObjectIdOrHexString(to)) return;
        if (await areFriends(userId, to)) sendTo(to, "typing", { from: userId });
      } catch (err) {
        console.error(err);
      }
    });
  });
  return io;
};

/** Ends the live connections of one person. */
export const disconnectUser = (userId) =>
  io?.in(userId).disconnectSockets(true);

export const sendTo = (userId, event, data) => io?.to(userId).emit(event, data);
