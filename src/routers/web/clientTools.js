import { Router } from "express";
import models, { sequelize } from "../../models/index.js";
import { avatarOf, fail, route, safeUrl, upload } from "./helpers.js";
import { employer } from "./activityRouter.js";

const { Client, Project, User, Developer, TechnologyStack, Favorite, Attachment, Payment } = models;
const router = Router();
const owner = req => Client.findOne({ where: { userId: req.user.id } });
const field = (v, n) => String(v || "").trim().slice(0, n);
const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const money = v => /^\d{1,10}(\.\d{1,2})?$/.test(v);

router.get("/perfil", employer);
router.get("/edit-perfil", route(async (req, res) => {
  const client = await owner(req);
  res.render("client/edit-perfil", { employer: client, user: req.user, avatar: avatarOf(client), prefs: req.user.preferences || {} });
}));
router.post("/edit-perfil", upload("avatar", 3), route(async (req, res) => {
  const client = await owner(req);
  const b = req.body;
  const name = field(b.name, 120);
  const website = safeUrl(b.website);
  const linkedin = safeUrl(b.linkedin);
  if (!name || (b.website && !website) || (b.linkedin && (!linkedin || !/(^|\.)linkedin\.com$/i.test(new URL(linkedin).hostname)))) {
    return fail(res, "Confira seu nome e os endereços do site e do LinkedIn.");
  }
  const changes = { companyName: field(b.companyName, 120), budgetRange: field(b.budgetRange, 80) };
  if (req.file) {
    const data = req.file.buffer;
    const mime = data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ? "image/png"
      : data.subarray(0, 3).toString("hex") === "ffd8ff" ? "image/jpeg"
      : data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP" ? "image/webp" : null;
    if (!mime) return fail(res, "Escolha uma imagem PNG, JPG ou WebP.");
    changes.avatar = data;
    changes.avatarMime = mime;
  }
  await sequelize.transaction(async transaction => {
    await client.update(changes, { transaction });
    await req.user.update({
      name, bio: field(b.bio, 1200), location: field(b.location, 150),
      preferences: { ...req.user.preferences, website, linkedin, phone: field(b.phone, 30),
        kind: ["Pessoa física", "Empresa", "Startup"].includes(b.kind) ? b.kind : "Pessoa física" },
    }, { transaction });
  });
  res.redirect("/client/perfil");
}));

router.get("/favoritos", route(async (req, res) => {
  const favorites = await Favorite.findAll({
    where: { userId: req.user.id }, order: [["id", "DESC"]],
    include: [{ model: Developer, include: [{ model: User, attributes: ["name"] }, TechnologyStack] }],
  });
  res.render("client/favorites", { favorites, avatarOf });
}));
router.post("/favoritos/:id", route(async (req, res) => {
  const dev = await Developer.findByPk(req.params.id, { attributes: ["id"] });
  if (!dev) return fail(res, "Desenvolvedor não encontrado", 404);
  const where = { userId: req.user.id, developerId: dev.id };
  if (req.body.remove) await Favorite.destroy({ where });
  else await Favorite.findOrCreate({ where });
  res.redirect(req.body.list ? "/client/favoritos" : "/developer/" + dev.id);
}));

async function projectFor(req) {
  const client = await owner(req);
  return Project.findOne({ where: { id: req.params.id, clientId: client.id } });
}
router.get(["/create", "/solicitacoes/:id/editar"], route(async (req, res) => {
  const project = req.params.id ? await projectFor(req) : null;
  if (req.params.id && !["open", "draft"].includes(project?.status)) return fail(res, "Projeto indisponível", 404);
  const files = project ? await Attachment.findAll({ where: { projectId: project.id }, attributes: ["id", "filename"] }) : [];
  res.render("client/create", { project, files });
}));

router.post(["/solicitacoes", "/solicitacoes/:id/editar"], upload("attachment", 5), route(async (req, res) => {
  const client = await owner(req);
  const b = req.body;
  const draft = b.action === "draft";
  const title = field(b.titulo, 75);
  const description = field(b.descricao, 3000);
  if (!title || (!description && !draft) || (b.budget && !money(b.budget)) || (b.deadline && !validDate(b.deadline))) {
    return fail(res, "Confira o título, a descrição, o orçamento e o prazo.");
  }
  if (req.file && !/\.(pdf|png|jpe?g|webp|txt)$/i.test(req.file.originalname)) return fail(res, "Formato de anexo não aceito.");
  const values = {
    title, description, clientId: client.id, status: draft ? "draft" : "open",
    budget: b.budget || null, deadline: b.deadline || null,
    technologies: [...new Set(field(b.tecnologias, 500).split(",").map(t => t.trim()).filter(Boolean))].join(","),
  };
  const saved = await sequelize.transaction(async transaction => {
    let project;
    if (req.params.id) {
      project = await Project.findOne({ where: { id: req.params.id, clientId: client.id }, lock: true, transaction });
      if (!project || !["draft", "open"].includes(project.status) || (draft && project.status !== "draft")) return false;
      await project.update(values, { transaction });
      if (b.remove) await Attachment.destroy({ where: { projectId: project.id, id: [].concat(b.remove).map(Number) }, transaction });
    } else project = await Project.create(values, { transaction });
    if (req.file) await Attachment.create({ projectId: project.id, filename: req.file.originalname, data: req.file.buffer }, { transaction });
    return true;
  });
  if (!saved) return fail(res, "Este projeto não pode mais ser editado.", 409);
  res.redirect("/client/dashboard");
}));

router.get("/financeiro", route(async (req, res) => {
  const client = await owner(req);
  const projects = await Project.findAll({ where: { clientId: client.id, status: ["in_progress", "completed"] } });
  const payments = await Payment.findAll({ where: { userId: req.user.id }, include: [Project], order: [["paidOn","DESC"],["id","DESC"]] });
  res.render("client/finance", { projects, payments });
}));
router.post("/financeiro", route(async (req, res) => {
  const { amount, paidOn, note, projectId } = req.body;
  const client = await owner(req);
  const project = await Project.findOne({ where: { id: Number(projectId), clientId: client.id, status: ["in_progress", "completed"] } });
  if (!project || !money(amount) || Number(amount) <= 0 || !validDate(paidOn) || paidOn > new Date().toISOString().slice(0,10)) {
    return fail(res, "Confira o projeto, a data e o valor pago.");
  }
  await Payment.create({ projectId: project.id, userId: req.user.id, amount, paidOn, note: field(note, 150) });
  res.redirect("/client/financeiro");
}));
router.post("/financeiro/:id/remover", route(async (req, res) => {
  await Payment.destroy({ where: { id: req.params.id, userId: req.user.id } });
  res.redirect("/client/financeiro");
}));

export default router;
