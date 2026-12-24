import { DataTypes as T } from "sequelize";
import db from "../../config/database.js";
import Project from "./Project.js";
import Proposal from "./Proposal.js";
import User from "../core/User.js";
import PortfolioItem from "../profile/PortfolioItem.js";
import Developer from "../core/Developer.js";

const ref = model => ({
  type: model === User ? T.UUID : T.INTEGER, allowNull: false,
  references: { model, key: "id" }, onDelete: "CASCADE",
});
const unique = (...fields) => ({ indexes: [{ unique: true, fields }] });

export const Favorite = db.define("Favorite", {
  userId: ref(User), developerId: ref(Developer),
}, unique("userId", "developerId"));
Favorite.belongsTo(Developer, { foreignKey: "developerId" });

export const Notice = db.define("Notice", {
  userId: ref(User), text: T.TEXT, href: T.STRING, seen: { type: T.BOOLEAN, defaultValue: false },
}, { indexes: [{ fields: ["userId", "seen"] }] });

export const Message = db.define("Message", {
  proposalId: ref(Proposal), senderId: ref(User), text: T.TEXT,
});
export const TeamMessage = db.define("TeamMessage", {
  projectId: ref(Project), senderId: ref(User), text: T.TEXT,
}, { indexes: [{ fields: ["projectId", "id"] }] });
TeamMessage.belongsTo(User, { foreignKey: "senderId" });

export const Review = db.define("Review", {
  projectId: ref(Project), authorId: ref(User), recipientId: ref(User),
  stars: T.INTEGER, comment: T.TEXT,
}, unique("projectId", "authorId", "recipientId"));

export const Attachment = db.define("Attachment", {
  projectId: ref(Project), filename: T.STRING, data: T.BLOB("medium"),
});
export const Payment = db.define("Payment", {
  projectId: ref(Project), userId: ref(User), amount: T.DECIMAL(12, 2),
  paidOn: T.DATEONLY, note: T.STRING,
});
Payment.belongsTo(Project, { foreignKey: "projectId" });

export const Invitation = db.define("Invitation", {
  projectId: ref(Project), developerId: ref(Developer),
  status: { type: T.ENUM("pending","declined","applied"), defaultValue: "pending" },
}, unique("projectId","developerId"));
Invitation.belongsTo(Project, { foreignKey: "projectId" });

export const ProposalSample = db.define("ProposalSample", {
  proposalId: ref(Proposal), title: T.STRING, url: T.STRING,
});
Proposal.hasMany(ProposalSample, { foreignKey: "proposalId" });

export const Task = db.define("Task", {
  projectId: ref(Project), developerId: ref(Developer), title: T.STRING,
  description: T.TEXT, due: T.DATEONLY,
  status: { type: T.ENUM("todo","doing","review","done"), defaultValue: "todo" },
});
export const Submission = db.define("Submission", {
  taskId: ref(Task), developerId: ref(Developer), text: T.TEXT, url: T.TEXT,
  filename: T.STRING, data: T.BLOB("medium"), feedback: T.TEXT,
  decision: { type: T.ENUM("pending","approved","changes"), defaultValue: "pending" },
});
Task.hasMany(Submission, { foreignKey: "taskId" });

export const Cover = db.define("Cover", {
  userId: ref(User), mime: T.STRING, data: T.BLOB("medium"),
}, unique("userId"));

export const PortfolioPreview = db.define("PortfolioPreview", {
  portfolioItemId: ref(PortfolioItem), mime: T.STRING, data: T.BLOB("medium"),
}, unique("portfolioItemId"));
