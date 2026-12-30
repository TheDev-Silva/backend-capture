import { FastifyInstance } from "fastify";
import {
  createClient,
  loginClient,
  getClientById,
  getClients,
  getRegisteredStats,
  updateClientProgress,
  rollbackClientProgress,
  forgotPassword,
  updatePassword,
  stripeWebhook,
  getClientFromSession,
  VerifyStripeSession,
  saveChat,
} from "../controllers/clientsControllers";

export const clientRoutes = async (fastify: FastifyInstance) => {
  // ✅ Rota para o Webhook do Stripe

  fastify.post("/chat-assistent", saveChat);
  //fastify.post('/stripe-webhook', stripeWebhook);
  fastify.post("/stripe-webhook", stripeWebhook);
  // Nota: Esta rota agora substitui a função original de criação de cliente.
  fastify.post("/create-client", createClient);
  // Rotas de Clientes existentes
  fastify.post("/login", loginClient);
  fastify.get("/clients/:id", getClientById);
  fastify.get("/get-client-from-session", getClientFromSession);
  fastify.get("/verify-stripe-session", VerifyStripeSession);
  fastify.put("/clients/:id/progress", updateClientProgress);
  fastify.put("/clients/:id/rollback-progress", rollbackClientProgress);
  fastify.put("/clients/:id/update-password", updatePassword);
  fastify.post("/forgot-password", forgotPassword);
  fastify.get("/clients", getClients);
  fastify.get("/clients/stats", getRegisteredStats);
};
