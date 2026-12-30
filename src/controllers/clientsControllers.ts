import { ChatMessage } from "./../../node_modules/.prisma/client/index.d";
// Este arquivo foi refatorado para implementar uma arquitetura mais robusta
// e para adicionar logs de depuração detalhados com a integração do Stripe.

import { FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import * as dotenv from "dotenv";
import { PrismaClient, Status } from "@prisma/client";
import Stripe from "stripe";
import { request } from "http";
import { SaveChatBody } from "../types/types";

dotenv.config();

const prisma = new PrismaClient();

// Inicia o Stripe com a chave secreta. Certifique-se de que a variável de ambiente está configurada.
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string, {
  apiVersion: "2025-09-30.clover" as any,
});

// Esquema de validação para a criação de um novo cliente
const createClientSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório."),
  email: z.string().email("E-mail inválido."),
  password: z.string().min(6, "Senha deve ter no mínimo 6 caracteres."),
  phone: z.string().min(10, "Telefone inválido."),
  message: z.string().min(1, "Mensagem é obrigatória."),
  planId: z.string().min(1, "ID do plano é obrigatório."),
  planName: z.string().min(1, "Nome do plano é obrigatório."),
  planPrice: z.number().min(0, "Preço do plano deve ser um número positivo."),
  planSupportDays: z
    .number()
    .int()
    .min(0, "Dias de suporte devem ser um número inteiro positivo."),
  planFeatures: z
    .array(z.string())
    .min(1, "Funcionalidades do plano é um array de strings obrigatório."),
});

// Esquema de validação para a rota de login
const loginSchema = z.object({
  email: z.string().email("E-mail inválido."),
  password: z.string().min(1, "Senha é obrigatória."),
});

// Esquema de validação para o parâmetro 'id' da rota
const getClientParamsSchema = z.object({
  id: z.string().uuid("ID do cliente deve ser um UUID válido."),
});

// Esquema de validação para a atualização de progresso
const updateProgressSchema = z.object({
  currentProgress: z.number().min(0),
});

// Esquema de validação para a rota de esqueci a senha
const forgotPasswordSchema = z.object({
  email: z.string().email("E-mail inválido."),
});

// Esquema de validação para a rota de retroceder progresso
const rollbackProgressSchema = z.object({
  stepsToRollback: z
    .number()
    .int()
    .min(1, "O número de etapas para retroceder deve ser um inteiro positivo."),
});

// Esquema de validação para a rota de atualização de senha
const updatePasswordSchema = z.object({
  clientId: z.string().uuid("ID de cliente inválido."),
  currentPassword: z.string().min(1, "A senha atual é obrigatória."),
  newPassword: z
    .string()
    .min(6, "A nova senha deve ter no mínimo 6 caracteres."),
});

const getClientSessionBody = z.object({
  sessionId: z.string().startsWith("cs_"), // Session ID do Stripe
});

// Tipos inferidos dos esquemas
type CreateClientBody = z.infer<typeof createClientSchema>;
type LoginBody = z.infer<typeof loginSchema>;
type GetClientParams = z.infer<typeof getClientParamsSchema>;
type UpdateProgressBody = z.infer<typeof updateProgressSchema>;
type ForgotPasswordBody = z.infer<typeof forgotPasswordSchema>;
type RollbackProgressBody = z.infer<typeof rollbackProgressSchema>;
type UpdatePasswordBody = z.infer<typeof updatePasswordSchema>;
type GetVerifySession = z.infer<typeof getClientSessionBody>;

// --- Rota de Webhook do Stripe (AGORA CRIA O CLIENTE) ---
// O webhook é chamado pela Stripe somente após a conclusão do pagamento,
// garantindo que o cliente só será criado no seu banco de dados se o pagamento for bem-sucedido.

