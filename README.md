# API Studio (Leigo-friendly) — HTML + JS (sem servidor)

Este projeto é um “mini Postman” focado em:
- **Importar uma collection do Postman (JSON v2.1)**
- **Gerar uma interface visual** para preencher campos (Path/Query/Body)
- **Autenticar** (OAuth2 Client Credentials, Bearer, API Key, Basic)
- **Chamar a API** e mostrar a resposta

## Como usar (Local)
1. Abra `index.html` no navegador (Chrome/Edge).
2. Clique em **Importar Collection** e selecione seu arquivo `.postman_collection.json`.
3. Em **Endereço**, informe `Base URL` (ex.: https://api...).
4. Em **Token**, configure OAuth2 (Token URL, Client ID, Client Secret, Scope) e clique em **Gerar token**.
5. Selecione um endpoint e clique em **Enviar**.

## Como hospedar no GitHub Pages
1. Crie um repositório e suba os arquivos (`index.html`, `styles.css`, `app.js`).
2. No GitHub: Settings → Pages → Deploy from branch → selecione a branch e `/ (root)`.
3. Acesse a URL pública do Pages.

## Observações importantes
### 1) CORS
Se a API NÃO permitir chamadas do navegador (CORS), o envio vai falhar com erro de CORS.
- Solução segura e profissional: usar um backend/proxy.
- Solução “rápida” em ambiente controlado: configurar CORS no servidor da API.

### 2) Segurança do Client Secret
Em site estático, **Client Secret fica no navegador**.
Use apenas em ambientes controlados. Para produção, use backend.

## Recursos
- “Campos”: geração automática de formulário quando o body é JSON.
- “Raw”: edição manual do body e query.
- “Salvar/Carregar predefinição”: guarda valores por endpoint (localStorage).

Boa!
