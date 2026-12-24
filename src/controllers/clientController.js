import bcrypt from "bcrypt";
import models from "../models/index.js";
import createError from "http-errors";
import path from 'path';
import fs from 'fs';

const Client = models.Client;
const User = models.User;
const Project = models.Project;

export async function createClient(req, res, next) {
  try {
    const {
      userId,
      name,
      email,
      password,
      role = "client",
      companyName,
      budgetRange,
    } = req.body;

    let user;

    if (userId) {
      user = await User.findByPk(userId);
      if (!user) return next(createError(404, "Usuário não encontrado"));
    } else if (email) {
      user = await User.findOne({ where: { email } });
      if (!user) {
        const passwordHash = await bcrypt.hash(password, 10);
        user = await User.create({
          name,
          email,
          passwordHash,
          role,
        });
      }
    } else {
      return next(createError(400, "É necessário informar userId ou email"));
    }

    const existingClient = await Client.findOne({ where: { userId: user.id } });
    if (existingClient) {
      return res.status(200).json({
        message: "Client já existente para este usuário",
        client: existingClient,
      });
    }

    const client = await Client.create({
      userId: user.id,
      companyName,
      budgetRange,
    });

    res.status(201).json({ client, user });
  } catch (err) {
    next(createError(400, err.message));
  }
}

export async function getAllClients(req, res, next) {
  try {
    const clients = await Client.findAll({
      attributes: ["id", "companyName"],
      include: [
        { model: User, attributes: ["name", "role"] },
        { model: Project, attributes: ["title", "status", "budget"], required: false, where: { status: ["open","in_progress","completed"] } },
      ],
    });
    res.json(clients);
  } catch (err) {
    next(createError(500, err.message));
  }
}

export async function getClientById(req, res, next) {
  try {
    const { id } = req.params;
    const client = await Client.findByPk(id, {
      attributes: ["id", "companyName"],
      include: [
        { model: User, attributes: ["name", "role"] },
        { model: Project, attributes: ["title", "status", "budget"], required: false, where: { status: ["open","in_progress","completed"] } },
      ],
    });

    if (!client) return next(createError(404, "Cliente não encontrado"));

    res.json(client);
  } catch (err) {
    next(createError(500, err.message));
  }
}

export async function updateClient(req, res, next) {
  try {
    const { id } = req.params;
    const { companyName, budgetRange } = req.body;

    const client = await Client.findByPk(id);
    if (!client) return next(createError(404, "Cliente não encontrado"));

    await client.update({ companyName, budgetRange });

    res.json(client);
  } catch (err) {
    next(createError(400, err.message));
  }
}

export async function deleteClient(req, res, next) {
  try {
    const { id } = req.params;
    const client = await Client.findByPk(id);
    if (!client) return next(createError(404, "Cliente não encontrado"));

    await client.destroy();
    res.status(204).end();
  } catch (err) {
    next(createError(500, err.message));
  }
}

export async function updateClientAvatar(req, res, next) {
  try {
    const { id } = req.params;
    const client = await Client.findByPk(id);
    if (!client) return next(createError(404, 'Cliente não encontrado'));
    if (!req.file || !req.file.buffer) return next(createError(400, 'Arquivo não informado'));

    const buffer = req.file.buffer;
    const mime = req.file.mimetype || 'image/png';

    await client.update({ avatar: buffer, avatarMime: mime });

    const avatarUrl = `data:${mime};base64,${buffer.toString('base64')}`;
    res.json({ id: client.id, avatarUrl });
  } catch (err) {
    next(createError(500, err.message));
  }
}

export async function getOrCreateClientForCurrentUser(req, res, next) {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Usuário não autenticado' });

    let client = await Client.findOne({ where: { userId } });
    if (!client) client = await Client.create({ userId });

    const full = await Client.findByPk(client.id, {
      include: [
        { model: User, attributes: ['name', 'email', 'role'] },
        { model: models.Project }
      ],
    });

    res.json(full);
  } catch (err) {
    next(createError(500, err.message));
  }
}
