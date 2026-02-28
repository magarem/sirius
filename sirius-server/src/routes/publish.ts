import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { readdir, rm, mkdir, access, stat, copyFile } from "node:fs/promises";
import { join, normalize, dirname, relative, sep } from "node:path";
import { parseMarkdown } from "@nuxtjs/mdc/runtime"; 
import { parse } from "smol-toml";

export const publishRoutes = new Elysia({ prefix: "/api/admin/publish" })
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
  .post("/", async ({ body, cookie: { cms_site_context }, set }) => {
    set.headers['content-type'] = 'application/json';

    const payload = body as { site?: string };
    const site = cms_site_context?.value || payload.site;

    if (!site) {
      set.status = 400;
      return { success: false, error: "Site obrigatório." };
    }

    // --- 0. CONFIGURAÇÃO DE CAMINHOS ---
    const APPS_ROOT = process.env.APPS_ROOT || process.cwd(); 
    const SOURCE_ROOT = normalize(join(APPS_ROOT, 'storage', site, 'content')); 
    const DEST_ROOT = normalize(join(APPS_ROOT, 'storage', site, 'data'));
    
    const stats = { processed: 0, copiedOrders: 0, copiedJson: 0, copiedImages: 0, errors: 0 };
    const versions: Record<string, number> = {};

    try {
      // --- 1. LIMPEZA (NUKE) ---
      try {
        await rm(DEST_ROOT, { recursive: true, force: true });
        await mkdir(DEST_ROOT, { recursive: true });
      } catch (e: any) {
        console.error('Aviso na limpeza:', e.message);
      }

      // --- 2. CRAWLER (Buscar arquivos) ---
      async function getFiles(dir: string): Promise<string[]> {
        const dirents = await readdir(dir, { withFileTypes: true });
        const files = await Promise.all(dirents.map((dirent) => {
          const res = join(dir, dirent.name);
          return dirent.isDirectory() ? getFiles(res) : res;
        }));
        return Array.prototype.concat(...files);
      }

      try {
        await access(SOURCE_ROOT);
      } catch {
        set.status = 404;
        return { success: false, error: `Pasta Content não encontrada: ${SOURCE_ROOT}` };
      }

      const allFiles = await getFiles(SOURCE_ROOT);
      
      const mdFiles = allFiles.filter(f => f.endsWith('.md'));
      const tomlFiles = allFiles.filter(f => f.endsWith('.toml'));
      const orderFiles = allFiles.filter(f => f.endsWith('_order.yml'));
      const jsonFiles = allFiles.filter(f => f.endsWith('.json')); 
      
      const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.ico', '.bmp'];
      const imageFiles = allFiles.filter(f => {
          const ext = f.toLowerCase().slice(f.lastIndexOf('.'));
          return imageExtensions.includes(ext);
      });

      // --- 3. COMPILAÇÃO (TOML -> JSON) ---
      for (const filePath of tomlFiles) {
        try {
          const rawContent = await Bun.file(filePath).text();
          const parsedToml = parse(rawContent); 
          
          const relPath = relative(SOURCE_ROOT, filePath);
          const destFile = join(DEST_ROOT, relPath.replace('.toml', '.json'));

          const fileStat = await stat(filePath);
          const keyName = relPath.replace('.toml', '').split(sep).join('/');
          versions[keyName] = fileStat.mtime.getTime();

          // Bun.write cria as pastas pais automaticamente!
          await Bun.write(destFile, JSON.stringify(parsedToml, null, 2));
          stats.processed++; 
        } catch (err) {
          console.error(`Erro compilando TOML ${filePath}:`, err);
          stats.errors++;
        }
      }

      // --- 4. COMPILAÇÃO (MARKDOWN -> AST JSON) ---
      for (const filePath of mdFiles) {
        try {
          const fileStat = await stat(filePath);
          const lastModified = fileStat.mtime.getTime(); 

          const rawContent = await Bun.file(filePath).text();
          const relPath = relative(SOURCE_ROOT, filePath);
          const normalizedRelPath = relPath.split(sep).join('/');

          let keyName = normalizedRelPath.replace('.md', '');
          if (keyName.endsWith('_index')) keyName = keyName.replace('_index', 'index');
          versions[keyName] = lastModified;

          // MDC Parse
          const parsedAST = await parseMarkdown(rawContent, { 
              toc: { depth: 2, searchDepth: 2 } 
          });
          
          let webPath = normalizedRelPath.replace('.md', '');
          if (webPath.endsWith('/_index')) webPath = webPath.substring(0, webPath.length - 7);
          else if (webPath.endsWith('/index')) webPath = webPath.substring(0, webPath.length - 6);
          else if (webPath === '_index' || webPath === 'index') webPath = ''; 
          if (!webPath.startsWith('/')) webPath = '/' + webPath;
          if (webPath === '') webPath = '/';
          
          const finalJsonObj = {
            data: parsedAST.data || {},
            body: parsedAST.body, 
            _id: `content:${site}:${normalizedRelPath}`,
            _path: webPath
          };
          
          let destFileName = relPath;
          if (destFileName.endsWith('_index.md')) {
              destFileName = destFileName.replace('_index.md', 'index.json');
          } else {
              destFileName = destFileName.replace('.md', '.json');
          }

          const destFile = join(DEST_ROOT, destFileName);
          
          await Bun.write(destFile, JSON.stringify(finalJsonObj, null, 2));
          stats.processed++;
        } catch (err) {
          console.error(`Erro compilando MD ${filePath}:`, err);
          stats.errors++;
        }
      }

      // --- 5. CÓPIA DE ARQUIVOS AUXILIARES ---
      const auxFiles = [...jsonFiles, ...orderFiles];
      for (const filePath of auxFiles) {
        try {
          const relPath = relative(SOURCE_ROOT, filePath);
          const destFile = join(DEST_ROOT, relPath);
          
          if (filePath.endsWith('.json')) {
              const normalizedRelPath = relPath.split(sep).join('/');
              const keyName = normalizedRelPath.replace('.json', '');
              if (!versions[keyName]) {
                  const s = await stat(filePath);
                  versions[keyName] = s.mtime.getTime();
              }
          }

          // Para copyFile ainda precisamos garantir a pasta
          await mkdir(dirname(destFile), { recursive: true });
          await copyFile(filePath, destFile);
          
          if (filePath.endsWith('_order.yml')) stats.copiedOrders++;
          else stats.copiedJson++;

        } catch (err) {
          console.error(`Erro copiando auxiliar ${filePath}:`, err);
        }
      }

      // --- 6. CÓPIA DE IMAGENS ---
      for (const filePath of imageFiles) {
          try {
              const relPath = relative(SOURCE_ROOT, filePath);
              const destFile = join(DEST_ROOT, relPath);
              
              await mkdir(dirname(destFile), { recursive: true });
              await copyFile(filePath, destFile);
              stats.copiedImages++;
          } catch (err) {
              console.error(`Erro copiando imagem ${filePath}:`, err);
              stats.errors++;
          }
      }

      // --- 7. MANIFESTO ---
      await Bun.write(
        join(DEST_ROOT, '_meta.json'), 
        JSON.stringify(versions, null, 2)
      );

      console.log(`✅ Compilação concluída: ${site} -> storage/${site}/data`);
      return { success: true, details: stats };

    } catch (error: any) {
      console.error(error);
      set.status = 500;
      return { success: false, error: "Erro de sistema durante a compilação: " + error.message };
    }
  });