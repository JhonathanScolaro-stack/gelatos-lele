# Regressão mobile Gelatos Lele
Executar na raiz do repositório, com Node, Playwright e Chromium disponíveis.
Use `CHROMIUM_PATH` se o navegador não estiver na instalação padrão do Playwright.
Os testes iniciam um servidor HTTP isolado e substituem a nuvem por dados fictícios:
não enviam pedidos, não alteram estoque, nem acessam dados da empresa.
- `node tests/mobile-layout.cjs`: 36 rotas da gestão e cardápio, em 320, 360, 390, 412, 768 e 1280 px; overflow e erros JS.
- `node tests/mobile-flows.cjs`: datas de encomenda, WhatsApp, endereço Thermas, frete, fechamento, preservação do formulário, filtros e Excel.
- `node tests/mobile-pwa.cjs`: cache PWA exato, reabertura offline com a API simulada.
- `node tests/business-core.cjs`: 15 asserções de estoque, finanças, conversão de medidas, desconto e datas.