export const stripeWebhook = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  const signature = request.headers["stripe-signature"];
  let event: Stripe.Event;

  // O corpo RAW deve ser usado. Se você usa Fastify com uma configuração padrão para webhook,
  // o 'request.body as Buffer' pode estar incorreto se o corpo for uma string.
  // Uma solução mais robusta é usar o buffer original, como sugerido anteriormente.
  // Vamos assumir que 'request.raw as any).rawBody' ou uma configuração de 'rawBody: true' no Fastify
  // está provendo o buffer correto. Usaremos o 'request.body' por enquanto, mas fique atento.
  try {
    event = stripe.webhooks.constructEvent(
      request.body as Buffer | string, // Permite string ou Buffer dependendo da sua config
      signature as string,
      process.env.STRIPE_WEBHOOK_SECRET as string
    );
  } catch (err: any) {
    console.error(`Erro de verificação do Webhook: ${err.message}`);
    return reply.code(400).send({ error: `Webhook Error: ${err.message}` });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    console.log(
      "Webhook: Sessão de checkout concluída. Processando atualização do cliente..."
    );

    const clientData = session.metadata;
    const clientId = clientData?.clientId;

    console.log("Dados do metadata da sessão (clientData):", clientData);

    if (!clientId) {
      console.error(
        "Webhook: ID do cliente não encontrado no metadata da sessão."
      );
      // Retornamos 200 para o Stripe não tentar reenviar, mas logamos o erro.
      return reply
        .code(200)
        .send({ received: true, error: "Client ID ausente no metadata." });
    }

    try {
      // 1. BUSCAR CLIENTE PELO ID (O cliente foi criado em /create-client)
      const existingClient = await prisma.captureClient.findUnique({
        where: { id: clientId },
        // Adicione 'select' se quiser otimizar a busca apenas para os campos necessários
      });

      if (!existingClient) {
        console.error(
          `Cliente com ID ${clientId} não encontrado. Registro original ausente.`
        );
        return reply.code(200).send({
          received: true,
          message: "Cliente não encontrado no DB após pagamento.",
        });
      }

      // 2. VERIFICAÇÃO DE IDEMPOTÊNCIA: Evita processar o mesmo evento várias vezes.
      if (existingClient.status !== Status.CONTACTED) {
        console.log(
          `Cliente ${clientId} já processado. Status atual: ${existingClient.status}`
        );
        return reply.code(200).send({
          received: true,
          message: "Cliente já registrado e status atualizado.",
        });
      }

      // 3. ATUALIZAÇÃO DO CLIENTE: O cliente existe, o status é pendente, o pagamento foi aprovado.
      const updatedClient = await prisma.captureClient.update({
        where: { id: clientId },
        data: {
          status: Status.CONTACT_SIGNED, // Altera o status para 'CONTACT_SIGNED'
          currentProgress: 1, // Inicia o progresso
          // Você pode adicionar o ID da sessão do Stripe aqui, se necessário
          // stripeSessionId: session.id,
        },
      });

      console.log(
        `✅ Cliente ${updatedClient.id} ATUALIZADO para CONTACT_SIGNED após pagamento aprovado.`
      );

      // 4. ENVIO DE E-MAIL DE CONFIRMAÇÃO (Usando os dados do updatedClient, que são do DB)
      const transporter = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 587,
        auth: {
          user: process.env.USERMAIL,
          pass: process.env.PASSMAIL,
        },
        secure: false,
        tls: {
          rejectUnauthorized: false,
        },
      });

      const mailOptions = {
        from: process.env.USERMAIL,
        to: updatedClient.email, // Usa o e-mail do registro ATUALIZADO do DB
        subject: `Confirmação de contratação - The Silva Dev`,

        text: `Olá ${updatedClient.name},\n\nObrigado por contratar nossos serviços! Em breve, nossa equipe entrará em contato para dar início ao seu projeto.\n\nAtenciosamente,\nEquipe The Silva Dev`,
      };

      await transporter.sendMail(mailOptions);
      console.log("E-mail de confirmação enviado para:", updatedClient.email);
    } catch (dbError) {
      console.error(
        "❌ Erro ao atualizar cliente ou enviar e-mail após pagamento:",
        dbError
      );
      // Retorna 200 para o Stripe para evitar retries (tentativas de reenvio)
      return reply
        .code(200)
        .send({ received: true, error: "Erro interno ao processar webhook." });
    }
  } else {
    // Loga outros eventos
    console.log(`Webhook: Evento não manipulado: ${event.type}`);
  }

  return reply.code(200).send({ received: true });
};

// --- Rota para a criação de um novo cliente (AGORA INICIA A SESSÃO DE CHECKOUT DO STRIPE) ---
// Esta rota agora é responsável por criar a sessão de checkout e redirecionar o utilizador.
// A criação do cliente no banco de dados acontece APENAS no webhook.
// Importe o `Status` da Prisma, se ainda não estiver importado.
// import { Status } from "@prisma/client";

