import { Router } from "express";

import userRouter from "./userRouter.js";
import developerRouter from "./developerRouter.js";
import projectRouter from "./projectRouter.js";
import clientRouter from "./clientRouter.js";
import technologyStackRouter from "./technologyStackRouter.js";

import models from "../../models/index.js";

const router = Router();

// A sessão identifica o dono dos perfis, projetos e dados privados.
router.use("/v1/:resource/:id?", async (req, res, next) => {
  try {
    const { resource, id } = req.params;
    const reading = ["GET", "HEAD"].includes(req.method);
    const user = req.user;
    const clientId = user?.get("clientId");
    const developerId = user?.get("developerId");
    const denied = () => res.sendStatus(user ? 403 : 401);
    if (resource === "users") {
      if (req.method === "POST" && !id) return next();
      if (!user || (id && id !== user.id)) return denied();
    }
    if (resource === "projects") {
      if (!reading && !clientId) return denied();
      if (!id && !reading && (Number(req.body.clientId) !== clientId ||
          !["draft","open"].includes(req.body.status || "draft"))) return denied();
      if (id && id !== "my") {
        const project = await models.Project.findByPk(id, { attributes: ["clientId", "status"] });
        if (!project || (project.status === "draft" && project.clientId !== clientId)) return res.sendStatus(404);
        if (!reading && (project.clientId !== clientId || !["open","draft"].includes(project.status) ||
            (req.body.status && req.body.status !== project.status &&
              !(project.status === "draft" && req.body.status === "open")))) return denied();
      }
    }
    if (!reading && ["clients", "developers"].includes(resource)) {
      if (!user || user.role !== (resource === "clients" ? "client" : "developer")) return denied();
      if (id === "me") return next();
      const ownId = resource === "clients" ? clientId : developerId;
      if (!id) req.body = { userId: user.id };
      else if (Number(id) !== ownId) return denied();
    }
    if (!reading && resource === "technologyStacks") {
      if (!developerId) return denied();
      if (id && !await models.TechnologyStack.findOne({ where: { id, developerId } })) return denied();
      req.body.developerId = developerId;
    }
    next();
  } catch (err) { next(err); }
});

router.use("/v1/users", userRouter);
router.use("/v1/developers", developerRouter);
router.use("/v1/projects", projectRouter);
router.use("/v1/clients", clientRouter);
router.use("/v1/technologyStacks", technologyStackRouter);

export default router;
