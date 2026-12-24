import { Router } from "express";
import chatRouter, { participants } from "./chatRouter.js";
import models, { sequelize } from "../../models/index.js";
import { route, fail, notify, reviewsFor, avatarOf, safeUrl } from "./helpers.js";

const { Project, Developer, Client, User, JobPosting, Proposal, Review, Notice, Attachment } = models;
const router = Router();

export const employer = route(async (req, res) => {
  const owner = !req.params.id;
  const client = await Client.findOne({
    where: owner ? { userId: req.user.id } : { id: req.params.id },
    include: [{ model: User, attributes: ["name", "createdAt", "location", "bio", "preferences", ...(owner ? ["email"] : [])] }],
  });
  if (!client) return fail(res, "Perfil não encontrado", 404);
  const user = client.User;
  const preferences = user.preferences || {};
  const projects = await Project.findAll({
    where: { clientId: client.id, status: ["open", "in_progress", "completed"] },
    order: [["updatedAt", "DESC"]], attributes: ["id", "title", "status"],
  });
  const cover = await models.Cover.findOne({ where: { userId: client.userId }, attributes: ["id"] });
  res.render("client/perfil", { cover,
    owner, employer: client, user, projects, preferences, avatar: avatarOf(client),
    website: safeUrl(preferences.website), linkedin: safeUrl(preferences.linkedin),
    reviews: await reviewsFor(client.userId),
  });
});

router.get("/contratante/:id", employer);
router.use(["/central", "/conversa", "/avaliar", "/anexo"], (req, res, next) => {
  if (!req.user) return res.redirect("/auth");
  res.locals.home = req.user.role === "client" ? "/client/dashboard" : "/develop/dashboard";
  next();
});

router.get("/central/avisos", route(async (req, res) => {
  const where = { userId: req.user.id };
  if (req.query.count) return res.json({ count: await Notice.count({ where: { ...where, seen: false } }) });
  const notices = await Notice.findAll({ where, order: [["id", "DESC"]], limit: 100 });
  res.render("notices", { notices });
}));
router.post("/central/lidas", route(async (req, res) => {
  await Notice.update({ seen: true }, { where: { userId: req.user.id } });
  res.redirect("/central/avisos");
}));

router.get("/anexo/:id", route(async (req, res) => {
  const attachment = await Attachment.findByPk(req.params.id);
  const project = attachment && await Project.findByPk(attachment.projectId, { include: [{ model: Client, attributes: ["userId"] }] });
  if (!project || (project.Client.userId !== req.user.id && !(req.user.role === "developer" && project.status === "open"))) {
    const participant = project && await Proposal.findOne({
      where: { status: "accepted" },
      include: [{ model: JobPosting, where: { projectId: project.id } }, { model: Developer, where: { userId: req.user.id } }],
    });
    if (!participant) return fail(res, "Arquivo indisponível", 404);
  }
  res.set("X-Content-Type-Options", "nosniff").set("Cache-Control", "private, no-store");
  res.attachment(attachment.filename).type("application/octet-stream").send(attachment.data);
}));

router.use(chatRouter);

router.post("/avaliar/:id", route(async (req, res) => {
  const pair = await participants(req.params.id, req.user.id);
  if (pair?.proposal.status !== "accepted" || pair.project.status !== "completed") return fail(res, "Avaliação indisponível", 403);
  const stars = Number(req.body.stars);
  const comment = String(req.body.comment || "").trim();
  if (![1,2,3,4,5].includes(stars) || comment.length > 500) return fail(res, "Confira a avaliação.");
  const href = "/solicitacao/" + pair.project.id;
  await sequelize.transaction(async transaction => {
    const [, created] = await Review.findOrCreate({
      where: { projectId: pair.project.id, authorId: req.user.id, recipientId: pair.other.userId },
      defaults: { stars, comment }, transaction,
    });
    if (created) await notify(pair.other.userId, "Você recebeu uma avaliação em " + pair.project.title, href, transaction);
  });
  res.redirect(href);
}));

export default router;
