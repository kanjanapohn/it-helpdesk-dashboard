import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const maxDuration = 30;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
);

// ฟังก์ชันส่งข้อความตอบกลับหา LINE
async function replyLine(replyToken, messages) {
  const res = await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
    },
    body: JSON.stringify({ replyToken, messages }),
  });
  if (!res.ok) {
    console.error('LINE Reply Error:', await res.text());
  }
}

// ฟังก์ชันค้นหาเอกสาร 43 แฟ้มจาก Supabase และสรุปคำตอบด้วย Gemini API
async function askGeminiRAG(userMessage) {
  if (userMessage === 'สอบถามข้อมูล 43 แฟ้ม') {
    return (
      'สวัสดีครับ! พิมพ์คำถามเกี่ยวกับโครงสร้างข้อมูล 43 แฟ้มได้เลยครับ เช่น:\n' +
      '- แฟ้ม PERSON มีฟิลด์ไหนเป็น PK และห้ามว่างบ้าง?\n' +
      '- รหัส TYPEAREA ของคนต่างด้าวต้องลงเลขอะไร?'
    );
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY');
  }

  // 1. แปลงคำถามเป็นเวกเตอร์ 768 มิติ
  const embRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'models/gemini-embedding-001',
        content: { parts: [{ text: userMessage }] },
        outputDimensionality: 768,
      }),
    }
  );
  if (!embRes.ok) throw new Error(`Embedding Error: ${await embRes.text()}`);
  const embJson = await embRes.json();
  const queryEmbedding = embJson.embedding?.values;

  // 2. ค้นหา 8 ท่อนเอกสารที่ใกล้เคียงที่สุดจาก Supabase
  const { data: matchedDocs, error: rpcError } = await supabase.rpc('match_documents_43', {
    query_embedding: queryEmbedding,
    match_count: 8,
  });
  if (rpcError) throw rpcError;

  const context = (matchedDocs || []).map((doc) => doc.content).join('\n\n---\n\n');

  // 3. ส่งเนื้อหาที่ค้นเจอให้ Gemini สรุปคำตอบภาษาไทย
  const prompt = `คุณคือผู้ช่วย AI ด้านมาตรฐานโครงสร้างข้อมูลสุขภาพ 43 แฟ้ม ของสำนักงานสาธารณสุขจังหวัดขอนแก่น
จงตอบคำถามโดยอ้างอิงจาก "เอกสารอ้างอิง" ด้านล่างนี้เท่านั้น
กฎการตอบ:
- ตอบเป็นภาษาไทยที่สุภาพ กระชับ อ่านง่ายบนแชท LINE (หลีกเลี่ยงการใช้ตาราง Markdown)
- เรียบเรียงคำตอบให้จบประโยคสมบูรณ์ ห้ามคัดลอกประโยคที่ขาดครึ่งท่อนมาตอบ
- หากเอกสารอ้างอิงไม่มีข้อมูลที่ตอบคำถามนี้ได้ ให้ตอบตรงๆ ว่าไม่พบข้อมูลในเอกสารที่มีอยู่ ห้ามแต่งข้อมูลหรือเดาเอง

เอกสารอ้างอิง:
${context}

คำถามจากเจ้าหน้าที่:
${userMessage}`;

  const modelName = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const genRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1024,
        },
      }),
    }
  );
  if (!genRes.ok) throw new Error(`Gemini Generate Error: ${await genRes.text()}`);
  const genJson = await genRes.json();
  const answer =
    genJson.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
    'ขออภัยครับ ไม่สามารถสร้างคำตอบได้ในขณะนี้';

  return `${answer}\n\nหากต้องการแจ้งปัญหาไอที กรุณาพิมพ์คำว่า "แจ้งปัญหา" นำหน้าข้อความครับ`;
}

