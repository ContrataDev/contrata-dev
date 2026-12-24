import { Router } from "express";
import models, { sequelize } from "../../models/index.js";
import { route, fail, notify, safeUrl, upload } from "./helpers.js";

const router = Router({ mergeParams: true });
const { Project, Client, JobPosting, Proposal, Developer, User, Task, Submission } = models;
const path = id => "/projeto/" + id + "/quadro";

async function access(req, transaction) {
  const project = await Project.findByPk(req.params.id, {
    attributes: ["id","title","status","deadline","clientId"], transaction, lock: !!transaction,
  });
  if (!project || !["in_progress","completed"].includes(project.status)) return null;
  const client = await Client.findByPk(project.clientId, { attributes: ["userId"], transaction });
  const team = await Proposal.findAll({
    where: { status: "accepted" }, transaction, order: [["id","ASC"]],
    include: [
      { model: JobPosting, where: { projectId: project.id }, attributes: [] },
      { model: Developer, attributes: ["id","userId"], include: [{ model: User, attributes: ["name"] }] },
    ],
  });
  const owner = client?.userId === req.user.id;
  const me = team.find(p => p.Developer?.userId === req.user.id);
  if (!owner && !me) return null;
  return { project, owner, team, me, client };
}

router.get("/", route(async (req,res) => {
  const board = await access(req);
  if (!board) return fail(res, "Área de trabalho indisponível", 404);
  const tasks = await Task.findAll({
    where: { projectId: board.project.id },
    include: [{ model: Submission, attributes: { exclude: ["data"] } }],
    order: [["due","ASC"], ["id","ASC"], [Submission,"id","DESC"]],
  });
  const chat = board.team.length > 1 ? "/conversa/equipe/" + board.project.id
    : board.team.length ? "/conversa/" + board.team[0].id : null;
  res.render("board", { owner:board.owner, team:board.team, project:board.project, me:board.me,
    tasks, chat, blocked: !!req.query.pendentes, base: path(board.project.id),
    home: board.owner ? "/client/dashboard" : "/develop/dashboard" });
}));

router.get("/arquivo/:file", route(async (req,res) => {
  const board = await access(req);
  if (!board) return res.sendStatus(404);
  const task = await Task.findOne({ where: { projectId: board.project.id },
    include: [{ model: Submission, where: { id: req.params.file } }] });
  const submission = task?.Submissions[0];
  if (!submission?.data) return res.sendStatus(404);
  res.set("Cache-Control", "private, no-store").set("X-Content-Type-Options","nosniff")
    .attachment(submission.filename).type("application/octet-stream").send(submission.data);
}));

router.post("/", upload("file", 5), route(async (req,res) => {
  const b = req.body;
  const action = b.action;
  const result = await sequelize.transaction(async transaction => {
    const board = await access(req, transaction);
    if (!board || board.project.status !== "in_progress") return "Projeto indisponível para alterações.";
    const { project, owner, team, me, client } = board;
    const projectId = project.id;
    const task = b.taskId && await Task.findOne({ where: { id: Number(b.taskId), projectId }, transaction });
    const alert = (id, text) => notify(id, text + " · " + project.title, path(projectId), transaction);
    if (action === "save" && owner) {
      if (b.taskId && !["todo","doing"].includes(task?.status)) return "Não é possível editar esta tarefa.";
      const title = String(b.title || "").trim();
      const member = team.find(p => p.developerId === Number(b.developerId));
      const due = b.due || null;
      if (!title || title.length > 120 || !member) return "Informe o título e o responsável.";
      if (due && (!/^\d{4}-\d\d-\d\d$/.test(due) || !Number.isFinite(Date.parse(due)) ||
          new Date(due).toISOString().slice(0,10) !== due)) return "Prazo inválido.";
      const values = { projectId, title, due, developerId: member.developerId, description: String(b.description || "").trim().slice(0,2000) };
      if (task) await task.update(values, { transaction });
      else await Task.create(values, { transaction });
      await alert(member.Developer.userId, (task ? "Tarefa atualizada: " : "Nova tarefa: ") + title);
      return;
    }
    if (!task) return "Tarefa não encontrada.";
    if (owner && action === "delete" && task.status === "todo") {
      await task.destroy({ transaction });
      return;
    }
    if (owner && task.status === "review" && ["approved","changes"].includes(action)) {
      const delivery = await Submission.findOne({ where: { taskId: task.id, decision: "pending", id: Number(b.submissionId) }, transaction });
      if (!delivery) return "Esta entrega já foi analisada.";
      const feedback = String(b.feedback || "").trim().slice(0,1000);
      if (action === "changes" && !feedback) return "Descreva o ajuste necessário.";
      await delivery.update({ decision: action, feedback }, { transaction });
      await task.update({ status: action === "approved" ? "done" : "doing" }, { transaction });
      const member = team.find(p => p.developerId === task.developerId);
      await alert(member.Developer.userId, (action === "approved" ? "Entrega aprovada: " : "Ajustes solicitados: ") + task.title);
      return;
    }
    if (task.developerId !== me?.developerId) return "Somente o responsável pode iniciar ou entregar esta tarefa.";
    if (action === "start" && task.status === "todo") {
      await task.update({ status: "doing" }, { transaction });
      return;
    }
    if (action !== "submit" || task.status !== "doing") return "A tarefa mudou. Atualize o quadro.";
    const url = safeUrl(b.url);
    const text = String(b.text || "").trim().slice(0,2000);
    if (b.url && !url) return "Link inválido.";
    if (!text && !url && !req.file) return "Inclua uma descrição, um link ou um arquivo.";
    if (req.file && !/\.(pdf|png|jpe?g|webp|txt|zip)$/i.test(req.file.originalname)) return "Formato de arquivo não aceito.";
    await Submission.create({
      taskId: task.id, developerId: task.developerId, text, url,
      filename: req.file?.originalname, data: req.file?.buffer,
    }, { transaction });
    await task.update({ status: "review" }, { transaction });
    await alert(client.userId, "Entrega para revisão: " + task.title);
  });
  if (result) return fail(res, result, 409);
  res.redirect(303, path(req.params.id));
}));

export default router;