export const createClient = async (
  request: FastifyRequest<{ Body: CreateClientBody }>,
  reply: FastifyReply
) => {
  const result = createClientSchema.safeParse(request.body);
  if (!result.success) {
    return reply
      .code(400)
      .send({ error: "Dados inválidos", details: result.error.errors });
  }

  const {
    name,
    email,
    password,
    phone,
    message,
    planId,
    planName,
    planPrice,
    planSupportDays,
    planFeatures,
  } = result.data;

  try {
    // Verifica se o e-mail já existe para evitar duplicações
    const existingClient = await prisma.captureClient.findUnique({
      where: { email: email },
    });

    if (existingClient) {
      return reply
        .code(400)
        .send({ error: "Já existe um plano contratado para esse e-mail." });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // ✅ PASSO 1: Cria o cliente no banco de dados com status "PENDING"
    const newClient = await prisma.captureClient.create({
      data: {
        name,
        email,
        passwordHash,
        phone,
        message,
        planId,
        planName,
        planPrice,
        planSupportDays,
        planFeatures,
        status: Status.CONTACTED, // Define o status inicial como pendente
        currentProgress: 0,
        progressMessages: [],
      },
    });

    // ✅ PASSO 2: Adiciona o ID do cliente criado nos metadados para que o webhook possa usá-lo
    const clientMetadata = {
      clientId: newClient.id, // ID do cliente criado no banco de dados
      // Você pode adicionar outros dados importantes aqui, se precisar
    };

    // ✅ PASSO 3: Cria a sessão de checkout do Stripe com o ID do cliente nos metadados
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "brl",
            product_data: {
              name: planName,
              description: `Recursos: ${planFeatures.join(", ")}.`,
            },
            unit_amount: Math.round(planPrice * 100),
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      metadata: { clientId: newClient.id },
      // A URL de sucesso direciona para uma página de processamento no front-end
      success_url: `${process.env.FRONTEND_URL}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.FRONTEND_URL}/failure`,
    });

    console.log(
      `Sessão de checkout do Stripe criada com sucesso para o cliente ${newClient.id}.`
    );

    // ✅ Retorna a URL da sessão de checkout para o front-end
    return reply.code(200).send({
      success: true,
      url: session.url,
    });
  } catch (error: any) {
    console.error("Ocorreu um erro na rota createClient.");
    console.error("Erro detalhado da API do Stripe:", error);
    return reply.code(500).send({ error: "Erro interno no servidor." });
  }
};

export const saveChat = async (
  request: FastifyRequest<{ Body: SaveChatBody }>,
  reply: FastifyReply
) => {
  try {
    const { name, email, projectType, messages } = request.body;

    // Verifica se o cliente já existe
    let client = await prisma.captureClient.findUnique({
      where: { email },
    });

    if (!client) {
      // Cria novo cliente se não existir
      client = await prisma.captureClient.create({
        data: {
          name,
          email,
          message: projectType, // Pode ajustar o campo conforme seu schema
          planId: "none",
          planName: "none",
          planPrice: 0,
          planSupportDays: 0,
          planFeatures: [],
          // use enum Status para corresponder ao tipo do Prisma
          status: Status.CONTACTED,
          // Campos obrigatórios no schema Prisma - preencher com defaults seguros
          phone: "",
          passwordHash: "",
          currentProgress: 0,
          progressMessages: [],
          // As mensagens do chat são salvas separadamente abaixo com createMany
          lastInteraction: new Date(),
        },
      });
    }

    // Salva mensagens do chat associadas ao cliente
    await prisma.chatMessage.createMany({
      data: messages.map((msg) => ({
        clientId: client.id,
        role: msg.role,
        text: msg.text,
      })),
    });

    return reply
      .code(200)
      .send({ success: true, message: "Chat salvo com sucesso." });
  } catch (error) {
    console.error("Erro ao salvar chat:", error);
    return reply
      .code(500)
      .send({ success: false, error: "Erro interno no servidor." });
  }
};

// --- As outras rotas permanecem inalteradas, mas são importantes para o contexto ---
export const loginClient = async (
  request: FastifyRequest<{ Body: LoginBody }>,
  reply: FastifyReply
) => {
  // ... (Código para login, sem alterações)
  const result = loginSchema.safeParse(request.body);
  if (!result.success) {
    return reply
      .code(400)
      .send({ error: "Dados inválidos", details: result.error.errors });
  }

  const { email, password } = result.data;

  try {
    const client = await prisma.captureClient.findUnique({
      where: { email },
    });

    if (
      !client ||
      !client.passwordHash ||
      !(await bcrypt.compare(password, client.passwordHash))
    ) {
      return reply.code(401).send({ error: "E-mail ou senha inválidos." });
    }

    const { passwordHash, ...clientData } = client;
    return reply
      .code(200)
      .send({ success: true, client: { id: clientData.id } });
  } catch (error) {
    console.error("Erro ao fazer login:", error);
    return reply.code(500).send({ error: "Erro interno no servidor." });
  }
};