export async function POST(request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-line-signature') || '';
    const channelSecret = process.env.LINE_CHANNEL_SECRET || '';

    // ตรวจสอบลายเซ็นความปลอดภัยจาก LINE
    if (channelSecret) {
      const expectedSignature = crypto
        .createHmac('sha256', channelSecret)
        .update(rawBody)
        .digest('base64');
      if (signature !== expectedSignature) {
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
      }
    }

    const body = JSON.parse(rawBody || '{}');
    const events = body.events || [];
    const dashboardUrl = (
      process.env.NEXT_PUBLIC_DASHBOARD_URL || request.nextUrl.origin
    ).replace(/\/$/, '');

    for (const event of events) {
      // คำสั่ง !getid ใช้ได้ทั้งแชทส่วนตัวและในกลุ่ม
      if (
        event.type === 'message' &&
        event.message.type === 'text' &&
        event.message.text.trim() === '!getid'
      ) {
        await replyLine(event.replyToken, [
          {
            type: 'text',
            text: `ID ของห้องนี้คือ:\n${event.source.groupId || event.source.userId}`,
          },
        ]);
        continue;
      }

      // ข้ามข้อความอื่นๆ ในกลุ่ม เพื่อไม่ให้บอทเผลอตอบตอนทีมคุยงานกัน
      if (event.source?.type !== 'user') continue;

      const userId = event.source.userId;
      if (!userId) continue;

      // บันทึก line_uid เบื้องต้น (ครอบ try/catch กันกระทบระบบ AI)
      try {
        await supabase.from('users').upsert({ line_uid: userId }, { onConflict: 'line_uid' });
      } catch (e) {
        console.error('Upsert User Error:', e);
      }

      // กรณี 1: ผู้ใช้ส่ง "ข้อความ"
      if (event.type === 'message' && event.message.type === 'text') {
        const userMessage = event.message.text.trim();
        const isIssueReport =
          userMessage.includes('แจ้งปัญหา') || userMessage.includes('แจ้งซ่อม');

        if (isIssueReport) {
          const cleanDescription = userMessage.replace(/แจ้งปัญหา|แจ้งซ่อม/g, '').trim();
          const finalDescription = cleanDescription || '(ไม่มีรายละเอียดเพิ่มเติม)';

          // 1. เช็กข้อมูลผู้แจ้งในตาราง users
          const { data: userInfo } = await supabase
            .from('users')
            .select('name, department, location, phone')
            .eq('line_uid', userId)
            .maybeSingle();

          // 2. คนใหม่ยังไม่ลงทะเบียน -> ส่งการ์ดเปิดฟอร์ม LIFF
          if (!userInfo || !userInfo.name) {
            const liffId = process.env.LIFF_ID;
            if (!liffId) {
              console.error('Missing LIFF_ID');
              continue;
            }
            const liffUrl = cleanDescription
              ? `https://liff.line.me/${liffId}?desc=${encodeURIComponent(cleanDescription)}`
              : `https://liff.line.me/${liffId}`;

            await replyLine(event.replyToken, [
              {
                type: 'flex',
                altText: 'กรุณาลงทะเบียนผู้ใช้งานครั้งแรกเพื่อแจ้งปัญหา IT',
                contents: {
                  type: 'bubble',
                  header: {
                    type: 'box',
                    layout: 'vertical',
                    backgroundColor: '#1D4ED8',
                    contents: [
                      {
                        type: 'text',
                        text: 'ลงทะเบียนผู้แจ้งครั้งแรก',
                        color: '#FFFFFF',
                        weight: 'bold',
                        size: 'md',
                      },
                    ],
                  },
                  body: {
                    type: 'box',
                    layout: 'vertical',
                    spacing: 'sm',
                    contents: [
                      {
                        type: 'text',
                        text: 'ระบบยังไม่พบชื่อและกลุ่มงานของคุณ กรุณากดปุ่มด้านล่างเพื่อลงทะเบียนและส่งเรื่องแจ้งซ่อมครับ (กรอกแค่ครั้งแรกครั้งเดียว)',
                        wrap: true,
                        size: 'sm',
                        color: '#374151',
                      },
                    ],
                  },
                  footer: {
                    type: 'box',
                    layout: 'vertical',
                    contents: [
                      {
                        type: 'button',
                        style: 'primary',
                        color: '#1D4ED8',
                        action: {
                          type: 'uri',
                          label: 'เปิดฟอร์มลงทะเบียนและแจ้งปัญหา',
                          uri: liffUrl,
                        },
                      },
                    ],
                  },
                },
              },
            ]);
            continue;
          }

          // 3. คนเก่าลงทะเบียนแล้ว -> บันทึก Ticket
          const { error: ticketError } = await supabase
            .from('tickets')
            .insert([{ line_uid: userId, description: finalDescription, status: 'Pending' }]);

          if (ticketError) {
            console.error('Insert Ticket Error:', ticketError);
            await replyLine(event.replyToken, [
              { type: 'text', text: 'บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้งครับ' },
            ]);
            continue;
          }

          await replyLine(event.replyToken, [
            {
              type: 'text',
              text: `รับเรื่องแล้วครับ (รายละเอียด: ${finalDescription})\n\nหากมีรูปภาพประกอบ สามารถส่งรูปตามมาได้เลยครับ!`,
            },
          ]);

          // 4. ยิงการ์ดเข้ากลุ่ม IT ผ่าน /api/notify
          await fetch(`${dashboardUrl}/api/notify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              status: 'New',
              name: userInfo.name,
              department: userInfo.department || '-',
              location: userInfo.location || '-',
              phone: userInfo.phone || '-',
              description: finalDescription,
              hasImage: false,
            }),
          });
        } else {
          // โหมด 2: AI Chatbot (43 แฟ้มผ่าน Supabase + Gemini)
          try {
            const answer = await askGeminiRAG(userMessage);
            await replyLine(event.replyToken, [{ type: 'text', text: answer }]);
          } catch (aiError) {
            console.error('AI RAG Error:', aiError);
            await replyLine(event.replyToken, [
              {
                type: 'text',
                text: 'ขออภัยครับ ขณะนี้ระบบ AI ตอบคำถามขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้งครับ\n\n(หากต้องการแจ้งซ่อมไอที พิมพ์ "แจ้งปัญหา" ได้ตามปกติครับ)',
              },
            ]);
          }
        }
      }

      // กรณี 2: ผู้ใช้ส่ง "รูปภาพ"
      else if (event.type === 'message' && event.message.type === 'image') {
        const messageId = event.message.id;
        const { data: tickets } = await supabase
          .from('tickets')
          .select('*')
          .eq('line_uid', userId)
          .order('created_at', { ascending: false })
          .limit(1);

        if (tickets && tickets.length > 0) {
          const imgRes = await fetch(
            `https://api-data.line.me/v2/bot/message/${messageId}/content`,
            {
              headers: {
                Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
              },
            }
          );

          if (imgRes.ok) {
            const buffer = Buffer.from(await imgRes.arrayBuffer());
            const fileName = `${userId}_${Date.now()}.jpg`;
            await supabase.storage
              .from('ticket-images')
              .upload(fileName, buffer, { contentType: 'image/jpeg' });

            const { data: publicUrlData } = supabase.storage
              .from('ticket-images')
              .getPublicUrl(fileName);

            await supabase
              .from('tickets')
              .update({ image_url: publicUrlData.publicUrl })
              .eq('id', tickets[0].id);

            await replyLine(event.replyToken, [
              { type: 'text', text: 'ระบบได้รับรูปภาพประกอบการแจ้งปัญหาเรียบร้อยแล้วครับ' },
            ]);
          }
        } else {
          await replyLine(event.replyToken, [
            {
              type: 'text',
              text: 'กรุณาพิมพ์รายละเอียดปัญหามาก่อน แล้วค่อยส่งรูปภาพตามมานะครับ',
            },
          ]);
        }
      }
    }

    return NextResponse.json({ status: 'ok' });
  } catch (err) {
    console.error('Webhook Error:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}