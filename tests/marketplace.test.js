import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import dotenv from "dotenv";

// Usa somente a instância local de desenvolvimento. Não executa sync nem altera contas existentes.
test("Do rascunho às avaliações, com três candidatos e um contratante", async t => {
  const local = dotenv.config({ path: ".env.local", quiet: true }).parsed;
  assert.equal(local?.DB_HOST, "127.0.0.1");
  assert.equal(local.DB_NAME, "contrata_local");
  Object.assign(process.env, local, { NODE_ENV: "test" });
  const { default: app } = await import("../src/app.js");
  const { default: models, sequelize } = await import("../src/models/index.js");
  const title = "Teste " + randomUUID();
  const accounts = [];
  t.after(async () => {
    try {
      for (const { agent, user } of accounts) {
        await agent.post("/auth/logout");
        const client = await models.Client.findOne({ where: { userId: user.id } });
        if (client) {
          const projects = await models.Project.findAll({ where: { clientId: client.id } });
          for (const project of projects) {
            const jobs = await models.JobPosting.findAll({ where: { projectId: project.id } });
            await models.Proposal.destroy({ where: { jobPostingId: jobs.map(job => job.id) } });
            await models.JobPosting.destroy({ where: { projectId: project.id } });
            await project.destroy();
          }
          await client.destroy();
        }
        const participant = await models.Developer.findOne({ where:{ userId:user.id } });
        if (participant) {
          await models.PortfolioItem.destroy({ where:{ developerId:participant.id } });
          await models.TechnologyStack.destroy({ where:{ developerId:participant.id } });
        }
        await models.Developer.destroy({ where: { userId: user.id } });
        await user.destroy();
      }
    } finally {
      await sequelize.close();
    }
  });

  for (const tipoUsuario of ["contractor", "dev", "dev", "dev"]) {
    const agent = request.agent(app);
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    await agent.post("/auth/register").send({
      tipoUsuario, name: "Teste", email, password, confirmPassword: password,
    }).expect(201);
    const user = await models.User.findOne({ where: { email } });
    accounts.push({ agent, user });
    await agent.post("/auth/password").type("form").send({ email, password }).expect(302);
  }
  const [owner, first, second, third] = accounts.map(a => a.agent);
  const client = await models.Client.findOne({ where: { userId: accounts[0].user.id } });
  const dev = await models.Developer.findOne({ where: { userId: accounts[1].user.id } });
  await owner.get("/client/dashboard").expect(200);
  await owner.get("/client/edit-perfil").expect(200);
  await owner.post("/client/edit-perfil").field("name", "Teste").field("bio", "Empresa local")
    .field("phone", "99999-1111").attach("avatar", "docs/images/icon.png").expect(302);
  await owner.get("/client/perfil").expect(200, /99999-1111/);
  const profile = await first.get("/contratante/" + client.id).expect(200, /Empresa local/);
  assert(!profile.text.includes(accounts[0].user.email));
  assert(!profile.text.includes("99999-1111"));
  await first.put("/api/v1/clients/" + client.id).send({ companyName: "Outra" }).expect(403);
  await owner.post("/client/favoritos/" + dev.id).send({}).expect(302);
  await owner.get("/client/favoritos").expect(200, /Remover/);

  await first.get("/develop/edit-perfil").expect(200);
  await first.post("/develop/edit-perfil").field("name","Teste UI").field("bio","Front-end")
    .field("technologies","React, CSS").field("seniority","pleno").field("availability","Disponível")
    .field("itemId","0").field("title","Site de exemplo").field("url","https://example.org")
    .field("description","Uma página responsiva").field("techUsed","CSS").expect(302);
  const item = await models.PortfolioItem.findOne({where:{developerId:dev.id}});
  await first.post("/perfil/imagem").attach("image","docs/images/icon.png").expect(302);
  await first.post("/perfil/imagem").field("item",String(item.id)).attach("image","docs/images/icon.png").expect(302);
  await second.post("/perfil/imagem").field("item",String(item.id)).field("remove","1").expect(403);
  await owner.get("/developer/"+dev.id).expect(200,/imagem\/portfolio/);
  await first.get("/develop/perfil").expect(200,/imagem\/capa/);
  await owner.post("/client/solicitacoes").field("titulo", title).field("action", "draft")
    .attach("attachment", Buffer.from("teste"), "teste.txt").expect(302);
  const { id: projectId } = await models.Project.findOne({ where: { title, clientId: client.id } });
  const file = await models.Attachment.findOne({ where: { projectId } });
  const details = "/solicitacao/" + projectId;
  const edit = "/client/solicitacoes/" + projectId + "/editar";
  await first.get(details).expect(404);
  await first.get("/api/v1/projects/" + projectId).expect(404);
  await first.get("/anexo/" + file.id).expect(404);
  await owner.get(edit).expect(200, /teste.txt/);
  await owner.post(edit).type("form").send({
    titulo: title, descricao: "Projeto de exemplo", tecnologias: "React, CSS", budget: "1000",
  }).expect(302);
  await first.get("/anexo/" + file.id).expect(200);
  await owner.get("/client/explorar").query({favorites:"1", level:"pleno", availability:"Disponível", q:"React CSS"}).expect(200,/Teste UI/);
  await owner.get("/client/explorar").query({q:"React CSS",level:"senior"}).expect(res=>assert(!res.text.includes("Teste UI")));
  await owner.post("/client/convidar").send({projectId, developerId:dev.id}).expect(302);
  await owner.post("/client/convidar").send({projectId, developerId:dev.id}).expect(302);
  assert.equal(await models.Invitation.count({ where:{projectId} }),1);
  await first.get("/develop/dashboard").expect(200,/Convites recebidos/);
  await first.get(details).expect(200,/Site de exemplo/);
  await second.post("/develop/apply").send({projectId, samples:[item.id]}).expect(400);
  for (const agent of [first, second]) {
    await agent.post("/develop/apply").type("form").send({ projectId, price:"985.45", estimatedTime:"18",
      coverLetter:"Trabalho com React", ...(agent===first?{samples:[item.id]}:{}) }).expect(302);
    await agent.get(details).expect(200, /Candidatura enviada/);
  }
  await owner.get("/client/dashboard").expect(200, /2 candidaturas/);
  await owner.get("/client/applieds?projectId=" + projectId).expect(200, /Incluir na equipe/).expect(/Site de exemplo/).expect(/985,45/).expect(/18 dias/);
  const { id: proposalId } = await models.Proposal.findOne({ where: { developerId: dev.id } });
  const chat = "/conversa/" + proposalId;
  await owner.get("/central/conversas").expect(200, new RegExp(title));
  await second.get(chat).expect(404);
  await owner.post(chat).type('form').send({ text: "Olá" }).expect(303);
  await first.get(chat).expect(200, /Olá/);
  await first.get(chat + "?after=0").expect(200, /Olá/);
  await first.get("/central/avisos").expect(200, /mensagem/);
  await first.post("/central/lidas").expect(302);
  await first.get("/central/avisos?count=1").expect(200, { count: 0 });

  const review = "/avaliar/" + proposalId;
  await first.post(review).send({ stars: 5 }).expect(403);
  await owner.post("/client/aceitar").send({ projectId, proposalId: [proposalId, 999999999] }).expect(409);
  await owner.post("/client/aceitar").send({ projectId, proposalId }).expect(302);
  await first.get("/conversa/equipe/" + projectId).expect(404);
  await owner.get(edit).expect(404);
  await owner.get(details).expect(200, /Concluir projeto/);
  await first.get("/develop/dashboard").expect(200, new RegExp(title));
  assert(!(await second.get("/develop/dashboard")).text.includes(title));
  await owner.post("/client/financeiro").send({ projectId, amount: "452.55", paidOn: "2025-01-01" }).expect(302);
  await owner.get("/client/financeiro").expect(200, /452,55/);
  await owner.post("/client/solicitacoes/" + projectId + "/concluir").expect(302);
  await first.get(details).expect(200, /Projeto concluído/);
  for (const agent of [owner, first]) {
    await agent.post(review).send({ stars: 5, comment: "Ótimo trabalho" }).expect(302);
  }
  await second.post(review).send({ stars: 1 }).expect(403);
  await first.post(review).send({ stars: 1 }).expect(302);
  assert.equal(await models.Review.count({ where: { projectId } }), 2);
  await first.get("/contratante/" + client.id).expect(200, /Ótimo trabalho/);
  await owner.get("/developer/" + dev.id).expect(200, /Ótimo trabalho/);

  await owner.post("/client/solicitacoes").send({ titulo: title + " equipe", descricao: "Equipe" }).expect(302);
  const team = await models.Project.findOne({ where: { clientId: client.id, title: title + " equipe" } });
  for (const agent of [first, second, third]) {
    await agent.post("/develop/apply").send({ projectId: team.id }).expect(302);
  }
  const proposals = await models.Proposal.findAll({
    include: [{ model: models.JobPosting, where: { projectId: team.id } }], order: [["id","ASC"]],
  });
  const ids = proposals.slice(0, 2).map(p => p.id);
  await owner.post("/client/aceitar").type("form").send({ projectId: team.id, proposalId: ids }).expect(302);
  const group = "/conversa/equipe/" + team.id;
  await owner.get("/solicitacao/" + team.id).expect(200, /Abrir grupo/);
  await first.get("/central/conversas").expect(200, /Equipe · 3 pessoas/);
  await owner.post(group).send({text:"Olá equipe"}).expect(201);
  await first.get("/central/conversas?list=1").expect(200, /Olá equipe/);
  await third.get("/central/conversas?list=1").expect(res => assert(!res.text.includes("Olá equipe")));
  await first.get(group).expect(200, /Olá equipe/);
  await second.get(group + "?after=0").expect(200, /Olá equipe/);
  await second.get("/conversa/" + ids[0]).expect(404);
  await third.get(group).expect(404);
  await third.post(group).send({text:"Sem acesso"}).expect(403);
  const board = "/projeto/"+team.id+"/quadro";
  await owner.get(board).expect(200,/Nova tarefa/);
  await first.get(board).expect(200,/Conversar com a equipe/);
  await third.get(board).expect(404);
  await owner.post(board).send({action:"save",title:"Criar tela",developerId:dev.id,due:"2027-06-12"}).expect(303);
  const task = await models.Task.findOne({where:{projectId:team.id}});
  const taskId = task.id;
  await owner.post("/client/solicitacoes/"+team.id+"/concluir").expect("Location",board+"?pendentes=1");
  await second.post(board).send({taskId,action:"start"}).expect(409);
  await first.post(board).send({taskId,action:"start"}).expect(303);
  await first.post(board).field("action","submit").field("taskId",String(taskId))
    .attach("file",Buffer.from("hello"),"ui.txt").expect(303);
  const copy = await models.Submission.findOne({where:{taskId}});
  await third.get(board+"/arquivo/"+copy.id).expect(404);
  await owner.get(board+"/arquivo/"+copy.id).expect(200);
  await owner.get(board).expect(200,/ui.txt/);
  await owner.post(board).send({taskId,action:"changes",feedback:"Ajustar contraste",submissionId:copy.id}).expect(303);
  await first.get(board).expect(200,/Ajustar contraste/);
  await first.post(board).send({taskId,action:"submit",url:"https://example.org/v2"}).expect(303);
  const revision = await models.Submission.findOne({where:{taskId,decision:"pending"}});
  await owner.post(board).send({taskId,action:"approved",submissionId:copy.id}).expect(409);
  await owner.post(board).send({taskId,action:"approved",submissionId:revision.id}).expect(303);
  await first.get(board).expect(200,/100%/);
  await owner.post("/client/solicitacoes/" + team.id + "/concluir").expect(302);
  for (const id of ids) await owner.post("/avaliar/" + id).send({ stars: 4 }).expect(302);
  assert.equal(await models.Review.count({ where: { projectId: team.id } }), 2);
});
