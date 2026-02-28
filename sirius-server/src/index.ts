import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";

import { authRoutes } from "./routes/auth";
import { storageRoutes } from "./routes/storage";
import { uploadRoutes } from "./routes/upload";
import { schemaRoutes } from "./routes/schema";
import { contentRoutes } from "./routes/content"; // Ative se este arquivo existir separadamente
import { mkdirRoutes } from "./routes/mkdir";
import { renameRoutes } from "./routes/rename";
import { assetsRoutes } from "./routes/assets";
import { publishRoutes } from "./routes/publish";
import { reorderRoutes } from "./routes/reorder";
import { superlistRoutes } from "./routes/superlist";
const app = new Elysia()
  .use(
    cors({
      origin: true, // Em desenvolvimento, permite o localhost:3000
      credentials: true, // ESSENCIAL para os cookies funcionarem entre portas diferentes
      allowedHeaders: ["Content-Type", "Authorization", 'x-cms-site'],
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"], // Garante que o DELETE do storage funcione
    })
  )
  // Agrupamento das rotas
  .use(authRoutes)
  .use(storageRoutes)
  .use(uploadRoutes)
  .use(schemaRoutes)
  .use(mkdirRoutes)    // <-- Adicionado
  .use(renameRoutes)   // <-- Adicionado
  .use(assetsRoutes)
  .use(publishRoutes)
  .use(reorderRoutes)
  .use(superlistRoutes)
  .use(contentRoutes) 
  .listen(8080);

console.log(`🦊 Sirius Server (Core Engine) rodando na porta ${app.server?.port}`);