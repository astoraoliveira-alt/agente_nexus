# Especificação Funcional — Produto Cartão no Caixa & Jornada 1 (Multi-Promotor / Afinz)

**Versão:** 1.0  
**Data:** 18/12/2026  
**Plataforma:** Davos AI Workspace  
**Status:** Em validação antes da implementação

---

## 1. Visão do Produto

O produto leva a oferta de cartão de crédito ao cliente que já está no caixa do supermercado, eliminando atrito operacional na fila: **o operador de caixa apenas convida o cliente e exibe um QR Code; toda a jornada de cadastro, consentimento LGPD, análise e devolutiva acontece dentro do WhatsApp.**

### Proposta de Valor por Parte
| Parte | Benefício Principal |
| :--- | :--- |
| **Cliente Final** | Desconto na próxima compra e contratação simples pelo WhatsApp, sem fila e sem burocracia no caixa. |
| **Supermercado (Mercado)** | Fidelização de clientes (dia a dia e clube do mercado) sem impactar o tempo de passagem no caixa. |
| **Promotor (ex.: Afinz)** | Captação escalável com dados validados, consentimento LGPD auditável e visibilidade comparativa por mercado/loja. |
| **Davos (Plataforma)** | Operação multi-tenant e configurável, capaz de escalar novos promotores, mercados e jornadas sem deploy de código e sem impacto em operações já existentes (ex.: Edenred/Ticket). |

---

## 2. Atores e Hierarquia de Acesso

A plataforma passa a operar com **3 níveis lógicos de visibilidade** para esse produto:

| Ator | Papel na Operação | Visibilidade na Plataforma |
| :--- | :--- | :--- |
| **Cliente** | Comprador no supermercado (perfil predominante mais velho, classes C, D e E). Exige linguagem simples, frases curtas, botões e formulários curtos. | Interage apenas via WhatsApp. |
| **Operador de Caixa** | Convida o cliente e exibe o QR Code da loja quando houver interesse. **Não digita nem registra nenhum dado.** | Apenas tela/material do QR Code da loja (sem login obrigatório na operação real; tela simulada no protótipo). |
| **Supermercado (Mercado)** | Dono da base/clube e das lojas físicas. Define nível de parceria e se há benefício extra (ex.: profit). | Visualiza **apenas** os dados e indicadores do próprio mercado e suas lojas. |
| **Promotor (Afinz)** | Instituição emissora/promotora. Decide aprovação, limite e emissão do cartão. | Visualiza **todos os mercados e lojas** em que atua, com visão comparativa. |
| **Davos (Admin)** | Configura promotores, mercados, lojas, jornadas e acompanha a saúde operacional. | Visão global de governança e configuração. |

---

## 3. Produtos Oferecidos e Regras por Mercado

| Produto | Definição | Onde Pode Usar |
| :--- | :--- | :--- |
| **Private Label** | Cartão exclusivo da rede/supermercado, com o desconto do dia a dia. | Apenas nas lojas do mercado de origem. |
| **Crédito Aberto** | Cartão de crédito bandeirado comum. | Em qualquer estabelecimento que aceite a bandeira. |

> **Regra de ouro por mercado:** Cada supermercado pode possuir um perfil de parceria distinto com o promotor (com ou sem benefício extra / profit / clube). A jornada conversacional **carrega dinamicamente a configuração do mercado** identificado pelo QR Code e **nunca menciona benefício que o mercado não possui**.

---

## 4. Jornada 1 — Fluxo Base Configurável

> **Premissa fundamental:** A quantidade de etapas **não é fixa em código** (pode evoluir de 12 para 2, 5 ou 20 etapas após validação com o cliente). Todas as etapas, textos, validações e desvios condicionais são **configuráveis no backend sem necessidade de novo deploy**.

### 4.1. No Caixa (Offline / Presencial)
1. Operador pergunta: *"Quer ganhar desconto na sua próxima compra?"*
2. Se **não**: atendimento segue normalmente; nada é registrado.
3. Se **sim**: operador exibe o **QR Code exclusivo da loja**.

### 4.2. No WhatsApp (Fluxo Base Inicial — v1)

