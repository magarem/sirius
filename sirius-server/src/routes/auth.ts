import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { join, normalize } from "path";

export const authRoutes = new Elysia({ prefix: "/api/auth" })
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "uma_chave_muito_longa_e_aleatoria_123456",
    })
  )
  // ---------------------------------------------------------
  // 1. POST /login: Lê o JSON, valida e gera os cookies
  // ---------------------------------------------------------
  .post("/login", async ({ body, jwt, cookie: { auth_token, cms_site_context }, set }) => {
    // Garante que a resposta seja sempre interpretada como JSON pelo Nuxt
    set.headers['content-type'] = 'application/json';

    const payload = body as any;
    const { username, password, domain } = payload;

    if (!username || !password || !domain) {
      set.status = 400;
      return { success: false, message: "Faltam credenciais ou domínio." };
    }

    const APPS_ROOT = process.env.APPS_ROOT || "/app";
    const storageRoot = normalize(join(APPS_ROOT, "storage"));
    const usersFilePath = normalize(join(storageRoot, domain, ".auth", "users.json"));

    // Trava de segurança extra (Path Traversal)
    if (!usersFilePath.startsWith(storageRoot)) {
      set.status = 403;
      return { success: false, message: "Tentativa de acesso ilegal detectada." };
    }

    const file = Bun.file(usersFilePath);

    if (!(await file.exists())) {
      set.status = 401;
      return { success: false, message: "Credenciais inválidas ou banco não configurado!" };
    }

    try {
      const fileContent = await file.text();
      const users = JSON.parse(fileContent);

      const user = users.find((u: any) => u.username === username && u.password === password);

      if (!user) {
        set.status = 401;
        return { success: false, message: "Usuário ou senha inválidos" };
      }

      // Geração do Token JWT
      const token = await jwt.sign({
        userId: user.id,
        username: user.username,
        role: user.role || "admin",
        domain: domain,
        exp: Math.floor(Date.now() / 1000) + 86400, 
      });

      // --- CONFIGURAÇÃO DE COOKIES (Atribuição Direta) ---
      
      // Cookie de Sessão
      auth_token.value = token;
      auth_token.path = "/";
      auth_token.maxAge = 86400;
      auth_token.httpOnly = false; // Permitir leitura pelo middleware do Nuxt
      auth_token.sameSite = "lax";
      auth_token.secure = process.env.NODE_ENV === "production";

      // Cookie de Contexto (Site atual)
      cms_site_context.value = domain;
      cms_site_context.path = "/";
      cms_site_context.maxAge = 86400;
      cms_site_context.httpOnly = false;
      cms_site_context.sameSite = "lax";

      return { 
        success: true, 
        message: "Login efetuado com sucesso" 
      };

    } catch (err: any) {
      console.error("ERRO DETALHADO NO LOGIN:", err);
      set.status = 500;
      return { success: false, message: "Erro interno ao processar login." };
    }
  })

  // ---------------------------------------------------------
  // 2. POST /logout: Limpa os cookies
  // ---------------------------------------------------------
  .post("/logout", ({ cookie: { auth_token, cms_site_context }, set }) => {
    set.headers['content-type'] = 'application/json';
    
    auth_token.remove();
    cms_site_context.remove();
    
    return { success: true };
  });