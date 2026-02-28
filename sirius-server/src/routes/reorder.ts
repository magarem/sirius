import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { join, normalize } from "path";
import yaml from "js-yaml";

export const reorderRoutes = new Elysia({ prefix: "/api/admin/reorder" })
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "uma_chave_muito_longa_e_aleatoria_123456",
    })
  )
  .post("/", async ({ body, cookie: { cms_site_context }, set }) => {
    // 1. Blindagem JSON para o Nuxt entender a resposta perfeitamente
    set.headers['content-type'] = 'application/json';

    const { folder, files } = body as { folder: string; files: string[] };
    const site = cms_site_context?.value;
    console.log("🚀 ~ site reorder:", site)

    // 2. Validações Iniciais
    if (!site) {
      set.status = 401;
      return { success: false, error: 'Site não identificado.' };
    }

    if (!folder || !files || !Array.isArray(files)) {
      set.status = 400;
      return { success: false, error: 'Dados inválidos. O array de arquivos é obrigatório.' };
    }

    // 3. Resolução de Caminhos e Segurança
    // Mantendo a lógica de subir uma pasta (..) caso você não esteja usando a variável APPS_ROOT
    const APPS_ROOT = process.env.APPS_ROOT || join(process.cwd(), "..");
    const storageRoot = normalize(join(APPS_ROOT, "storage", site));
    const baseDir = normalize(join(storageRoot, folder));

    // Trava de segurança (Path Traversal)
    if (!baseDir.startsWith(storageRoot)) {
      set.status = 403;
      return { success: false, error: "Acesso negado: Caminho fora do diretório permitido." };
    }

    const orderFilePath = normalize(join(baseDir, '_order.yml'));

    try {
      // 4. Converte o Array JS para formato YAML
      const yamlContent = yaml.dump(files, { 
        indent: 2, 
        lineWidth: -1 // Evita quebra de linha no meio de nomes longos
      });
      
      // 5. Grava o arquivo na velocidade da luz com o Bun
      await Bun.write(orderFilePath, yamlContent);

      return { success: true };
    } catch (error: any) {
      console.error('❌ Erro ao salvar _order.yml:', error);
      set.status = 500;
      return { success: false, error: 'Erro de sistema ao salvar a ordenação.' };
    }
  });