import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { readFile, stat } from "fs/promises";
import { join, normalize, dirname, resolve } from "path";

export const schemaRoutes = new Elysia({ prefix: "/api/admin/schema" })
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "uma_chave_muito_longa_e_aleatoria_123456",
    })
  )
  .derive(async ({ jwt, cookie: { auth_token }, set }) => {
    if (!auth_token.value) {
      set.status = 401;
      throw new Error("Não autorizado.");
    }
    const profile = await jwt.verify(auth_token.value);
    if (!profile) {
      set.status = 401;
      throw new Error("Sessão expirada.");
    }
    return { user: profile };
  })
  .get("/", async ({ query, set }) => {
    // Força o Nuxt a interpretar como Objeto JSON
    set.headers['content-type'] = 'application/json';

    const { site, folder, schema } = query;

    if (!site || !schema) {
      return { types: {}, mapping: {} };
    }

    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const siteRoot = normalize(join(APPS_ROOT, "storage", String(site)));
    const schemaStr = String(schema);

    // --- LÓGICA 1: CAMINHO DIRETO ---
    if (schemaStr.includes("/") || schemaStr.endsWith(".json")) {
      const relativePath = schemaStr.startsWith("/") ? schemaStr.substring(1) : schemaStr;
      const finalPath = relativePath.endsWith(".json") ? relativePath : `${relativePath}.json`;
      const absoluteSchemaPath = normalize(join(siteRoot, finalPath));

      // Segurança: Não deixa sair do storage do site
      if (!absoluteSchemaPath.startsWith(siteRoot)) {
        set.status = 403;
        return { error: "Acesso negado ao schema solicitado." };
      }

      try {
        const fileContent = await readFile(absoluteSchemaPath, "utf-8");
        return JSON.parse(fileContent);
      } catch (e: any) {
        console.error("❌ Erro ao ler schema direto:", e.message);
        return { types: {}, mapping: {}, error: "Schema not found at specific path" };
      }
    }

    // --- LÓGICA 2: BUBBLING UP (HIERARQUIA) ---
    let currentPath = String(folder || "").replace("/_index.md", "");
    let foundSchema = null;

    // Loop de busca ascendente
    while (currentPath !== "." && currentPath !== "/") {
      const potentialSchemaPath = join(siteRoot, currentPath, "_schemas", schemaStr + ".json");

      try {
        await stat(potentialSchemaPath);
        const fileContent = await readFile(potentialSchemaPath, "utf-8");
        foundSchema = JSON.parse(fileContent);
        console.log("✅ Schema encontrado em:", potentialSchemaPath);
        break;
      } catch (e) {
        // Sobe um nível
        const parent = dirname(currentPath);
        if (parent === currentPath) break;
        // Se sair da pasta content, para a busca (opcional, dependendo da sua estrutura)
        if (!currentPath.includes("content") && parent !== "content") break;
        currentPath = parent;
      }
    }

    if (foundSchema) {
      return foundSchema;
    } else {
      console.log("❌ Schema não encontrado na hierarquia.");
      return { types: {}, mapping: {}, error: "Schema not found in hierarchy" };
    }
  });