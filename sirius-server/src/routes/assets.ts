import { Elysia } from "elysia";
import { join, normalize } from "path";

export const assetsRoutes = new Elysia({ prefix: "/assets" })
  .derive(({ cookie: { cms_site_context }, request }) => {
    return {
      // Unificamos aqui a detecção
      activeSite: cms_site_context?.value || request.headers.get("x-cms-site")
    }
  })  
  .get("/*", async ({ params, query, activeSite, set }) => {
    const wildcardPath = params["*"];
    
    if (!wildcardPath) {
      set.status = 400;
      return { error: "Caminho inválido" };
    }

    const decodedPath = decodeURIComponent(wildcardPath);
    const isPreview = query.preview === "true";

    // --- AQUI ESTÁ A MUDANÇA ---
    // Usamos o activeSite vindo do derive. Se não houver, tentamos a query (fallback raro)
    const siteId = activeSite || query.site;
    console.log("🚀 ~ siteId:", siteId)

    if (!siteId) {
      set.status = 400;
      return { error: "Site não identificado (Header x-cms-site ou Cookie ausentes)" };
    }

    const APPS_ROOT = process.env.APPS_ROOT || process.cwd();
    console.log("🚀 ~ process.cwd():", process.cwd())
    // Apontamos para a pasta de conteúdo do site identificado
    const storageRoot = normalize(join(APPS_ROOT, "storage", String(siteId), "content"));
    const filePath = normalize(join(storageRoot, decodedPath));
    console.log("🚀 ~ filePath:", filePath)

    // Segurança contra Path Traversal
    if (!filePath.startsWith(storageRoot)) {
      set.status = 403;
      return { error: "Acesso negado." };
    }

    const file = Bun.file(filePath);

    if (!(await file.exists())) {
      set.status = 404;
      return { error: "Arquivo não encontrado" };
    }

    // Cache Control
    if (isPreview) {
      set.headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
    } else {
      set.headers["Cache-Control"] = "public, max-age=86400";
    }

    return file;
  });