import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { rename, mkdir, stat } from "fs/promises";
import { join, normalize, dirname, basename, resolve } from "path";

const sanitizeFilename = (filename: string) => {
  return filename
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w\-\.]/g, '')
    .replace(/\-\-+/g, '-');
}

export const renameRoutes = new Elysia({ prefix: "/api/admin/rename" })
  .use(jwt({ name: "jwt", secret: process.env.JWT_SECRET || "uma_chave_muito_longa_e_aleatoria_123456" }))
  .post("/", async ({ body, cookie: { cms_site_context }, set }) => {
    set.headers['content-type'] = 'application/json';
    
    const { oldname, newname } = body as { oldname: string, newname: string };
    const site = cms_site_context?.value;

    if (!site || !oldname || !newname) {
      set.status = 400;
      return { success: false, error: 'Parâmetros insuficientes' };
    }

    const newDir = dirname(newname);
    const sanitizedBase = sanitizeFilename(basename(newname));
    const finalNewName = join(newDir, sanitizedBase);

    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const storageRoot = normalize(join(APPS_ROOT, 'storage', site));
    const oldPath = normalize(join(storageRoot, oldname));
    const newPath = normalize(join(storageRoot, finalNewName));

    if (!oldPath.startsWith(storageRoot) || !newPath.startsWith(storageRoot)) {
      set.status = 403;
      return { success: false, error: 'Acesso negado' };
    }

    try {
      await rename(oldPath, newPath);
      return { success: true, oldname, newname: finalNewName };
    } catch (error: any) {
      set.status = 500;
      return { success: false, error: error.message };
    }
  });