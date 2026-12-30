import { Router, type IRouter } from "express";
import healthRouter from "./health";
import portfolioRouter from "./portfolio";
import aiRouter from "./ai";
import alertsRouter from "./alerts";

const router: IRouter = Router();

router.use(healthRouter);
router.use(portfolioRouter);
router.use("/ai", aiRouter);
router.use("/alerts", alertsRouter);

export default router;
