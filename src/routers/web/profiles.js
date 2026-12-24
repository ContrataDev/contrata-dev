import { Router } from "express";
import models, { sequelize } from "../../models/index.js";
import { route, fail, avatarOf, reviewsFor, upload, safeUrl } from "./helpers.js";
import techIconMap from "../../utils/techIconMap.js";

const router = Router();
const { User, Developer, PortfolioItem, TechnologyStack, Cover, PortfolioPreview, Favorite, Project } = models;

function imageType(data) {
  if (data.subarray(0,8).toString("hex") === "89504e470d0a1a0a") return "image/png";
  if (data.subarray(0,3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (data.toString("ascii",0,4) === "RIFF" && data.toString("ascii",8,12) === "WEBP") return "image/webp";
  return null;
}
router.get("/imagem/:kind/:id", route(async (req,res) => {
  const image = req.params.kind === "capa" ? await Cover.findByPk(req.params.id)
    : req.params.kind === "portfolio" ? await PortfolioPreview.findByPk(req.params.id) : null;
  if (!image) return res.sendStatus(404);
  res.set("X-Content-Type-Options","nosniff").type(image.mime).send(image.data);
}));

router.post("/perfil/imagem", (req,res,next) => req.user ? next() : res.sendStatus(401), upload("image",3), route(async (req,res) => {
  const portfolio = !!req.body.item;
  if (portfolio) {
    const devId = req.user.get("developerId");
    if (!devId || !await PortfolioItem.findOne({ where: { developerId:devId, id:Number(req.body.item) } })) return res.sendStatus(403);
  }
  const model = portfolio ? PortfolioPreview : Cover;
  const where = portfolio ? { portfolioItemId: Number(req.body.item) } : { userId:req.user.id };
  if (req.body.remove) await model.destroy({ where });
  else {
    const data = req.file?.buffer;
    const mime = data && imageType(data);
    if (!mime) return fail(res,"Escolha uma imagem JPG, PNG ou WebP.");
    await model.upsert({ ...where, mime, data });
  }
  res.redirect(req.user.role === "client" ? "/client/perfil" : "/develop/perfil");
}));

export const developerProfile = route(async (req,res) => {
  const where = req.params.id ? { id:req.params.id } : { userId:req.user.id };
  const d = await Developer.findOne({
    where, include: [{ model: User, attributes:["name","bio","email","createdAt"] }, TechnologyStack, PortfolioItem],
  });
  if (!d) return fail(res,"Perfil não encontrado",404);
  const owner = req.user?.id === d.userId;
  const hiring = req.user?.role === "client";
  const projects = hiring ? await Project.findAll({
    where: { clientId:req.user.get("clientId"), status:"open" }, attributes:["title","id"],
  }) : [];
  const favorite = hiring && !!await Favorite.findOne({ where:{userId:req.user.id,developerId:d.id} });
  const cover = await Cover.findOne({ where:{userId:d.userId}, attributes:["id"] });
  const images = await PortfolioPreview.findAll({
    where: { portfolioItemId:d.PortfolioItems.map(p=>p.id) }, attributes:["id","portfolioItemId"],
  });
  const previews = new Map(images.map(i=>[i.portfolioItemId,i.id]));
  res.render("develop/perfil", {
    d, owner, hiring, favorite, projects, avatar:avatarOf(d), reviews:await reviewsFor(d.userId),
    cover, previews, techIconMap, safeUrl, home:hiring ? "/client/dashboard" : req.user ? "/develop/dashboard" : "/",
  });
});

export const saveDeveloper = [upload("avatar",3,500), route(async (req,res) => {
  const b = req.body;
  const dev = await Developer.findOne({ where:{ userId:req.user.id } });
  if (!dev) return res.sendStatus(404);
  const name = String(b.name || "").trim().slice(0,120);
  const levels = ["junior","pleno","senior"];
  const availability = ["Disponível","Parcial","Indisponível"];
  if (!name || (b.seniority && !levels.includes(b.seniority)) ||
      (b.availability && !availability.includes(b.availability) && b.availability !== dev.availability)) return fail(res,"Confira os dados do perfil.");
  const values = { seniority:b.seniority || null, availability:b.availability || null,
    phone:String(b.phone || "").slice(0,30), country:String(b.country || "").slice(0,100) };
  if (req.file) {
    values.avatar = req.file.buffer;
    values.avatarMime = imageType(values.avatar);
    if (!values.avatarMime) return fail(res,"Escolha um avatar JPG, PNG ou WebP.");
  }
  const techs = [...new Set(String(b.technologies || "").split(",").map(t=>t.trim()).filter(Boolean))];
  const items = [].concat(b.itemId || []).map((id,i) => ({
    id:Number(id), title:String([].concat(b.title || [])[i] || "").trim(),
    description:String([].concat(b.description || [])[i] || "").trim(),
    url:String([].concat(b.url || [])[i] || "").trim(),
    techUsed:String([].concat(b.techUsed || [])[i] || "").trim(),
  }));
  if (techs.some(t=>t.length>100) || items.some(i=>!i.title || i.title.length>255 || i.url.length>255 ||
      (i.url && !safeUrl(i.url)) || i.techUsed.length>255 || i.description.length>1000)) return fail(res,"Confira os títulos e links do portfólio.");
  const removed = [].concat(b.removeItem || []).map(Number);
  await sequelize.transaction(async transaction => {
    await dev.update(values, { transaction });
    await req.user.update({ name, bio:String(b.bio || "").trim().slice(0,1200) }, { transaction });
    const where = { developerId:dev.id };
    const old = await TechnologyStack.findAll({ where, transaction });
    for (const t of old) if (!techs.includes(t.name)) await t.destroy({transaction});
    for (const tech of techs) if (!old.some(t=>t.name===tech)) await TechnologyStack.create({...where,name:tech},{transaction});
    for (const {id,...item} of items) {
      if (id) await PortfolioItem.update(item,{where:{...where,id},transaction});
      else await PortfolioItem.create({...where,...item},{transaction});
    }
    if (removed.length) await PortfolioItem.destroy({ where:{...where,id:removed},transaction });
  });
  res.redirect("/develop/perfil");
})];

export default router;
