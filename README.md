# Amigo Oculto

## Publicar o serviço privado de sorteio

O site público continua hospedado no GitHub Pages. A API usa Cloudflare Workers e D1 para manter os pares no banco e colocar somente um token aleatório em cada link.

1. Crie uma conta Cloudflare, instale o Node.js LTS e, dentro de `worker`, execute `npm install` e `npm test`.
2. Entre na sua conta Cloudflare com `npx wrangler login`.
3. Crie o banco com `npx wrangler d1 create amigo-oculto`.
4. Copie a seção `d1_databases` indicada pelo Wrangler para `worker/wrangler.toml`, usando `DB` como `binding` e o ID criado como `database_id`.
5. Ainda em `worker`, crie a tabela: `npx wrangler d1 execute amigo-oculto --remote --file=migrations\0001_create_results.sql`.
6. Publique a API com `npx wrangler deploy` e copie o endereço `workers.dev` exibido.
7. Em `api-config.js`, substitua `SUBSTITUA-PELO-SUBDOMINIO` pelo subdomínio da sua conta Cloudflare.
8. Envie `api-config.js`, `gerador.html` e `resultado.html` ao GitHub Pages.

O valor `SITE_ORIGIN` em `worker\wrangler.toml` deve permanecer como `https://mvreis1.github.io` para permitir chamadas do site publicado. Os links antigos com `nome` e `amigo` na URL não podem ser tornados privados e deixarão de funcionar depois que a nova página for publicada; faça um novo sorteio e envie os novos links.