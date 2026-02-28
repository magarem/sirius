import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { mkdir, copyFile } from "fs/promises";
import { join, normalize, resolve } from "path";

export const mkdirRoutes = new Elysia({ prefix: "/api/admin/mkdir" })
  .use(jwt({ name: "jwt", secret: process.env.JWT_SECRET || "uma_chave_muito_longa_e_aleatoria_123456" }))
 
  .post("/", async ({ body, cookie: { cms_site_context }, set }) => {
    set.headers['content-type'] = 'application/json';
    
    const { name, folder } = body as { name: string, folder: string };
    const site = cms_site_context?.value;

    if (!site || !name) {
      set.status = 400;
      return { success: false, error: 'Parâmetros inválidos' };
    }

    // 1. Sanitizar o nome (Slugify)
    const safeName = name.toString().toLowerCase().trim()
      .replace(/\s+/g, '-')
      .replace(/[^\w\-]+/g, '')
      .replace(/\-\-+/g, '-');

    if (!safeName) {
      set.status = 400;
      return { success: false, error: 'Nome de pasta inválido' };
    }

    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const parentPath = normalize(join(APPS_ROOT, 'storage', site, folder));
    const targetPath = join(parentPath, safeName);

    try {
      // 2. Criar a pasta
      await mkdir(targetPath, { recursive: true });
      
      // 3. Lógica de Herança de Schema
      try {
        const sourceSchema = join(parentPath, '_schema.json');
        const destSchema = join(targetPath, '_schema.json');
        await copyFile(sourceSchema, destSchema);
      } catch {
        // Ignora se não houver schema na pasta pai
      }

      return { success: true, folderName: safeName };
    } catch (error: any) {
      set.status = 500;
      return { success: false, error: error.message };
    }
  });