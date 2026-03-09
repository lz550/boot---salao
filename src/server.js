import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import OpenAI from "openai";
import axios from "axios";
import { createClient } from "@supabase/supabase-js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;

/* ================= OPENAI ================= */

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

/* ================= SUPABASE ================= */

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

/* ================= Z-API CONFIG ================= */

const INSTANCE_ID = "3EF8C6DBB25053261EC50688B75FD076";
const INSTANCE_TOKEN = "3751690B5CE9574B10C4FEFD";

const ZAPI_URL = `https://api.z-api.io/instances/${INSTANCE_ID}/token/${INSTANCE_TOKEN}/send-text`;

/* ================= MEMÓRIA DE CONVERSA ================= */

const memoriaConversas = {};

/* ================= ROTA TESTE ================= */

app.get("/", (req, res) => {
  res.json({ status: "API UNHAS DA PATY ONLINE 💅🔥" });
});

/* ================= FUNÇÃO IA ================= */

async function gerarRespostaIA(telefone, mensagemCliente) {

  try {

    if (!memoriaConversas[telefone]) {
      memoriaConversas[telefone] = [];
    }

    memoriaConversas[telefone].push({
      role: "user",
      content: mensagemCliente
    });

    const historico = memoriaConversas[telefone].slice(-10);

    const response = await openai.responses.create({
      model: "gpt-4o-mini",
      input: [

        {
          role: "system",
          content: `
Você é a atendente oficial da Unhas da Paty 💅

Fluxo de atendimento:

1 Cumprimente a cliente
2 Pergunte o nome
3 Pergunte qual serviço deseja
4 Pergunte a data
5 Pergunte o horário
6 Confirme o agendamento

Quando tiver todas as informações retorne JSON:

{
"resposta":"",
"nome":"",
"servico":"",
"data":"",
"horario":"",
"completo":true
}

Caso contrário continue a conversa normalmente.
`
        },

        ...historico

      ]
    });

    const texto = response.output_text;

    memoriaConversas[telefone].push({
      role: "assistant",
      content: texto
    });

    try {

      const json = JSON.parse(texto);

      if (json.completo) {

        await supabase.from("agendamentos").insert([
          {
            nome: json.nome,
            servico: json.servico,
            data: json.data,
            horario: json.horario,
            status: "confirmado",
            lembrete_enviado: false
          }
        ]);

        console.log("✅ Agendamento salvo no Supabase");

      }

      return json.resposta;

    } catch {

      return texto;

    }

  } catch (err) {

    console.error("❌ ERRO OPENAI:", err.message);
    return "Estamos com instabilidade no momento.";

  }

}

/* ================= ENVIO WHATSAPP ================= */

async function enviarWhatsApp(telefone, mensagem) {

  try {

    const numeroLimpo = telefone.replace(/\D/g, "");

    const response = await axios.post(
      ZAPI_URL,
      {
        phone: numeroLimpo,
        message: mensagem
      },
      {
        headers: {
          "Client-Token": process.env.ZAPI_CLIENT_TOKEN
        }
      }
    );

    console.log("✅ WhatsApp enviado:", response.data);

  } catch (err) {

    console.error(
      "❌ Erro Z-API:",
      err.response?.data || err.message
    );

  }

}

/* ================= ROTA CHAT (Thunder Test) ================= */

app.post("/chat", async (req, res) => {

  try {

    const { message, phone } = req.body;

    if (!message || !phone) {
      return res.status(400).json({
        error: "message e phone são obrigatórios"
      });
    }

    const resposta = await gerarRespostaIA(phone, message);

    await enviarWhatsApp(phone, resposta);

    res.json({ status: "Mensagem enviada com sucesso" });

  } catch (err) {

    console.error("❌ Erro /chat:", err.message);
    res.status(500).json({ error: "Erro interno" });

  }

});

/* ================= WEBHOOK Z-API ================= */

app.post("/webhook", async (req, res) => {

  try {

    console.log("📩 Webhook recebido:", JSON.stringify(req.body, null, 2));

    if (req.body?.fromMe === true) {
      console.log("⚠️ Mensagem do próprio bot ignorada");
      return res.sendStatus(200);
    }

    const mensagem =
      req.body?.text?.message ||
      req.body?.body ||
      req.body?.message;

    const telefone =
      req.body?.phone ||
      req.body?.from;

    if (!mensagem || !telefone) {
      console.log("⚠️ mensagem ou telefone ausente");
      return res.sendStatus(200);
    }

    console.log("👤 Cliente:", telefone);
    console.log("💬 Mensagem:", mensagem);

    const respostaIA = await gerarRespostaIA(telefone, mensagem);

    await enviarWhatsApp(telefone, respostaIA);

    res.sendStatus(200);

  } catch (err) {

    console.error("❌ Erro webhook:", err.message);
    res.sendStatus(200);

  }

});

/* ================= START SERVER ================= */

app.listen(PORT, () => {
  console.log(`🔥 Servidor rodando na porta ${PORT}`);
});
