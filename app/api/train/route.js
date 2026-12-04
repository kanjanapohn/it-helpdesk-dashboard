import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
);

export async function POST(request) {
  try {
    const { logId, question, answer } = await request.json();

    if (!question || !answer) {
      return NextResponse.json(
        { error: 'กรุณาระบุทั้งคำถามและคำตอบ' },
        { status: 400 }
      );
    }

    const content = `คำถาม: ${question}\nคำตอบ: ${answer}`;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('Missing GEMINI_API_KEY');

    // สร้าง Embedding ขนาด 768 มิติ ให้ตรงกับฟังก์ชัน match_documents_43 ใน Webhook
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
    if (!embRes.ok) throw new Error(`Embedding Error: ${await embRes.text()}`);
    const embJson = await embRes.json();
    const embedding = embJson.embedding?.values;

    // 1. บันทึกความรู้ใหม่ลงฐานข้อมูล 43 แฟ้ม
    const { error: docError } = await supabase.from('documents_43').insert([
      {
        content,
        metadata: { source: 'admin-trained' },
        embedding,
      },
    ]);
    if (docError) throw docError;

    // 2. อัปเดตสถานะคำถามใน chat_logs ว่าสอนบอทเรียบร้อยแล้ว
    if (logId && Number(logId) > 0) {
      const { error: logError } = await supabase
        .from('chat_logs')
        .update({
          is_answered: true,
          answer,
        })
        .eq('id', logId);
      if (logError) throw logError;
    }

    return NextResponse.json({ status: 'ok' });
  } catch (err) {
    console.error('Train API Error:', err);
    return NextResponse.json(
      { error: err.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล' },
      { status: 500 }
    );
  }
}