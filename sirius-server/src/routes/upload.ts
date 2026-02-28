import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { join, normalize, extname, basename } from "path";

export const uploadRoutes = new Elysia({ prefix: "/api/admin/upload" })
  // ---------------------------------------------------------
  // 1. O CADEADO DE SEGURANÇA (Igual ao do Storage)
  // ---------------------------------------------------------
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "uma_chave_muito_longa_e_aleatoria_123456",
    })
  )
  .derive(async ({ jwt, cookie: { auth_token }, set }) => {
    if (!auth_token.value) {
      set.status = 401;
      throw new Error("Não autorizado. Faça login para fazer uploads.");
    }
    const profile = await jwt.verify(auth_token.value);
    if (!profile) {
      set.status = 401;
      throw new Error("Sessão expirada.");
    }
    return { user: profile };
  })

  // ---------------------------------------------------------
  // 2. POST /: Recebe o FormData e salva no disco
  // ---------------------------------------------------------
  .post("/", async ({ body, query, cookie: { cms_site_context }, set }) => {
    // 1. LER PARAMETROS (A prioridade é o cookie, mas aceita da query como fallback)
    const site = cms_site_context?.value || query.site;
    const targetFolder = (query.folder as string) || "images";

    if (!site) {
      set.status = 400;
      return { error: "Site não especificado" };
    }

    // 2. LER O ARQUIVO (No Elysia, basta procurar qual campo do body é um File)
    // O seu Nuxt provavelmente envia um FormData com um campo 'file' ou array de 'files'
    let uploadedFile: File | null = null;
    
    // Procura o primeiro arquivo dentro do FormData enviado
    for (const key in body as Record<string, any>) {
      const item = (body as any)[key];
      if (item instanceof File) {
        uploadedFile = item;
        break;
      } else if (Array.isArray(item) && item[0] instanceof File) {
        uploadedFile = item[0];
        break;
      }
    }

    if (!uploadedFile || !uploadedFile.name) {
      set.status = 400;
      return { error: "Nenhum arquivo enviado ou arquivo sem nome" };
    }

    // 3. DEFINIR CAMINHO DE DESTINO E SEGURANÇA
    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const storageRoot = normalize(join(APPS_ROOT, "storage", site));
    const uploadDir = normalize(join(storageRoot, targetFolder));

    if (!uploadDir.startsWith(storageRoot)) {
      set.status = 403;
      return { error: "Acesso negado: Tentativa de upload fora da pasta permitida." };
    }

    // 4. SANITIZAR O NOME DO ARQUIVO
    const ext = extname(uploadedFile.name).toLowerCase();
    const nameBody = basename(uploadedFile.name, ext)
      .replace(/[^a-zA-Z0-9\-_]/g, "-")
      .toLowerCase();
    const safeFilename = `${nameBody}${ext}`;

    const filePath = normalize(join(uploadDir, safeFilename));

    try {
      // 5. SALVAR O ARQUIVO
      // Bun.write aceita o objeto File diretamente e cria as subpastas automaticamente!
      await Bun.write(filePath, uploadedFile);

      // 6. RETORNO INTELIGENTE PARA O EDITOR (Mantendo sua lógica original)
      let publicPath = safeFilename;
      
      if (!String(targetFolder).startsWith("content")) {
        publicPath = `/${targetFolder}/${safeFilename}`;
      }

      return {
        success: true,
        path: publicPath, 
        filename: safeFilename,
        folder: targetFolder,
      };
    } catch (err: any) {
      console.error("Erro no upload:", err);
      set.status = 500;
      return { error: "Erro ao salvar o arquivo no servidor." };
    }
  });