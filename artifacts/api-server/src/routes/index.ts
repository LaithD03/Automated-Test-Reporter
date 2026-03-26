import { Router, type IRouter } from "express";
import healthRouter from "./health";
import sessionsRouter from "./sessions";
import proxyRouter from "./proxy";

const router: IRouter = Router();

router.use(healthRouter);
router.use(proxyRouter);
router.use(sessionsRouter);

export default router;
