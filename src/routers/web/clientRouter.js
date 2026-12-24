import { Router } from "express";
import models, { sequelize } from "../../models/index.js";

import talentRouter from "./talentRouter.js";
import clientTools from "./clientTools.js";
import { avatarOf, notify } from "./helpers.js";

const router = Router();
router.use(clientTools, talentRouter);

const { Client, User, Project } = models;
const { JobPosting, Proposal, Developer, TechnologyStack } = models;

router.get("/dashboard", async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const client = await Client.findOne({ where: { userId } });
    if (!client) return res.redirect("/client/perfil");
    const projects = await Project.findAll({
      where: { clientId: client.id },
      include: [{ model: JobPosting, attributes: ["id"], include: [
        { model: Proposal, attributes: ["id", "status"] },
      ] }],
      order: [["updatedAt", "DESC"]],
    });
    const recent = await Proposal.findAll({
      where: { status: "pending" }, order: [["createdAt", "DESC"]], limit: 3,
      include: [
        { model: JobPosting, required: true, include: [{ model: Project, required: true, where: { clientId: client.id, status: "open" } }] },
        { model: Developer, attributes: ["id"], include: [{ model: User, attributes: ["name"] }] },
      ],
    });
    const avatar = avatarOf(client);
    res.render("client/dashboard", {
      recent, name: req.user.name || "Contratante", avatar,
      projects: projects.map(row => {
        const p = row.toJSON();
        const proposals = p.JobPostings.flatMap(j => j.Proposals);
        if (p.status === "open" && proposals.some(item => item.status === "accepted")) p.status = "in_progress";
        return { ...p, pending: proposals.filter(item => item.status === "pending").length };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/search", (req, res) => res.redirect("/client/dashboard"));

router.post('/solicitacoes/:id/delete', async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.redirect('/');

    const client = await Client.findOne({ where: { userId } });
    if (!client) return res.redirect('/');

    const projectId = req.params.id;
    const project = await Project.findByPk(projectId);
    if (!project) return res.redirect('/client/dashboard');

    if (project.clientId !== client.id) return res.status(403).send('Forbidden');

    const removed = await Project.destroy({ where: { id: project.id, clientId: client.id, status: ["draft", "open"] } });
    if (!removed) return res.sendStatus(409);
    res.redirect('/client/dashboard');
  } catch (err) {
    next(err);
  }
});

// List developers who applied to a project's job postings (accessible only to project owner)
router.get('/applieds', async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.redirect('/');

    const client = await Client.findOne({ where: { userId } });
    if (!client) return res.redirect('/');

    const projectId = req.query.projectId;
    if (!projectId) return res.redirect('/client/dashboard');

    const project = await Project.findByPk(projectId);
    if (!project) return res.redirect('/client/dashboard');

    if (project.clientId !== client.id) return res.status(403).send('Forbidden');

    // Find all job postings for this project and their proposals with developer info
    const jobPostings = await JobPosting.findAll({
      where: { projectId },
      include: [
        {
          model: Proposal,
          where: { status: 'pending' },
          required: false,
          include: [models.ProposalSample,
            {
              model: Developer,
              include: [
                { model: User, attributes: ['name'] },
                { model: TechnologyStack },
              ],
            },
          ],
        },
      ],
    });

    const devMap = new Map();
    // parse project technologies
    const projectTechs = (project.technologies || '')
      .split(',')
      .map((t) => (t || '').trim().toLowerCase())
      .filter(Boolean);
    for (const jp of jobPostings) {
      const proposals = jp.Proposals || jp.Proposal || [];
      const list = Array.isArray(proposals) ? proposals : [proposals];
      for (const p of list) {
        const dev = p && p.Developer ? p.Developer : null;
        if (!dev) continue;
        const id = dev.id;
          if (!devMap.has(id)) {
          const name = (dev.User && dev.User.name) || dev.name || 'Desenvolvedor';
          const techs = (dev.TechnologyStacks || []).map((t) => t.name).filter(Boolean);
          // calculate compatibility count
          const techSet = new Set(techs.map((x) => (x || '').trim().toLowerCase()));
          const matchCount = projectTechs.reduce((acc, t) => (techSet.has(t) ? acc + 1 : acc), 0);
          // avatar conversion if available
          let avatarUrl = null;
          try {
            const raw = dev.get && dev.get('avatar');
            const mime = dev.get && dev.get('avatarMime') ? dev.get('avatarMime') : 'image/png';
            if (raw && Buffer.isBuffer(raw)) {
              avatarUrl = `data:${mime};base64,${raw.toString('base64')}`;
            } else if (typeof raw === 'string' && (raw.startsWith('data:') || raw.startsWith('/') || raw.startsWith('http'))) {
              avatarUrl = raw;
            }
          } catch (e) {}

          devMap.set(id, { proposal: p, id, name, techs, matchCount, proposalId: p.id, avatar: avatarUrl });
        }
      }
    }

    let devs = Array.from(devMap.values());
    // sort by matchCount desc
    devs.sort((a, b) => (b.matchCount || 0) - (a.matchCount || 0));

    res.render('client/applieds', { devs, project });
  } catch (err) {
    next(err);
  }
});

// Uma única decisão inicia o projeto com todos os candidatos selecionados.
router.post(["/aceitar", "/recusar"], async (req, res, next) => {
  try {
    const { projectId, proposalId } = req.body;
    const accept = req.path === "/aceitar";
    const client = await Client.findOne({ where: { userId: req.user.id } });
    if (!client || !projectId || !proposalId) return res.sendStatus(400);
    const ids = [...new Set([].concat(proposalId).map(Number))];
    if (!ids.length || ids.some(id => !Number.isSafeInteger(id) || id < 1) || (!accept && ids.length !== 1)) {
      return res.sendStatus(400);
    }
    const result = await sequelize.transaction(async transaction => {
      const project = await Project.findByPk(projectId, { transaction, lock: true });
      if (!project || project.clientId !== client.id) return 403;
      if (project.status !== "open") return 409;
      const postings = await JobPosting.findAll({ where: { projectId }, attributes: ["id"], transaction });
      const where = { jobPostingId: postings.map(j => j.id) };
      if (accept && await Proposal.count({ where: { ...where, status: "accepted" }, transaction })) return 409;
      const candidates = await Proposal.findAll({
        where: { ...where, status: "pending", ...(accept ? {} : { id: ids }) },
        include: [{ model: Developer, attributes: ["userId"] }], transaction,
      });
      const chosen = candidates.filter(p => ids.includes(p.id));
      if (chosen.length !== ids.length || new Set(chosen.map(p => p.developerId)).size !== ids.length) return 409;
      await Proposal.update({ status: accept ? "accepted" : "rejected" }, {
        where: { ...where, id: ids, status: "pending" }, transaction,
      });
      if (accept) {
        await Proposal.update({ status: "rejected" }, { where: { ...where, status: "pending" }, transaction });
        await project.update({ status: "in_progress" }, { transaction });
      }
      for (const candidate of candidates) {
        const selected = accept && ids.includes(candidate.id);
        await notify(candidate.Developer.userId,
          (selected ? "Candidatura aceita em " : "Candidatura recusada em ") + project.title,
          "/solicitacao/" + project.id, transaction);
      }
      return 200;
    });
    if (result !== 200) return res.status(result).render("public/error", { message: "Candidatura indisponível" });
    res.redirect(accept ? "/solicitacao/" + projectId : "/client/applieds?projectId=" + projectId);
  } catch (err) { next(err); }
});

router.post("/solicitacoes/:id/concluir", async (req, res, next) => {
  try {
    const client = await Client.findOne({ where: { userId: req.user.id } });
    if (!client) return res.sendStatus(403);
    const project = await Project.findOne({ where: { id: req.params.id, clientId: client.id } });
    if (!project) return res.sendStatus(404);
    const accepted = await Proposal.findAll({
      where: { status: "accepted" },
      include: [{ model: Developer, attributes: ["userId"] }, { model: JobPosting, where: { projectId: project.id } }],
    });
    if (project.status === "in_progress" || (project.status === "open" && accepted.length)) {
      const finished = await sequelize.transaction(async transaction => {
        await Project.findByPk(project.id, { transaction, lock: true });
        const pending = await models.Task.count({ where: { projectId: project.id, status: ["todo","doing","review"] }, transaction });
        if (pending) return false;
        const [changed] = await Project.update({ status: "completed" }, { where: { id: project.id, status: project.status }, transaction });
        if (changed) for (const member of accepted) await notify(member.Developer.userId,
          "Projeto concluído. Avalie o contratante de " + project.title, "/solicitacao/" + project.id, transaction);
        return true;
      });
      if (!finished) return res.redirect("/projeto/" + project.id + "/quadro?pendentes=1");
    }
    res.redirect("/client/dashboard");
  } catch (err) { next(err); }
});

export default router;