| # | Etapa | Comportamento Esperado | Interação Principal |
| :-: | :--- | :--- | :--- |
| **1** | **Abertura (QR Code)** | Cliente escaneia o QR Code; WhatsApp abre com mensagem padrão pré-preenchida contendo o identificador da loja. Cliente envia. | Mensagem inicial pré-preenchida |
| **2** | **Boas-vindas** | Cumprimenta, cita o nome do supermercado de origem e pergunta se o cliente deseja começar. | Botões: `Quero começar` / `Agora não` |
| **3** | **Cadastro (Nome + CPF)** | Coleta **Nome Completo** e **CPF** juntos em um único envio. Valida 11 dígitos (com dígito verificador) e nome + sobrenome antes de avançar. | Formulário único (WhatsApp Flow + fallback guiado) |
| **4** | **Explicação do Benefício** | Explica o desconto da parceria. **Condicional:** se o mercado tiver benefício extra configurado, exibe esse benefício; caso contrário, omite totalmente. | Texto curto + botão `Continuar` |
| **5** | **Escolha do Produto** | Apresenta *Private Label* e *Crédito Aberto*. Inclui opção `Qual a diferença?`, que explica os dois de forma simples e retorna à escolha. | Botões: `Private Label` / `Crédito Aberto` / `Qual a diferença?` |
| **6** | **Confirmação de Dados** | Exibe Nome e CPF informados e solicita confirmação. Se o cliente recusar/corrigir, retorna à etapa de Cadastro. | Botões: `Está certo` / `Corrigir dados` |
| **7** | **Faixa de Renda** | Solicita a faixa de renda mensal (faixas configuráveis por promotor). | Botões / Lista selecionável |
| **8** | **Cartão Atual** | Pergunta se o cliente já possui algum cartão de crédito hoje. | Botões: `Sim` / `Não` |
| **9** | **Consentimento LGPD (Opt-in)** | Apresenta autorização de consulta de crédito junto à instituição parceira conforme LGPD. **Sem aceite explícito, a análise não é disparada.** | Botões: `Aceito e autorizo` / `Não autorizo` |
| **10** | **Análise de Crédito** | Informa que está consultando a proposta e aguarda retorno síncrono ou assíncrono do promotor. | Mensagem de status |
| **11** | **Resultado** | **Aprovado:** informa limite, produto, como receber o cartão e (se aplicável) como usar o desconto no caixa.<br>**Pendente:** informa retorno pelo WhatsApp dentro do prazo configurado (ex.: até 2 dias úteis).<br>**Negado:** informa educadamente que não foi possível aprovar agora, sem julgamento e sem expor o motivo. | Mensagem de resultado |
| **12** | **Encerramento** | Despedida amigável informando que o cliente pode retomar pelo mesmo canal quando precisar. | Mensagem final |

---

## 5. Regras de Negócio e Compliance

| Código | Regra |
| :--- | :--- |
| **RN-01** | O caixa **nunca** registra nome, CPF ou qualquer dado pessoal do cliente. |
| **RN-02** | Nenhuma consulta de crédito pode ser executada sem opt-in LGPD aceito, registrando obrigatoriamente **data/hora (UTC)**, **versão do texto** e **hash/conteúdo do termo aceito**. |
| **RN-03** | CPF deve conter **11 dígitos numéricos válidos** (validação de dígitos verificadores). Nome deve conter **nome e sobrenome** (mínimo 2 palavras válidas). |
| **RN-04** | A conversa exibe **exclusivamente** os benefícios ativos no cadastro do mercado de origem. Mercados sem benefício extra nunca exibem texto de benefício extra. |
| **RN-05** | Cada resposta do cliente é avaliada no contexto da etapa atual. **Respostas fora de ordem ou inválidas** recebem orientação clara repetindo a pergunta correta, **sem reiniciar o cadastro nem perder dados já coletados**. |
| **RN-06** | Se o cliente ficar **24 horas sem responder**, a jornada é encerrada automaticamente e registrada como **abandono na última etapa alcançada**. |
| **RN-07** | Um **mesmo CPF pode gerar leads independentes em mais de um mercado**; os dados e métricas permanecem isolados por `(promotor, mercado, cpf)`. |
| **RN-08** | O cliente pode solicitar **atendimento humano a qualquer momento** (botão ou intenção de falar com atendente), gerando transferência para a fila humana do respectivo tenant. |
| **RN-09** | Linguagem simples, frases curtas e uso prioritário de botões/formulários no lugar de digitação livre. |
| **RN-10** | **Isolamento entre clientes da plataforma:** nenhuma configuração, jornada, dado ou ajuste visual feito para a Afinz pode impactar ou alterar o funcionamento de outros clientes (ex.: Edenred/Ticket), e vice-versa. |