// 2. Controlador para a rota /get-client-from-session
export const getClientFromSession = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  const result = getClientSessionBody.safeParse(request.body);
  if (!result.success) {
    // Se a validação falhar (ex: sem session_id), retorna erro 400
    return reply
      .code(400)
      .send({ success: false, error: "Session ID inválido ou ausente." });
  }
  const { sessionId } = result.data;

  try {
    // A. BUSCAR A SESSÃO COMPLETA NA API DO STRIPE
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    // B. EXTRAIR O CLIENTID DO METADATA
    // Este é o ID que você DEVE ter salvo ao CRIAR a sessão do Stripe.
    const clientId = session.metadata?.clientId;

    if (!clientId) {
      console.error(
        "ID do cliente não encontrado no metadata da sessão Stripe:",
        sessionId
      );
      // Isso indica um erro no fluxo de checkout, não no Stripe em si.
      return reply.code(404).send({
        success: false,
        error: "ID interno do cliente não encontrado na sessão de pagamento.",
      });
    }

    // OPCIONAL: Verifica se o cliente realmente existe no seu DB (boa prática)
    const clientExists = await prisma.captureClient.findUnique({
      where: { id: clientId },
      select: { id: true },
    });

    if (!clientExists) {
      return reply.code(404).send({
        success: false,
        error: "Cliente encontrado no Stripe, mas não no seu banco de dados.",
      });
    }

    // C. RETORNA O ID DO CLIENTE PARA O FRONTEND
    return reply.code(200).send({
      success: true,
      clientId: clientId,
    });
  } catch (error) {
    console.error("Erro fatal ao buscar sessão Stripe:", error);
    // Erro genérico de comunicação ou chave inválida
    return reply.code(500).send({
      success: false,
      error: "Erro de comunicação com o serviço de pagamento.",
    });
  }
};

export const VerifyStripeSession = async (
  request: FastifyRequest<{ Params: GetVerifySession }>,
  reply: FastifyReply
) => {
  const { session_id } = request.query as { session_id: string };

  if (!session_id) {
    return reply
      .code(400)
      .send({ success: false, error: "O ID da sessão é obrigatório." });
  }

  if (!process.env.STRIPE_SECRET_KEY) {
    return reply.code(500).send({
      success: false,
      error: "Chave secreta do Stripe ausente no servidor.",
    });
  }

  try {
    // 1. Buscar a sessão de checkout no Stripe
    const session = await stripe.checkout.sessions.retrieve(session_id);

    // 2. Verificar o status do pagamento
    if (session.payment_status === "paid") {
      // 3. Extrair o ID do Cliente ou ID do Usuário (metadado)
      // Certifique-se de que 'clientId' foi passado nos metadados ao criar a sessão.
      const clientId = session.metadata ? session.metadata.clientId : null;

      if (!clientId) {
        // Caso o metadado não tenha sido definido
        request.log.error("Sessão Paga, mas clientId ausente no metadado.");
        return reply.code(500).send({
          success: false,
          error:
            "Sessão confirmada, mas ID do cliente não encontrado. Contate o suporte.",
        });
      }

      // 4. Retorno de Sucesso
      return reply.send({
        success: true,
        clientId: clientId,
        message: "Pagamento verificado com sucesso.",
      });
    } else if (session.payment_status === "unpaid") {
      // Pagamento pendente
      return reply.send({
        success: false,
        error: "Pagamento pendente. Por favor, tente novamente mais tarde.",
      });
    } else {
      // Outro status
      return reply.send({
        success: false,
        error: `Pagamento com status desconhecido: ${session.payment_status}`,
      });
    }
  } catch (error) {
    request.log.error("Erro ao verificar sessão do Stripe:", error);
    // Retorna erro interno
    return reply.code(500).send({
      success: false,
      error: "Erro interno ao verificar o pagamento.",
    });
  }
};

