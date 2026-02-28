# Usa a imagem oficial e super leve do Bun
FROM oven/bun:1-slim AS builder

WORKDIR /app

# Copia arquivos de dependência
COPY package.json bun.lockb* ./
RUN bun install --frozen-lockfile

# Copia o código do servidor
COPY . .

# Produção
FROM oven/bun:1-slim

WORKDIR /app

ENV NODE_ENV=production

# Cria a estrutura de diretórios e symlinks necessários para a leitura dos arquivos
RUN mkdir -p /app/storage /app/sites /app/data \
    && ln -s /app/storage /storage \
    && ln -s /app/sites /sites \
    && chown -R 1001:1001 /app /storage /sites

# Copia as dependências e o código da fase de build
COPY --from=builder --chown=1001:1001 /app/node_modules ./node_modules
COPY --from=builder --chown=1001:1001 /app/src ./src
COPY --from=builder --chown=1001:1001 /app/package.json ./

USER 1001

EXPOSE 8080

# Inicia o servidor Elysia
CMD ["bun", "run", "src/index.ts"]