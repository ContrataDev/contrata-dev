import { Router } from "express";
import passport from "passport";
import bcrypt from "bcrypt";
import models, { sequelize } from "../../models/index.js";

const router = Router();

function dashboard(req, res, next) {
  if (req.user?.role === "developer") return res.redirect("/develop/dashboard");
  if (req.user?.role === "client") return res.redirect("/client/dashboard");
  next();
}

router.get("/", dashboard, (req, res) => {
  res.render("public/auth", {
    signup: req.query.type === "cadastro",
    role: req.query.role,
    feedback: req.flash("notice")[0] || (req.flash("error").length ? "E-mail ou senha incorretos." : ""),
  });
});

router.post("/password", passport.authenticate("local", {
  failureRedirect: "/auth",
  failureFlash: true,
}), dashboard, (req, res) => res.redirect("/auth"));

router.post("/logout", (req, res, next) => {
  req.logout(err => err ? next(err) : res.redirect("/"));
});

router.post(["/register", "/register/develop", "/register/client"], async (req, res) => {
  const { name, email, password, confirmPassword, tipoUsuario } = req.body;
  const web = req.path === "/register" && !req.is("application/json");
  const type = req.path === "/register/develop" ? "dev"
    : req.path === "/register/client" ? "contractor" : tipoUsuario;
  const dev = type === "dev";

  function reply(status, message) {
    if (!web) return res.status(status).json({ message });
    req.flash("notice", message);
    return res.redirect(303, status === 201 ? "/auth?type=login"
      : "/auth?type=cadastro&role=" + (dev ? "dev" : type === "contractor" ? "contractor" : ""));
  }

  if ((!dev && type !== "contractor") || typeof name !== "string" || !name.trim()
      || name.length > 255 || typeof email !== "string" || email.length > 255
      || !/^[^\s@]+@[^\s@]+$/.test(email.trim()) || typeof password !== "string" || !password) {
    return reply(400, "Confira o nome, o e-mail, a senha e o tipo de conta.");
  }
  if (password !== confirmPassword) return reply(400, "As senhas não coincidem.");
  if (Buffer.byteLength(password) > 72) return reply(400, "A senha excede o limite de 72 bytes.");

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    await sequelize.transaction(async transaction => {
      const user = await models.User.create({
        name: name.trim(), email: email.trim(), passwordHash, role: dev ? "developer" : "client",
      }, { transaction });
      const Profile = dev ? models.Developer : models.Client;
      await Profile.create({ userId: user.id }, { transaction });
    });
    return reply(201, "Conta criada! Entre com seu e-mail e sua senha.");
  } catch (err) {
    if (err.name === "SequelizeUniqueConstraintError") {
      return reply(409, "Este e-mail já está cadastrado. Tente entrar.");
    }
    return reply(500, "Não foi possível criar sua conta. Tente novamente.");
  }
});

export default router;
