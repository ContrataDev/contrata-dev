import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import ejs from "ejs";

process.env.NODE_ENV = "test";
const { default: app } = await import("../src/app.js");
const { default: models, sequelize } = await import("../src/models/index.js");

test("páginas públicas e erro de navegação", async () => {
  await request(app).get("/").expect(200, /role=contractor/);
  await request(app).get("/auth?type=cadastro&role=dev").expect(200, /value="dev" required checked/);
  await request(app).get("/inexistente").expect(404, /Página não encontrada/);
});

test("cadastro, autenticação e saída", async t => {
  let user;
  t.mock.method(sequelize, "transaction", async fn => fn({}));
  t.mock.method(models.User, "create", async data => {
    if (user?.email === data.email) throw { name: "SequelizeUniqueConstraintError" };
    user = models.User.build(data);
    return user;
  });
  t.mock.method(models.User, "findOne", async () => user);
  t.mock.method(models.User, "findByPk", async () => user);
  for (const model of [models.Client, models.Developer]) {
    t.mock.method(model, "create", async () => ({}));
    t.mock.method(model, "findOne", async () => null);
  }

  for (const [tipoUsuario, route, profile] of [["dev", "develop", models.Developer], ["contractor", "client", models.Client]]) {
    const browser = request.agent(app);
    const data = { name: "Ana", email: route + "@example.org", password: "exemplo123", tipoUsuario };
    await browser.post("/auth/register").send(data).expect(400);
    data.confirmPassword = data.password;
    await browser.post("/auth/register").type("form").send(data).expect(303);
    assert.equal(profile.create.mock.calls[0].arguments[0].userId, user.id);
    await browser.get("/auth").expect(200, /Conta criada/);
    await browser.post("/auth/register").send(data).expect(409);
    await browser.post("/auth/password").send({ ...data, password: "erro" }).expect(302);
    await browser.get("/auth").expect(200, /senha incorretos/);
    await browser.post("/auth/password").send(data).expect("Location", "/" + route + "/dashboard");
    if (tipoUsuario === "dev") {
      const project = (id, status) => ({
        toJSON: () => ({
          id, title: "Site " + id, status: "open",
          JobPostings: status ? [{ Proposals: [{ status }] }] : [],
        }),
      });
      t.mock.method(models.Project, "findAll", async () => [
        project(1, "accepted"), project(2, "pending"), project(3), project(4, "rejected"),
      ]);
      const response = await browser.get("/develop/dashboard").expect(200);
      const [working, explore] = response.text.split('id="explorar"');
      assert.match(working, /Site 1/);
      assert.doesNotMatch(working, /Site [23]/);
      assert.match(explore, /Candidatura enviada/);
      assert.match(explore, /Site 2/);
      assert.match(explore, /Site 3/);
      assert.doesNotMatch(explore, /Site [14]/);
    }
    await browser.post("/auth/logout").expect(302);
    await browser.get("/auth").expect(200, /Boas-vindas/);
  }
});

test("painéis renderizam orçamento decimal", async () => {
  const projects = [{ id: 1, title: "Site", budget: "1234.50" }];
  for (const role of ["client", "develop"]) {
    const html = await ejs.renderFile("src/views/" + role + "/dashboard.ejs", {
      projects, working: [], name: "Ana", avatar: null,
    });
    assert.match(html, /1\.234,50/);
  }
});

test("painel do contratante separa projetos e mostra candidaturas", async () => {
  const render = projects => ejs.renderFile("src/views/client/dashboard.ejs", {
    name: "Ana", avatar: null, projects,
  });
  const empty = await render([]);
  assert.match(empty, /Publique seu primeiro projeto/);
  assert.ok(empty.includes('href="/client/create"'));
  assert.ok(empty.includes('href="/client/perfil"'));
  assert.doesNotMatch(empty, /sidebar/);
  const html = await render([
    { id: 1, title: "Site", status: "open", pending: 2 },
    { id: 2, title: "Agenda", status: "in_progress" },
    { id: 3, title: "Loja", status: "completed" },
  ]);
  assert.match(html, /Projetos abertos.*Site.*2 candidaturas.*Em andamento.*Agenda.*Concluídos.*Loja/s);
  assert.ok(html.includes('applieds?projectId=1'));
});
