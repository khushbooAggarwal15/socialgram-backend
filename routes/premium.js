import express from "express";
import {
  confirmPayment,
  createOrder,
  getPlan,
} from "../controllers/premium.js";
import { verifyToken } from "../middleware/auth.js";

const router = express.Router();

router.use(verifyToken);

router.get("/", getPlan);
router.post("/order", createOrder);
router.post("/confirm", confirmPayment);

export default router;
