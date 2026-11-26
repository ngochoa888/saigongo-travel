
import express from "express";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import OpenAI from "openai";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(process.cwd(), "public")));

const dataDir = path.join(process.cwd(), "data");
fs.mkdirSync(dataDir, { recursive: true });

const bookingsFile = path.join(dataDir, "bookings.json");

if (!fs.existsSync(bookingsFile)) {
  fs.writeFileSync(bookingsFile, "[]");
}

app.get("/api/health", (_, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.OPENAI_API_KEY),
    emailConfigured: Boolean(process.env.SMTP_HOST)
  });
});

app.post("/api/bookings", async (req, res) => {
  try {
    const b = req.body || {};

    if (!b.customer?.name || !b.customer?.phone || !b.tour?.places?.length) {
      return res.status(400).json({ error: "Thiếu thông tin bắt buộc" });
    }

    const code =
      "SG" +
      Date.now().toString().slice(-8) +
      crypto.randomBytes(2).toString("hex").toUpperCase();

    const record = {
      code,
      createdAt: new Date().toISOString(),
      status: "pending_confirmation",
      ...b
    };

    const all = JSON.parse(fs.readFileSync(bookingsFile, "utf8"));
    all.push(record);

    fs.writeFileSync(bookingsFile, JSON.stringify(all, null, 2));

    if (
      process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS
    ) {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "true",
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS
        }
      });

      await transporter.sendMail({
        from: process.env.MAIL_FROM || process.env.SMTP_USER,
        to: process.env.BOOKING_EMAIL || "ngochoamt2019@gmail.com",
        subject: `[SaigonGo] Đơn tour ${code}`,
        text: JSON.stringify(record, null, 2)
      });
    }

    res.json({
      ok: true,
      code,
      emailSent: Boolean(process.env.SMTP_HOST)
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không lưu được yêu cầu" });
  }
});

app.post("/api/ai/itinerary", async (req, res) => {
  const {
    places = [],
    days = 1,
    guests = 2,
    style = "balanced",
    interests = [],
    notes = "",
    budget,
    localPlan = []
  } = req.body || {};

  if (!process.env.OPENAI_API_KEY) {
    return res.json({ ai: false, plan: localPlan });
  }

  try {
    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY
    });

    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content:
            'Bạn là chuyên viên điều hành tour SaigonGo Travel. Chỉ lập lịch trình thực tế, không bịa giờ mở cửa, giá vé hay thời gian di chuyển chính xác. Không thêm điểm ngoài danh sách khách đã chọn. Chia đều theo số ngày, tránh lịch quá dày; ghi chú cần xác nhận dịch vụ. Trả JSON hợp lệ với cấu trúc {"plan":[{"day":1,"items":[{"name":"..."}],"note":"..."}]}.'
        },
        {
          role: "user",
          content: JSON.stringify({
            places,
            days,
            guests,
            style,
            interests,
            notes,
            budget,
            localPlan
          })
        }
      ],
      text: { format: { type: "json_object" } },
      max_output_tokens: 1400
    });

    const parsed = JSON.parse(response.output_text);

    res.json({
      ai: true,
      plan: parsed.plan || localPlan
    });
  } catch (e) {
    console.error("AI itinerary error", e);
    res.json({ ai: false, plan: localPlan });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(process.cwd(), "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`SaigonGo listening on ${PORT}`);
});
