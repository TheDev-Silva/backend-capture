import Fastify, { fastify } from "fastify";
import cors from "@fastify/cors";
import { clientRoutes } from "./routes/clientsRoutes";
import * as dotenv from "dotenv";

dotenv.config();

const app = Fastify();

app.addContentTypeParser(
  "application/json",
  { parseAs: "string" },
  function (req, body, done) {
    // Só usa este parser se for a rota do webhook
    if (req.url === "/stripe-webhook") {
      done(null, body);
    } else {
      try {
        const json = JSON.parse(body as string);
        done(null, json);
      } catch (err) {
        done(err as Error, undefined);
      }
    }
  }
);

// Registra o CORS
app.register(cors, {
  origin: ["http://localhost:3000", "www.thesilvadev.com.br"],
  methods: ["GET", "POST", "PUT", "DELETE"],
  allowedHeaders: ["content-type", "Authorization"],
  credentials: true,
});

// Registra as rotas
app.get("/", async (req, reply) => {
  return { message: "API funcionando!" };
});

app.register(clientRoutes);

// Exporta como uma função para Vercel
/* export default async (req: any, res: any) => {
    await fastify.ready();
    fastify.server.emit('request', req, res);
}; */

// Exporta como uma função que Vercel pode entender
export default async (req: any, res: any) => {
  try {
    // Certifica-se de que o Fastify está pronto para processar as requisições
    await app.ready();
    // Encaminha a requisição para o servidor Fastify
    app.server.emit("request", req, res);
  } catch (err) {
    // Em caso de erro, envia uma resposta diretamente
    res.statusCode = 500;
    res.end("Internal Server Error");
    console.error(err);
  }
};

// Inicia o servidor
app.listen({ port: 3333, host: "0.0.0.0" }, (err, address) => {
  if (err) {
    console.error(err);
    process.exit(1);
  }
  console.log(`Server listening at ${address}`);
});

// Somente inicializa o servidor se não estiver rodando no Vercel
/* if (process.env.VERCEL !== '1') {
  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3333;
  fastify.listen({ port, host: '0.0.0.0' }, (err, address) => {
    if (err) {
      console.error(err);
      process.exit(1);
    }
    console.log(`Server listening at ${address}`);
  });
} */
