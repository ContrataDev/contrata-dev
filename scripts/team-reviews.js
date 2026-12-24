import "dotenv/config";
import { sequelize } from "../src/models/index.js";

// Execute após o sync criar o índice por destinatário em bases anteriores às equipes.
try {
  const query = sequelize.getQueryInterface();
  const indexes = await query.showIndex("Reviews");
  const previous = indexes.find(i => i.name === "reviews_project_id_author_id");
  if (previous) {
    if (!indexes.some(i => i.unique && i.fields.map(f => f.attribute).join() === "projectId,authorId,recipientId")) {
      throw new Error("Inicie o servidor antes de migrar as avaliações.");
    }
    await query.removeIndex("Reviews", previous.name);
  }
} finally {
  await sequelize.close();
}