export const getClientById = async (
  request: FastifyRequest<{ Params: GetClientParams }>,
  reply: FastifyReply
) => {
  // ... (Código para buscar cliente por ID, sem alterações)
  const result = getClientParamsSchema.safeParse(request.params);
  if (!result.success) {
    return reply.code(400).send({ error: "ID do cliente inválido." });
  }

  const { id } = result.data;

  try {
    const client = await prisma.captureClient.findUnique({
      where: { id: id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        message: true,
        planId: true,
        planName: true,
        planPrice: true,
        planSupportDays: true,
        planFeatures: true,
        currentProgress: true,
        progressMessages: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!client) {
      return reply.code(404).send({ error: "Cliente não encontrado." });
    }

    return reply.code(200).send({ success: true, client });
  } catch (error) {
    console.error("Erro ao buscar cliente por ID:", error);
    return reply.code(500).send({ error: "Erro interno no servidor." });
  }
};

export const updateClientProgress = async (
  request: FastifyRequest<{
    Body: UpdateProgressBody;
    Params: GetClientParams;
  }>,
  reply: FastifyReply
) => {
  // ... (Código para atualizar progresso, sem alterações)
  const paramsResult = getClientParamsSchema.safeParse(request.params);
  const bodyResult = updateProgressSchema.safeParse(request.body);

  if (!paramsResult.success) {
    return reply.code(400).send({ error: "ID do cliente inválido." });
  }
  if (!bodyResult.success) {
    return reply.code(400).send({
      error: "Dados de progresso inválidos.",
      details: bodyResult.error.errors,
    });
  }

  const { id } = paramsResult.data;
  const { currentProgress } = bodyResult.data;

  try {
    const updatedClient = await prisma.captureClient.update({
      where: { id: id },
      data: {
        currentProgress,
      },
    });

    return reply.code(200).send({ success: true, client: updatedClient });
  } catch (error: any) {
    if (error.code === "P2025") {
      return reply.code(404).send({ error: "Cliente não encontrado." });
    }
    console.error("Erro ao atualizar progresso do cliente:", error);
    return reply.code(500).send({ error: "Erro interno no servidor." });
  }
};

export const getClients = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  // ... (Código para buscar todos os clientes, sem alterações)
  try {
    const clients = await prisma.captureClient.findMany({
      orderBy: { createdAt: "desc" },
    });

    return reply.send(clients);
  } catch (error) {
    console.error("Erro ao buscar contatos:", error);
    return reply.code(500).send({ error: "Erro ao buscar contatos." });
  }
};

export const getRegisteredStats = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  // ... (Código para estatísticas, sem alterações)
  const { startDate, endDate } = request.query as {
    startDate?: string;
    endDate?: string;
  };

  try {
    if (startDate && isNaN(Date.parse(startDate))) {
      return reply.code(400).send({ error: "Data de início inválida." });
    }
    if (endDate && isNaN(Date.parse(endDate))) {
      return reply.code(400).send({ error: "Data de término inválida." });
    }

    const where: any = startDate || endDate ? { createdAt: {} } : undefined;

    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) where.createdAt.lte = new Date(endDate);

    const status = await prisma.captureClient.groupBy({
      by: ["status", "createdAt"],
      _count: {
        id: true,
      },
      _sum: {
        projectValue: true,
      },
      orderBy: {
        createdAt: "asc",
      },
      where,
    });

    const monthlyStats: Record<string, any> = {};
    let totalSales = 0;
    let totalClients = 0;

    status.forEach((item: any) => {
      const month = new Date(item.createdAt).toLocaleString("default", {
        month: "long",
        year: "numeric",
      });

      if (!monthlyStats[month]) {
        monthlyStats[month] = {
          CONTACTED: 0,
          CONTACT_SIGNED: 0,
          DROPPED_OUT: 0,
          totalProjectValue: 0,
        };
      }

      monthlyStats[month][item.status] += item._count.id;
      totalClients += item._count.id;

      if (item._sum.projectValue) {
        monthlyStats[month].totalProjectValue += item._sum.projectValue;
        totalSales += item._sum.projectValue;
      }
    });

    return reply.code(200).send({
      stats: monthlyStats,
      totalSales,
      totalClients,
    });
  } catch (error) {
    console.error("Erro ao obter estatísticas:", error);
    return reply.code(500).send({ error: "Erro interno no servidor." });
  }
};

