import multer from "multer";
import { Notice, Review } from "../../models/marketplace/Activity.js";

export const route = action => (req, res, next) => Promise.resolve(action(req, res)).catch(next);
export const fail = (res, message, status = 400) => res.status(status).render("public/error", { message });
export const avatarOf = person => person?.avatar?.length
  ? "data:" + (person.avatarMime || "image/png") + ";base64," + person.avatar.toString("base64") : null;

export function upload(field, mb, fields = 20) {
  const parse = multer({ limits: { fileSize: mb * 1024 * 1024, files: 1, fields } }).single(field);
  return (req, res, next) => parse(req, res, err => err
    ? fail(res, "Envie um arquivo de até " + mb + " MB.") : next());
}
export function safeUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol)) return url.href;
  } catch { return ""; }
  return "";
}
export function notify(userId, text, href, transaction) {
  return Notice.create({ userId, text, href }, { transaction });
}
export const reviewsFor = recipientId => Review.findAll({
  where: { recipientId }, attributes: ["stars", "comment", "createdAt"], order: [["createdAt", "DESC"]],
});
