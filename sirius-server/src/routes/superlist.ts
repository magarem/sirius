import { Elysia, t } from "elysia";
import { readdir, stat } from "node:fs/promises";
import { join, normalize } from "node:path";
import matter from "gray-matter";

export const superlistRoutes = new Elysia({ prefix: "/api/admin/superlist" })
  // Middleware para identificar o site (Cookie do CMS ou Header do Site)
  .derive(({ cookie: { cms_site_context }, request }) => {
    return {
      activeSite: cms_site_context?.value || request.headers.get("x-cms-site")
    };
  })
  .get("/", async ({ query, activeSite, set }) => {
    const site = activeSite;
    console.log("🚀 ~ site:", site)
    const includeIndex = query.includeIndex === 'true';
    let section = query.section || query.folder;
    
    // Limpeza da string da seção
    section = String(section || '').replace(/^content\/?/, '').replace(/^\//, '');

    if (!site || !section) {
      return [];
    }

    const APPS_ROOT = process.env.APPS_ROOT || process.cwd();
    // No Sirius unificado, buscamos sempre na pasta 'content' do storage do site
    const targetDir = normalize(join(APPS_ROOT, 'storage', site, 'content', section));

    try {
      // Verifica se a pasta existe
      await stat(targetDir);
    } catch {
      return [];
    }

    try {
      const rawFiles = await readdir(targetDir, { withFileTypes: true });

      // Filtra arquivos de sistema e ocultos
      const filteredFiles = rawFiles.filter(dirent => {
        const name = dirent.name;
        if (name.startsWith('.') || (name.startsWith('_') && !dirent.isDirectory())) return false;
        return true;
      });

      // --- ORDEM PERSONALIZADA (_order.yml) ---
      let orderList: string[] = [];
      const orderFile = Bun.file(join(targetDir, '_order.yml'));
      if (await orderFile.exists()) {
        try {
          const content = await orderFile.text();
          // Aqui usamos o import dinâmico de js-yaml se necessário, ou importe no topo
          const yaml = require("js-yaml");
          const loaded = yaml.load(content);
          if (Array.isArray(loaded)) orderList = loaded;
        } catch (e) {}
      }

      const items = await Promise.all(filteredFiles.map(async (dirent) => {
        try {
          const itemFullPath = join(targetDir, dirent.name);
          const fileNameNoExt = dirent.name.replace(/\.[^/.]+$/, "");
          
          let title = '';
          let description = '';
          let image = null;
          let date = null;
          const isFolder = dirent.isDirectory();
          let sourcePath = `${section}/${dirent.name}`.replace(/\\/g, '/').replace(/\/+/g, '/');

          if (isFolder) {
            sourcePath = `${sourcePath}/index`;
            const indexCandidates = ['_index.md', 'index.md', '_index.json', 'index.json'];
            let foundIndexFile = null;

            for (const candidate of indexCandidates) {
              const p = join(itemFullPath, candidate);
              if (await Bun.file(p).exists()) {
                foundIndexFile = p;
                break;
              }
            }

            if (foundIndexFile) {
              const content = await Bun.file(foundIndexFile).text();
              
              if (foundIndexFile.endsWith('.md')) {
                const { data } = matter(content);
                title = data.title;
                description = data.description;
                image = data.image || data.images?.[0] || data.cover;
                date = data.date;
              } else {
                const json = JSON.parse(content);
                const meta = { ...(json.data || {}), ...json };
                title = meta.title;
                description = meta.description;
                image = meta.image || meta.images?.[0] || meta.cover;
              }
            }

            if (!title) {
              title = fileNameNoExt.charAt(0).toUpperCase() + fileNameNoExt.slice(1).replace(/-/g, ' ');
            }
          } 
          else {
            if (dirent.name.startsWith('_index')) return null;
            const content = await Bun.file(itemFullPath).text();

            if (dirent.name.endsWith('.md')) {
              const { data } = matter(content);
              title = data.title || fileNameNoExt;
              description = data.description;
              image = data.image || data.images?.[0];
            } else if (dirent.name.endsWith('.json')) {
              const json = JSON.parse(content);
              const meta = { ...(json.data || {}), ...json };
              title = meta.title || fileNameNoExt;
              image = meta.image || meta.images?.[0];
            }
          }

          return {
            title,
            description,
            image,
            date,
            path: sourcePath,
            isFolder,
            _fileName: fileNameNoExt
          };
        } catch (e) {
          return null;
        }
      }));

      const validItems = items.filter((item): item is NonNullable<typeof item> => Boolean(item));

      // Ordenação
      validItems.sort((a, b) => {
        const indexA = orderList.indexOf(a._fileName);
        const indexB = orderList.indexOf(b._fileName);
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;
        return a.title.localeCompare(b.title);
      });

      return validItems.filter(item => includeIndex || item._fileName !== 'index');

    } catch (error) {
      console.error('[SuperList] Erro:', error);
      return [];
    }
  });