import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { readdir, stat, rm, unlink } from "fs/promises";
import { join, normalize } from "path";
import matter from "gray-matter";
import yaml from "js-yaml";

export const storageRoutes = new Elysia({ prefix: "/api/admin/storage" })
  .use(
    jwt({
      name: "jwt",
      secret:
        process.env.JWT_SECRET || "uma_chave_muito_longa_e_aleatoria_123456",
    }),
  )
  
  // ==========================================
  // 1. MIDDLEWARE GLOBAL (Público e Privado)
  // ==========================================
  .derive(({ cookie: { cms_site_context }, request, query }) => {
    return {
      // Prioridade: Cookie > Header do Nuxt > Query Param (Fallback)
      activeSite: cms_site_context?.value || request.headers.get("x-cms-site") || query.site
    }
  })

  // ==========================================
  // 2. ROTAS PÚBLICAS (Abaixo não exige login)
  // ==========================================
  .get("/", async ({ query, activeSite, set }) => {
    set.headers["content-type"] = "application/json";

    // Usando o activeSite que veio do middleware
    const site = activeSite;
    const folder = query.folder ? String(query.folder) : "";
    const file = query.file ? String(query.file) : null;
    console.log("🚀 ~ file:", file)

    if (!site) {
      set.status = 400;
      return {
        error: "Parâmetros inválidos. Site não identificado.",
      };
    }

    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const baseDir = normalize(join(APPS_ROOT, "storage", String(site)));
    const targetDir = normalize(join(baseDir, folder));

    if (!targetDir.startsWith(baseDir)) {
      set.status = 403;
      return { error: "Acesso negado." };
    }

    try {
      await stat(targetDir);
    } catch {
      set.status = 404;
      return { error: "Pasta não encontrada" };
    }

    if (file) {
      const filePath = normalize(join(targetDir, file));
      if (!filePath.startsWith(baseDir)) {
        set.status = 403;
        return { error: "Acesso negado." };
      }
      const bunFile = Bun.file(filePath);
      if (!(await bunFile.exists())) {
        set.status = 404;
        return { error: "Arquivo não encontrado" };
      }
      return { name: file, content: await bunFile.text() };
    }

    try {
      const rawItems = await readdir(targetDir, { withFileTypes: true });
      const hasCollectionMarker = rawItems.some((i) => i.name === ".collection");
      const subDirectories = rawItems.filter((i) => i.isDirectory());
      let folderType = "folder";

      if (hasCollectionMarker) {
        folderType = "collection";
      } else if (
        subDirectories.length === 0 &&
        rawItems.some((i) => i.name === "_index.md")
      ) {
        folderType = "page";
      }

      const processedFiles = await Promise.all(
        rawItems.map(async (item) => {
          const isDirectory = item.isDirectory();
          let metadata: any = {
            title: item.name,
            isDir: false,
            isCollection: false,
          };

          if (isDirectory) {
            const subPath = join(targetDir, item.name);
            const isCommonDir = await Bun.file(join(subPath, ".isDirFlag")).exists();
            const isCollection =
              (await Bun.file(join(subPath, ".collection")).exists()) ||
              (await Bun.file(join(subPath, ".collection.json")).exists());

            const indexMdPath = join(subPath, "_index.md");
            let displayTitle = item.name;
            const indexFile = Bun.file(indexMdPath);

            if (await indexFile.exists()) {
              try {
                const fileContent = await indexFile.text();
                const { data } = matter(fileContent);
                if (data.title) displayTitle = data.title;
              } catch (e) {}
            }

            metadata = {
              title: displayTitle,
              isDir: isCommonDir,
              isCollection: isCollection,
            };
          }

          return {
            name: item.name,
            path: folder === "content" ? item.name : `${folder}/${item.name}`,
            isDirectory,
            data: metadata,
          };
        })
      );

      const cleanFiles = processedFiles.filter(
        (f) => ![".DS_Store", "_order.yml", "_order.json", "_schema.json"].includes(f.name)
      );

      let orderList: string[] = [];
      const ymlOrderFile = Bun.file(join(targetDir, "_order.yml"));
      const jsonOrderFile = Bun.file(join(targetDir, "_order.json"));

      try {
        if (await ymlOrderFile.exists()) {
          const fileContent = await ymlOrderFile.text();
          const parsed = yaml.load(fileContent);
          if (Array.isArray(parsed)) orderList = parsed;
        } else if (await jsonOrderFile.exists()) {
          const fileContent = await jsonOrderFile.text();
          orderList = JSON.parse(fileContent);
        }
      } catch (e) {
        console.warn("Erro ao ler ordem:", e);
      }

      cleanFiles.sort((a, b) => {
        const indexA = orderList.indexOf(a.name);
        const indexB = orderList.indexOf(b.name);
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;
        if (a.isDirectory === b.isDirectory)
          return a.name.localeCompare(b.name);
        return a.isDirectory ? -1 : 1;
      });

      return { type: folderType, files: cleanFiles };
    } catch (error: any) {
      set.status = 500;
      return { error: error.message };
    }
  })

  // ==========================================
  // 3. BARREIRA DE AUTENTICAÇÃO (Muro de Fogo)
  // ==========================================
  .derive(async ({ jwt, cookie: { auth_token }, set }) => {
    if (!auth_token.value) {
      set.status = 401;
      throw new Error("Não autorizado. Faça login para acessar o painel.");
    }
    const profile = await jwt.verify(auth_token.value);
    if (!profile) {
      set.status = 401;
      throw new Error("Sessão expirada ou token inválido.");
    }
    return { user: profile }; // Daqui para baixo, todas as rotas têm acesso a `user`
  })

  // ==========================================
  // 4. ROTAS PROTEGIDAS (Abaixo exige login)
  // ==========================================
  .post("/", async ({ body, activeSite, set }) => {
    set.headers["content-type"] = "application/json";

    const payload = body as { folder?: string; file?: string; content?: string; site?: string };
    const site = activeSite || payload.site;
    const { folder, file, content } = payload;

    if (!site || !folder || !file) {
      set.status = 400;
      return { error: "Parâmetros site, folder e file são obrigatórios." };
    }

    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const baseDir = normalize(join(APPS_ROOT, "storage", String(site)));
    const targetPath = normalize(join(baseDir, folder, file));

    if (!targetPath.startsWith(baseDir)) {
      set.status = 403;
      return { error: "Acesso negado: Caminho inválido." };
    }

    try {
      await Bun.write(targetPath, content || "");
      return { success: true, path: targetPath };
    } catch (err: any) {
      set.status = 500;
      return { error: "Erro ao salvar o ficheiro: " + err.message };
    }
  })
  
  .delete("/", async ({ body, activeSite, set }) => {
    const payload = body as { folder?: string; file?: string; path?: string };
    const site = activeSite;
    const { folder, file, path } = payload;

    if (!site) {
      set.status = 400;
      return { error: "Parâmetro 'site' é obrigatório." };
    }

    if (!folder && !file && !path) {
      set.status = 400;
      return {
        error: "Envie pelo menos um identificador: 'folder', 'file' ou 'path'.",
      };
    }

    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const baseDir = normalize(join(APPS_ROOT, "storage", String(site)));
    const filePath = path ? normalize(join(baseDir, path)) : normalize(join(baseDir, folder, file));

    if (!filePath.startsWith(baseDir)) {
      set.status = 403;
      return { error: "Acesso negado: Caminho inválido." };
    }

    try {
      const stats = await stat(filePath);
      if (stats.isDirectory()) {
        await rm(filePath, { recursive: true, force: true });
      } else {
        await unlink(filePath);
      }
      return { success: true };
    } catch (err: any) {
      if (err.code === "ENOENT") {
        set.status = 404;
        return { error: "Arquivo ou pasta não encontrado no disco." };
      }
      set.status = 500;
      return { error: "Erro ao deletar: " + err.message };
    }
  })
  
  .post("/reorder", async ({ body, activeSite, set }) => {
    set.headers["content-type"] = "application/json";
    const payload = body as { folder?: string; files?: string[] };
    const site = activeSite;
    const { folder, files } = payload;

    if (!site || typeof folder !== "string" || !Array.isArray(files)) {
      set.status = 400;
      return {
        error: "Dados inválidos. Faltam parâmetros ou o formato está incorreto.",
      };
    }

    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const baseDir = normalize(join(APPS_ROOT, "storage", String(site)));
    const targetDir = normalize(join(baseDir, folder));

    if (!targetDir.startsWith(baseDir)) {
      set.status = 403;
      return { error: "Acesso negado: Caminho inválido." };
    }

    const orderFilePath = normalize(join(targetDir, "_order.yml"));

    try {
      const yamlContent = yaml.dump(files, { indent: 2, lineWidth: -1 });
      await Bun.write(orderFilePath, yamlContent);
      return { success: true };
    } catch (error: any) {
      set.status = 500;
      return { error: "Erro ao salvar _order.yml: " + error.message };
    }
  });