export const forgotPassword = async (
  request: FastifyRequest<{ Body: ForgotPasswordBody }>,
  reply: FastifyReply
) => {
  // ... (Código para esqueci a senha, sem alterações)
  const result = forgotPasswordSchema.safeParse(request.body);
  if (!result.success) {
    return reply.code(400).send({ error: "E-mail inválido." });
  }
  const { email } = result.data;

  try {
    const client = await prisma.captureClient.findUnique({
      where: { email },
    });

    if (!client) {
      console.log(
        `Tentativa de redefinição de senha para e-mail não encontrado: ${email}`
      );
      return reply.code(200).send({
        message:
          "Se o e-mail estiver cadastrado, um link de redefinição de senha será enviado.",
      });
    }

    const newPassword = Math.random().toString(36).slice(-8);
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    await prisma.captureClient.update({
      where: { id: client.id },
      data: { passwordHash },
    });

    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 587,
      auth: {
        user: process.env.USERMAIL,
        pass: process.env.PASSMAIL,
      },
      secure: false,
      tls: { rejectUnauthorized: false },
    });

    const mailOptions = {
      from: process.env.USERMAIL,
      to: email,
      subject: "Redefinição de Senha - The Silva Dev",
      text: `Olá, ${client.name}!\n\nSua senha temporária é: ${newPassword}\nPor favor, use-a para fazer login e altere-a o mais rápido possível.\n\nAtenciosamente,\nEquipe The Silva Dev\n`,
    };

    await transporter.sendMail(mailOptions);

    return reply.code(200).send({
      message:
        "Se o e-mail estiver cadastrado, uma nova senha temporária foi enviada.",
    });
  } catch (error) {
    console.error("Erro na rota de esqueci a senha:", error);
    return reply.code(500).send({ error: "Erro interno no servidor." });
  }
};

export const rollbackClientProgress = async (
  request: FastifyRequest<{
    Body: RollbackProgressBody;
    Params: GetClientParams;
  }>,
  reply: FastifyReply
) => {
  // ... (Código para retroceder progresso, sem alterações)
  const paramsResult = getClientParamsSchema.safeParse(request.params);
  const bodyResult = rollbackProgressSchema.safeParse(request.body);

  if (!paramsResult.success) {
    return reply.code(400).send({ error: "ID do cliente inválido." });
  }
  if (!bodyResult.success) {
    return reply.code(400).send({
      error: "Dados de progresso inválidos.",
      details: bodyResult.error.errors,
    });
  }

  const { id } = paramsResult.data;
  const { stepsToRollback } = bodyResult.data;

  try {
    const client = await prisma.captureClient.findUnique({
      where: { id: id },
      select: { currentProgress: true },
    });

    if (!client) {
      return reply.code(404).send({ error: "Cliente não encontrado." });
    }

    const newProgress = Math.max(0, client.currentProgress - stepsToRollback);

    const updatedClient = await prisma.captureClient.update({
      where: { id: id },
      data: { currentProgress: newProgress },
    });

    return reply.code(200).send({ success: true, client: updatedClient });
  } catch (error: any) {
    if (error.code === "P2025") {
      return reply.code(404).send({ error: "Cliente não encontrado." });
    }
    console.error("Erro ao retroceder progresso do cliente:", error);
    return reply.code(500).send({ error: "Erro interno no servidor." });
  }
};

export const updatePassword = async (
  request: FastifyRequest<{ Body: UpdatePasswordBody }>,
  reply: FastifyReply
) => {
  // ... (Código para atualizar senha, sem alterações)
  const result = updatePasswordSchema.safeParse(request.body);
  if (!result.success) {
    return reply
      .code(400)
      .send({ error: "Dados inválidos.", details: result.error.errors });
  }

  const { clientId, currentPassword, newPassword } = result.data;

  try {
    const client = await prisma.captureClient.findUnique({
      where: { id: clientId },
    });

    if (!client) {
      return reply.code(404).send({ error: "Cliente não encontrado." });
    }

    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      client.passwordHash || ""
    );
    if (!isPasswordValid) {
      return reply.code(401).send({ error: "Senha atual incorreta." });
    }

    const salt = await bcrypt.genSalt(10);
    const newPasswordHash = await bcrypt.hash(newPassword, salt);

    await prisma.captureClient.update({
      where: { id: clientId },
      data: {
        passwordHash: newPasswordHash,
      },
    });

    return reply.code(200).send({ message: "Senha alterada com sucesso." });
  } catch (error) {
    console.error("Erro ao atualizar a senha:", error);
    return reply.code(500).send({ error: "Erro interno do servidor." });
  }
};