---

## 6. Telas do Protótipo Interativo (Validação Comercial)

Antes da integração definitiva com APIs externas, a plataforma disponibilizará uma tela de **Protótipo Clicável** (consumindo o backend real da jornada, sem regras hardcoded no front-end) composta por:

1. **Passo 1 — Área do Caixa:**
   - Exibe a abordagem sugerida ao operador de caixa e o botão **"Cliente disse sim: mostrar QR"**.
   - Ao clicar, gera e exibe o **QR Code da loja selecionada**.
   - Controles de demonstração ficam **recolhidos** (permitindo alternar o supermercado com/sem benefício extra e simular retorno *Aprovado*, *Pendente* ou *Negado*).
2. **Passo 2 — Área do Celular do Cliente (iniciada ao clicar no QR Code):**
   - Ao clicar no QR Code gerado no Passo 1, inicia automaticamente a simulação do WhatsApp com a mensagem pré-preenchida.
   - Renderiza botões interativos, formulário único de Nome + CPF, confirmação, opt-in LGPD, resultado e opção de atendimento humano — exatamente como funcionará em produção.
3. **Painel de Dados do Lead (recolhido):**
   - Drawer/painel recolhido exibindo em tempo real os dados estruturados coletados pelo backend (lead, mercado/loja, etapa atual, consentimento LGPD com versão/timestamp e status da análise).

> Nomes de promotor e supermercados no protótipo serão genéricos por padrão, com suporte a personalização de marca mediante autorização do parceiro.

---

## 7. Painel de Captação

Disponível por **dia** e por **mercado** (com drill-down por loja), respeitando o isolamento de perfil (Mercado vê apenas seus números; Promotor/Afinz vê todos os seus mercados):

- **Total de QR Codes escaneados** (aberturas de conversa por loja/mercado).
- **Funil etapa a etapa:** quantos clientes chegaram a cada etapa e em qual etapa ocorreu o maior abandono.
- **Taxa de Opt-in LGPD:** quantos aceitaram vs. recusaram o consentimento.
- **Resultados de Análise:** volume e percentual de **Aprovados**, **Pendentes** e **Negados**, além do **limite médio aprovado**.
- **Comparativo entre Mercados:** ranking de desempenho (conversão QR → Aprovado e limite médio) para identificar onde a parceria performa melhor.

---

## 8. Fora do Escopo (Fase Atual)

- Emissão, ativação e logística de entrega física do cartão.
- Cálculo/pagamento de desconto ao supermercado e repasse financeiro.
- Comparação automática multi-instituição (escopo futuro de Hub de Crédito).

---

## 9. Pontos em Aberto (Dependências Externas)

| # | Pendência | Responsável | Impacto |
| :-: | :--- | :--- | :--- |
| 1 | Texto final do consentimento LGPD aprovado pelo jurídico | Promotor (Afinz) | Configurável no banco sem deploy assim que aprovado. |
| 2 | Faixas de renda oficiais aceitas pelo motor de crédito | Promotor (Afinz) | Configurável nas opções da etapa de Renda. |
| 3 | Ordem de escolha do produto (antes ou depois da análise) | Promotor (Afinz) | Resolvido apenas reordenando etapas na definição da jornada. |
| 4 | Regra exata do benefício por mercado (%, valor fixo ou pontos) | Supermercados / Afinz | Configurável por registro de mercado (`partner_merchants`). |
| 5 | Prazo oficial de retorno para propostas *Pendentes* | Promotor (Afinz) | Variável configurável no texto da etapa de resultado. |
