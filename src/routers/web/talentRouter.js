import { Router } from "express";
import models, { sequelize } from "../../models/index.js";
import { route, fail, avatarOf, notify } from "./helpers.js";

const router = Router();
const { User, Client, Developer, TechnologyStack, Favorite, Invitation, Review, Project, Proposal, JobPosting } = models;
const norm = v => String(v || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();

router.get("/explorar", route(async (req,res) => {
  const client = await Client.findOne({ where: { userId: req.user.id }, attributes: ["id"] });
  const projects = await Project.findAll({ where: { clientId: client.id, status: "open" }, attributes: ["id","title"], order: [["createdAt","DESC"]] });
  const project = projects.find(p => p.id === Number(req.query.project)) || projects[0];
  const filters = req.query;
  const [developers, favorites, ratings, invited, applied] = await Promise.all([
    Developer.findAll({
      attributes: ["id","userId","country","availability","seniority","hourlyRate"],
      include: [{ model: User, attributes: ["name","bio"] }, { model: TechnologyStack, attributes: ["name"] }],
      order: [["id","DESC"]],
    }),
    Favorite.findAll({ where: { userId: req.user.id } }),
    Review.findAll({ attributes: ["recipientId", [sequelize.fn("AVG", sequelize.col("stars")), "average"]], group: ["recipientId"], raw: true }),
    project ? Invitation.findAll({ where: { projectId: project.id } }) : [],
    project ? Proposal.findAll({ include: [{ model: JobPosting, where: { projectId: project.id } }] }) : [],
  ]);
  const saved = new Set(favorites.map(f => f.developerId));
  const scores = new Map(ratings.map(r => [r.recipientId, Number(r.average)]));
  const state = new Map(invited.map(i => [i.developerId, i.status === "declined" ? "Convite recusado" : "Convite enviado"]));
  for (const p of applied) state.set(p.developerId, p.status === "pending" ? "Já se candidatou" : "Candidatura encerrada");
  const words = norm(filters.q).split(/[\s,]+/).filter(Boolean);
  const results = developers.filter(d => {
    if (!d.User || (filters.favorites && !saved.has(d.id))) return false;
    if (filters.level && d.seniority !== filters.level) return false;
    if (filters.availability && d.availability !== filters.availability) return false;
    if (Number(filters.rating) > (scores.get(d.userId) || 0)) return false;
    const haystack = norm([d.User.name, ...d.TechnologyStacks.map(t=>t.name)].join(" "));
    return words.every(w => haystack.includes(w));
  });
  const page = Math.max(1, Math.min(Math.ceil(results.length/18), parseInt(filters.page,10) || 1));
  const rows = results.slice((page-1)*18, page*18);
  const photos = await Developer.findAll({ where: { id: rows.map(d=>d.id) }, attributes: ["id","avatar","avatarMime"] });
  const avatars = new Map(photos.map(d => [d.id, avatarOf(d)]));
  res.render("talent", {
    home: "/client/dashboard", projects, project, filters, rows, page, total: results.length,
    notice: req.flash("invites")[0], avatars, scores, saved, state, pageUrl: n => "?" + new URLSearchParams({ ...filters, page:n }),
  });
}));

router.post("/convidar", route(async (req,res) => {
  const ids = [...new Set([].concat(req.body.developerId || []).map(Number))];
  if (!ids.length || !ids.every(id => Number.isSafeInteger(id) && id > 0)) return fail(res, "Selecione pelo menos uma pessoa.");
  const client = await Client.findOne({ where: { userId: req.user.id } });
  const projectId = Number(req.body.projectId);
  const sent = await sequelize.transaction(async transaction => {
    const project = await Project.findOne({ where: { id: projectId, clientId: client.id, status: "open" }, transaction, lock:true });
    if (!project) return null;
    const developers = await Developer.findAll({ where: { id: ids }, attributes: ["id","userId"], transaction });
    if (developers.length !== ids.length) return null;
    const proposals = await Proposal.findAll({ where: { developerId: ids }, include: [{ model: JobPosting, where: { projectId } }], transaction });
    let count = 0;
    for (const dev of developers) {
      if (proposals.some(p => p.developerId === dev.id)) continue;
      const [, created] = await Invitation.findOrCreate({ where: { projectId, developerId: dev.id }, transaction });
      if (created) {
        await notify(dev.userId, req.user.name + " convidou você para " + project.title, "/solicitacao/" + projectId, transaction);
        count++;
      }
    }
    return count;
  });
  if (sent === null) return fail(res, "Verifique o projeto e os profissionais selecionados.", 409);
  req.flash("invites", sent ? "Convites enviados: " + sent : "Não há novos convites para enviar.");
  res.redirect("/client/explorar?project=" + projectId);
}));

export default router;
