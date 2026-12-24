import { Router } from "express";
import models, { sequelize } from "../../models/index.js";
import techIconMap from "../../utils/techIconMap.js";

import { developerProfile, saveDeveloper } from "./profiles.js";
import { notify } from "./helpers.js";
const router = Router();

const { Developer, User, TechnologyStack, PortfolioItem, Certification, Project, JobPosting, Proposal } =
  models;

import { Op } from 'sequelize';

router.get("/dashboard", async (req, res, next) => {
  try {
    const developer = await Developer.findOne({
      where: { userId: req.user.id },
      attributes: ["id", "avatar", "avatarMime"],
    });
    const rows = await Project.findAll({
      where: { status: { [Op.in]: ["open", "in_progress", "completed"] } },
      order: [["createdAt", "DESC"]],
      include: [
        { model: models.Client, attributes: ["companyName"] },
        {
          model: JobPosting, attributes: ["id"], required: false,
          include: [{
            model: Proposal, attributes: ["status"], required: true,
            where: { developerId: developer?.id ?? -1 },
          }],
        },
      ],
    });
    const completed = [];
    const working = [];
    const projects = [];
    for (const row of rows) {
      const project = row.toJSON();
      const statuses = project.JobPostings.flatMap(job => job.Proposals.map(p => p.status));
      if (statuses.includes("accepted")) (project.status === "completed" ? completed : working).push(project);
      else if (project.status === "open" && (!statuses.length || statuses.includes("pending"))) {
        projects.push({ ...project, pending: statuses.includes("pending") });
      }
    }
    const invitations = developer ? await models.Invitation.findAll({
      where: { developerId: developer.id, status: "pending" },
      include: [{ model: Project, where: { status: "open" } }],
    }) : [];
    res.render("develop/dashboard", { invitations,
      projects, working, completed, name: req.user.name || "Desenvolvedor",
      avatar: developer?.avatar?.length
        ? `data:${developer.avatarMime || "image/png"};base64,${developer.avatar.toString("base64")}`
        : null,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/edit-perfil", async (req, res, next) => {
  try {
    const userId = req.user?.id;
    // ensure a Developer row exists for the logged in user so the edit page always has an id
    let developer = await Developer.findOne({
      where: { userId },
      include: [
        { model: User, attributes: ["name", "email", "bio"] },
        { model: TechnologyStack },
        { model: PortfolioItem },
        { model: Certification },
      ],
    });

    if (!developer) {
      // create a minimal developer row so the front-end can save/edit
      developer = await Developer.create({ userId });
      developer = await Developer.findByPk(developer.id, {
        include: [
          { model: User, attributes: ["name", "email", "bio"] },
          { model: TechnologyStack },
          { model: PortfolioItem },
          { model: Certification },
        ],
      });
    }

    // prepare plain object for view; convert avatar blob to data URL if present
    const devObj = developer ? developer.toJSON() : null;
    if (developer && developer.get) {
      const raw = developer.get('avatar');
      const mime = developer.get('avatarMime') || 'image/png';
      try {
        if (raw && Buffer.isBuffer(raw)) {
          devObj.avatar = `data:${mime};base64,${raw.toString('base64')}`;
        } else if (typeof raw === 'string' && (raw.startsWith('data:') || raw.startsWith('/') || raw.startsWith('http')) ) {
          // existing string URL or data URL - pass through
          devObj.avatar = raw;
        }
      } catch (e) {
        // leave avatar unset on error
      }
    }

    res.render("develop/edit-perfil", { developer: devObj, techIconMap });
  } catch (err) {
    next(err);
  }
});

router.get("/perfil", developerProfile);
router.post("/edit-perfil", ...saveDeveloper);

router.post('/convites/:id/recusar', async (req,res,next) => {
  try {
    await models.Invitation.update({ status:"declined" }, {
      where: { id: req.params.id, developerId: req.user.get("developerId"), status:"pending" },
    });
    res.redirect("/develop/dashboard");
  } catch (err) { next(err); }
});

router.post('/apply', async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.redirect('/auth');

    const developer = await Developer.findOne({ where: { userId } });
    if (!developer) return res.redirect('/develop/dashboard');

    const projectId = req.body.projectId || req.query.projectId;
    if (!projectId) return res.redirect('/develop/dashboard');

    const { price, estimatedTime, coverLetter } = req.body;
    if ((price && (!/^\d{1,9}(\.\d{1,2})?$/.test(price) || Number(price) <= 0)) ||
        (estimatedTime && (!/^\d{1,4}$/.test(estimatedTime) || Number(estimatedTime)<1)) ||
        String(coverLetter || "").length > 1500) return res.sendStatus(400);
    const selected = [].concat(req.body.samples || []).map(Number);
    if (selected.length > 5 || selected.some(id => !Number.isSafeInteger(id))) return res.sendStatus(400);
    const samples = await PortfolioItem.findAll({ where: { developerId: developer.id, id:selected } });
    if (selected.length !== samples.length) return res.sendStatus(400);
    await sequelize.transaction(async transaction => {
      const project = await Project.findByPk(projectId, { transaction, lock: true });
      if (!project || project.status !== "open") return;
      const existing = await Proposal.findOne({
        include: [{ model: JobPosting, where: { projectId } }],
        where: { [Op.or]: [{ developerId: developer.id }, { status: "accepted" }] },
        transaction,
      });
      if (existing) return;
      const posting = await JobPosting.create({
        projectId: project.id,
        title: "Candidatura - " + developer.id,
        contractType: "fixed",
        isActive: true,
      }, { transaction });
      const proposal = await Proposal.create({
        jobPostingId: posting.id, developerId: developer.id, status: "pending",
        price: price || null, estimatedTime: estimatedTime || null, coverLetter: String(coverLetter || "").trim(),
      }, { transaction });
      await models.ProposalSample.bulkCreate(samples.map(p => ({
        proposalId: proposal.id, title: p.title, url: p.url,
      })), { transaction });
      await models.Invitation.update({ status: "applied" }, {
        where: { projectId: project.id, developerId: developer.id }, transaction,
      });
      const client = await models.Client.findByPk(project.clientId, { attributes: ["userId"], transaction });
      await notify(client.userId, req.user.name + " se candidatou a " + project.title,
        "/client/applieds?projectId=" + project.id, transaction);
    });
    res.redirect(`/solicitacao/${projectId}`);
  } catch (err) {
    next(err);
  }
});

export default router;
