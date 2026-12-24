import { Router } from "express";
import { Op } from "sequelize";
import models, { sequelize } from "../../models/index.js";
import { route, fail, notify, avatarOf } from "./helpers.js";

const { Project, Developer, Client, User, JobPosting, Proposal, Message, TeamMessage, Notice } = models;
const router = Router();
const time = date => date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const day = date => date.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const person = (model, where) => ({
  model, required: true, attributes: ["id", "userId"], where,
  include: [{ model: User, attributes: ["name"] }],
});

export async function participants(id, userId) {
  const proposal = await Proposal.findByPk(id, {
    include: [person(Developer), { model: JobPosting, include: [{ model: Project, include: [person(Client)] }] }],
  });
  const project = proposal?.JobPosting?.Project;
  if (!project?.Client || !proposal.Developer) return null;
  const other = project.Client.userId === userId ? proposal.Developer
    : proposal.Developer.userId === userId ? project.Client : null;
  return other && { proposal, project, other };
}

async function room(req) {
  const userId = req.user.id;
  if (!req.params.projectId) {
    const pair = await participants(req.params.id, userId);
    if (!pair) return null;
    return {
      project: pair.project, name: pair.other.User.name, recipients: [pair.other.userId],
      writable: ["pending","accepted"].includes(pair.proposal.status),
      model: Message, where: { proposalId: pair.proposal.id }, href: "/conversa/" + pair.proposal.id,
    };
  }
  const project = await Project.findByPk(req.params.projectId, { include: [person(Client)] });
  if (!project) return null;
  const accepted = await Proposal.findAll({
    where: { status: "accepted" },
    include: [person(Developer), { model: JobPosting, where: { projectId: project.id } }],
  });
  const members = [project.Client, ...accepted.map(p => p.Developer)];
  if (accepted.length < 2 || !members.some(m => m.userId === userId)) return null;
  return {
    project, name: project.title, members: members.map(m => m.User.name),
    recipients: members.map(m => m.userId).filter(id => id !== userId),
    writable: true, model: TeamMessage, where: { projectId: project.id }, href: "/conversa/equipe/" + project.id,
  };
}

// Carrega apenas a última mensagem de cada conversa para a lista lateral.
async function previews(model, key, ids) {
  if (!ids.length) return {};
  const latest = await model.findAll({
    attributes: [[sequelize.fn("MAX", sequelize.col("id")), "latest"]],
    where: { [key]: ids }, group: [key], raw: true,
  });
  const rows = await model.findAll({ where: { id: latest.map(m => m.latest) } });
  return Object.fromEntries(rows.map(row => [row[key], row]));
}

async function inbox(user) {
  const client = user.role === "client";
  const mine = { userId: user.id };
  const proposals = await Proposal.findAll({
    include: [person(Developer, client ? undefined : mine), {
      model: JobPosting, required: true, include: [{
        model: Project, required: true, include: [person(Client, client ? mine : undefined)],
      }],
    }],
  });
  const ids = proposals.filter(p => p.status === "accepted").map(p => p.JobPosting.projectId);
  const accepted = ids.length ? await Proposal.findAll({
    attributes: ["id"], where: { status: "accepted" },
    include: [{ model: JobPosting, attributes: ["projectId"], where: { projectId: ids } }],
  }) : [];
  const sizes = new Map();
  for (const { JobPosting: job } of accepted) sizes.set(job.projectId, (sizes.get(job.projectId) || 0) + 1);
  const teams = [...sizes.keys()].filter(id => sizes.get(id) > 1);
  const peers = proposals.map(p => client ? p.Developer : p.JobPosting.Project.Client);
  const photos = await (client ? Developer : Client).findAll({
    attributes: ["id","avatar","avatarMime"], where: { id: peers.map(p => p.id) },
  });
  const avatars = new Map(photos.map(p => [p.id, avatarOf(p)]));
  const [direct, groups, notices] = await Promise.all([
    previews(Message, "proposalId", proposals.map(p => p.id)),
    previews(TeamMessage, "projectId", teams),
    Notice.findAll({ where: { userId: user.id, seen: false, href: { [Op.like]: "/conversa/%" } }, attributes: ["href"] }),
  ]);
  const unread = new Map();
  for (const n of notices) unread.set(n.href, (unread.get(n.href) || 0) + 1);
  const items = new Map();
  function add(href, name, subtitle, message, fallback, avatar, team = false) {
    const date = message?.createdAt || fallback;
    items.set(href, {
      href, name, subtitle, team, avatar, unread: unread.get(href), date,
      preview: message ? (message.senderId === user.id ? "Você: " : "") + message.text.slice(0, 100) : "",
      stamp: day(date) === day(new Date()) ? time(date) : day(date).slice(0,5),
    });
  }
  proposals.forEach((p, index) => {
    const project = p.JobPosting.Project;
    if (teams.includes(project.id) && p.status === "accepted") {
      add("/conversa/equipe/" + project.id, project.title, "Equipe · " + (sizes.get(project.id) + 1) + " pessoas",
        groups[project.id], project.updatedAt, null, true);
    }
    const peer = peers[index];
    add("/conversa/" + p.id, peer.User.name, project.title, direct[p.id], p.updatedAt, avatars.get(peer.id));
  });
  return [...items.values()].sort((a,b) => b.date - a.date);
}

const paths = ["/conversa/:id", "/conversa/equipe/:projectId"];
router.get(["/central/conversas", ...paths], route(async (req, res) => {
  const active = req.params.id || req.params.projectId ? await room(req) : null;
  if (!active && req.path !== "/central/conversas") return fail(res, "Conversa indisponível", 404);
  const messages = [];
  res.set("Cache-Control", "private, no-store");
  if (active) {
    const rows = await active.model.findAll({
      where: { ...active.where, id: { [Op.gt]: Number(req.query.after) || 0 } },
      include: active.members ? [{ model: User, attributes: ["name"] }] : [],
      order: [["id", "ASC"]],
    });
    for (const m of rows) messages.push({
      id: m.id, mine: m.senderId === req.user.id, author: m.User?.name, text: m.text,
      time: time(m.createdAt), day: day(m.createdAt),
    });
    if (rows.length || req.query.after === undefined) {
      await Notice.update({ seen: true }, { where: { userId: req.user.id, href: active.href, seen: false } });
    }
    if (req.query.after !== undefined) return res.json(messages);
  }
  const items = await inbox(req.user);
  if (!active && req.query.list === "1") {
    return res.render("contacts", { items, current: items.find(item => item.href === req.query.active) });
  }
  const current = items.find(item => item.href === active?.href);
  res.render("conversations", { items, active, current, messages, embed: !!active && req.query.embed === "1" });
}));

router.post(paths, route(async (req, res) => {
  const active = await room(req);
  if (!active?.writable) return fail(res, "Conversa encerrada", 403);
  const text = String(req.body.text || "").trim();
  if (!text || text.length > 2000) return fail(res, "Confira a mensagem.");
  await sequelize.transaction(async transaction => {
    await active.model.create({ ...active.where, senderId: req.user.id, text }, { transaction });
    for (const userId of active.recipients) {
      await notify(userId, req.user.name + " enviou uma mensagem " + (active.members ? "no grupo " : "sobre ") +
        active.project.title, active.href, transaction);
    }
  });
  if (req.is("application/json")) return res.sendStatus(201);
  res.redirect(303, active.href);
}));

export default router;
