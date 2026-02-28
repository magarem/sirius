import { Elysia } from "elysia";
import { join, normalize, extname } from "path";
import { parseMarkdown } from "@nuxtjs/mdc/runtime";
import { parse as parseToml } from "smol-toml";
import yaml from "js-yaml";

export const contentRoutes = new Elysia({ prefix: "/api/content" })
  // --- MIDDLEWARE DE IDENTIFICAÇÃO DO SITE ---
  .derive(({ cookie: { cms_site_context }, request }) => {
    return {
      // Prioridade: 1. Cookie do CMS | 2. Header do Site Público
      activeSite: cms_site_context?.value || request.headers.get("x-cms-site")
    }
  })
  // O asterisco (*) captura todo o caminho após /api/content/ (ex: blog/minha-postagem)
  // --- CORREÇÃO: Puxar o 'activeSite' nos argumentos ---
  .get("/*", async ({ params, query, activeSite, set }) => {
    
    // 1. Tratamento do Slug
    let slug = params["*"] || "index";
    slug = slug.replace(/\/+$/, ""); 
    if (slug === "") slug = "index";

    // 2. Parâmetros de contexto
    const isPreview = query.preview === "true";
    
    // --- CORREÇÃO: Usar a variável mágica do middleware ---
    const site = activeSite; 
    console.log("🚀 ~ site:", site)

    // Bloqueia acesso se o site não for identificado (Evita ler pastas globais sem querer)
    if (!site) {
      set.status = 400;
      return { error: "Contexto do site ausente (Header x-cms-site ou Cookie não encontrados)." };
    }

    // Usar process.cwd() garante que funcione bem localmente ou no servidor
    const APPS_ROOT = process.env.APPS_ROOT || process.cwd();

    // =====================================================================
    // MODO 1: PRODUÇÃO (Lê da pasta DATA)
    // =====================================================================
    if (!isPreview) {
      // A pasta data fica dentro do APPS_ROOT/data/[nome-do-site]
      const dataDir = normalize(join(APPS_ROOT, "storage", site, "data"));
      console.log("🚀 ~ dataDir:", dataDir)
      
      const possiblePaths = [
        join(dataDir, `${slug}.json`),
        join(dataDir, slug, "index.json"),
        join(dataDir, slug, "_index.json"),
      ];

      for (const p of possiblePaths) {
        console.log("🚀 ~ p:", p)
        if (!p.startsWith(dataDir)) continue; // Segurança contra Path Traversal

        const file = Bun.file(p);
        if (await file.exists()) {
          console.log("🚀 ~ Encontrado arquivo de conteúdo em produção:", file)
          try {
            const content = await file.text();
            const jsonContent = JSON.parse(content);

            if (jsonContent.data) {
              return {
                data: jsonContent.data,
                body: jsonContent.body, 
                _path: slug === "index" ? "/" : `/${slug}`,
                _source: "cms-compiled",
              };
            }

            return {
              data: jsonContent,
              markdownString: null,
              _path: slug === "index" ? "/" : `/${slug}`,
              _source: "json-raw",
            };
          } catch (e) {
            console.error(`Erro ao fazer parse do JSON em ${p}:`, e);
            continue;
          }
        }
      }

      set.status = 404;
      return { message: "Página não encontrada" };
    }

    // =====================================================================
    // MODO 2: PREVIEW (Lê da pasta STORAGE/CONTENT e faz o parse na hora)
    // =====================================================================
    const storageDir = normalize(join(APPS_ROOT, "storage", site, "content"));

    const possiblePaths = [
      join(storageDir, `${slug}.json`),
      join(storageDir, slug, "_index.json"),
      join(storageDir, slug, "_index.toml"),
      join(storageDir, slug, "_index.yml"),
      join(storageDir, slug, "_index.yaml"),
      join(storageDir, slug, "_index.md"),
      ...(slug === "index" ? [join(storageDir, "_index.toml"), join(storageDir, "_index.md")] : []),
      join(storageDir, `${slug}.md`),
      join(storageDir, slug, "index.md"),
    ];

    for (const p of possiblePaths) {
      if (!p.startsWith(storageDir)) continue; // Segurança

      const file = Bun.file(p);
      
      if (await file.exists()) {
        try {
          const rawContent = await file.text();
          const ext = extname(p).toLowerCase();

          let resultData: any = {};
          let resultBody = null;

          if (ext === ".json") {
            resultData = JSON.parse(rawContent);
          } else if (ext === ".toml") {
            resultData = parseToml(rawContent);
          } else if (ext === ".yml" || ext === ".yaml") {
            resultData = yaml.load(rawContent);
          } else {
            // MARKDOWN: Geração da AST pelo MDC
            const parsed = await parseMarkdown(rawContent, {
              toc: { depth: 2, searchDepth: 2 },
            });

            resultData = parsed.data;
            resultBody = parsed.body;
          }

          return {
            data: resultData || {},
            body: resultBody,
            _path: slug === "index" ? "/" : `/${slug}`,
            _source: "preview",
            _extension: ext.replace(".", ""),
          };
        } catch (e) {
          console.error(`Erro ao processar arquivo de preview ${p}:`, e);
          continue;
        }
      }
    }

    set.status = 404;
    return { message: "Página/Rascunho não encontrado." };
  });