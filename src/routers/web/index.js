import { Router } from "express";
import authRouter from "./authRouter.js";
import developRouter from "./developRouter.js";
import clientRouter from "./clientRouter.js";
import models from "../../models/index.js";

import { isClient, isDeveloper } from "../../middlewares/authenticator.js";


import profiles, { developerProfile } from "./profiles.js";
import boardRouter from "./boardRouter.js";
import activityRouter from "./activityRouter.js";

const router = Router();
router.use(profiles, activityRouter);
router.use("/projeto/:id/quadro", (req,res,next) => req.user ? next() : res.redirect("/auth"), boardRouter);

router.get("/", (req, res) => {
  res.render("public/index");
});

router.get("/solicitacao/:id", async (req, res, next) => {
  try {
    const project = await models.Project.findByPk(req.params.id, {
      include: [{ model: models.Client, attributes: ["id", "userId", "companyName"] }],
    });

    if (!project) {
      return res.status(404).render("public/error", { message: "Solicitação não encontrada", error: {} });
    }

    const projectObj = project.toJSON();
    const canDelete = !!(req.user && projectObj.Client && projectObj.Client.userId && req.user.id === projectObj.Client.userId);

    if (project.status === "draft" && !canDelete) return res.sendStatus(404);
    // find accepted proposals' developers for this project
    const jobPostings = await models.JobPosting.findAll({ where: { projectId: project.id }, include: [ { model: models.Proposal, where: { status: 'accepted' }, required: false, include: [{ model: models.Developer, include: [{ model: models.User, attributes: ['name'] }, { model: models.TechnologyStack }] }] } ] });

    const acceptedDevs = [];
    for (const jp of jobPostings) {
      const proposals = jp.Proposals || jp.Proposal || [];
      const list = Array.isArray(proposals) ? proposals : [proposals];
      for (const p of list) {
        if (p && p.Developer) {
          const dev = p.Developer;
          const name = (dev.User && dev.User.name) || dev.name || 'Desenvolvedor';
          const techs = (dev.TechnologyStacks || []).map(t => t.name).filter(Boolean);
          // avatar
          let avatar = null;
          try {
            const raw = dev.get && dev.get('avatar');
            const mime = dev.get && dev.get('avatarMime') ? dev.get('avatarMime') : 'image/png';
            if (raw && Buffer.isBuffer(raw)) avatar = `data:${mime};base64,${raw.toString('base64')}`;
            else if (typeof raw === 'string' && (raw.startsWith('data:') || raw.startsWith('/') || raw.startsWith('http'))) avatar = raw;
          } catch(e) {}
          acceptedDevs.push({ userId: dev.userId, proposalId: p.id, id: dev.id, name, techs, avatar });
        }
      }
    }

    const dashboard = req.user?.role === "developer" ? "/develop/dashboard"
      : req.user?.role === "client" ? "/client/dashboard" : null;
    const application = req.user?.get?.("developerId") ? await models.Proposal.findOne({
      where: { developerId: req.user.get("developerId") },
      include: [models.ProposalSample, { model: models.JobPosting, where: { projectId: project.id } }],
    }) : null;
    const files = await models.Attachment.findAll({ where: { projectId: project.id }, attributes: ["filename", "id"] });
    const member = application?.status === "accepted";
    const targets = canDelete ? acceptedDevs : member
      ? [{ proposalId: application.id, userId: project.Client.userId, name: "contratante" }] : [];
    const reviews = targets.length && project.status === "completed"
      ? await models.Review.findAll({ where: { projectId: project.id, authorId: req.user.id } }) : [];
    const portfolio = !application && project.status === "open" && req.user?.get?.("developerId")
      ? await models.PortfolioItem.findAll({ where: { developerId: req.user.get("developerId") } }) : [];
    res.render("public/viewSoli", { portfolio,
      files, member, targets, reviews, project: projectObj, canDelete, dashboard, application, acceptedDevs,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/developer/:id", developerProfile);

router.use("/auth", authRouter);
router.use("/develop", isDeveloper, developRouter);
router.use("/client", isClient, clientRouter);

export default router;
