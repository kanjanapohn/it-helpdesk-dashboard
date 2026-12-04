import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
);

export async function POST(request) {
  try {
    const { logId, question, answer } = await request.json();
    const apiKey = process.env.GEMINI_API_KEY;

    if (!question || !answer) {
      return NextResponse.json({ error: 'กรุณากรอกคำถามและคำตอบให้ครบถ้วน' }, { status: 400 });
    }
    if (!apiKey) {
      return NextResponse.json({ error: 'Missing GEMINI_API_KEY' }, { status: 500 });
    }

    const content = `คำถามที่พบบ่อย: ${question}\nคำตอบมาตรฐาน 43 แฟ้ม: ${answer}`;

    // แปลงข้อความเป็นเวกเตอร์ 768 มิติด้วย Gemini
    const embRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/gemini-embedding-001',
          content: { parts: [{ text: content }] },
          outputDimensionality: 768,
        }),
      }
    );

    if (!embRes.ok) {
      throw new Error(`Embedding Error: ${await embRes.text()}`);
    }

    const embJson = await embRes.json();
    const embedding = embJson.embedding?.values;

    // บันทึกลงตารางความรู้ documents_43
    const { error: insertError } = await supabase
      .from('documents_43')
      .insert([{ content, metadata: { source: 'admin-trained' }, embedding }]);

    if (insertError) throw insertError;

    // อัปเดตสถานะใน chat_logs ว่าสอนบอทเรียบร้อยแล้ว
    if (logId) {
      await supabase
        .from('chat_logs')
        .update({ is_answered: true, answer })
        .eq('id', logId);
    }

    return NextResponse.json({ status: 'ok' });
  } catch (err) {
    console.error('Train Bot Error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}