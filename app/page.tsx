'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

interface UserInfo {
  line_uid: string;
  name?: string | null;
  department?: string | null;
  location?: string | null;
  phone?: string | null;
  created_at?: string;
}

interface Ticket {
  id: number | string;
  displayId: number;
  created_at: string;
  description: string;
  status: string;
  line_uid: string;
  image_url?: string | null;
  user?: UserInfo | null;
}

interface ChatLog {
  id: number;
  created_at: string;
  line_uid?: string | null;
  question: string;
  answer?: string | null;
  file_tag?: string | null;
  is_answered: boolean;
}

interface DocChunk {
  id: number;
  content: string;
  metadata?: { source?: string } | null;
}

type TabKey = 'overview' | 'tickets' | 'docs' | 'logs' | 'users' | 'broadcast' | 'settings';
type DateMode = 'ALL' | 'SINGLE' | 'RANGE';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
);

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const THAI_WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

// แปลงวันที่เป็นรูปแบบ YYYY-MM-DD ตามเวลาท้องถิ่น
function toLocalYMD(dateInput: string | Date): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// เลื่อนวันที่ตามจำนวนวัน (เช่น -6 สำหรับย้อนหลัง 7 วัน)
function shiftYMD(ymd: string, deltaDays: number): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return '';
  return toLocalYMD(new Date(y, m - 1, d + deltaDays));
}

// แปลง YYYY-MM-DD เป็นวันที่ภาษาไทยแบบย่อ เช่น 4 ธ.ค. 2569
function formatThaiShortDate(ymd: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dateObj = new Date(y, m - 1, d);
  return dateObj.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

// สร้างช่องตารางวันในแต่ละเดือน
function buildCalendarCells(year: number, month: number): (string | null)[] {
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = [];

  for (let i = 0; i < firstWeekday; i++) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const mStr = String(month + 1).padStart(2, '0');
    const dStr = String(day).padStart(2, '0');
    cells.push(`${year}-${mStr}-${dStr}`);
  }
  return cells;
}

// จัดหมวดหมู่ปัญหา IT อัตโนมัติจากรายละเอียดที่แจ้ง
function classifyTicketCategory(desc: string): string {
  const text = desc.toLowerCase();
  if (
    text.includes('hosxp') ||
    text.includes('jhcis') ||
    text.includes('his') ||
    text.includes('สั่งยา') ||
    text.includes('43')
  ) {
    return 'ระบบ HIS (HOSxP/JHCIS)';
  }
  if (
    text.includes('ปริ้น') ||
    text.includes('print') ||
    text.includes('คอม') ||
    text.includes('จอ') ||
    text.includes('เปิดไม่ติด') ||
    text.includes('เมาส์')
  ) {
    return 'อุปกรณ์คอมพิวเตอร์/ปริ้นเตอร์';
  }
  if (
    text.includes('เน็ต') ||
    text.includes('wifi') ||
    text.includes('lan') ||
    text.includes('internet') ||
    text.includes('เครือข่าย')
  ) {
    return 'เครือข่าย/Internet';
  }
  if (
    text.includes('รหัส') ||
    text.includes('login') ||
    text.includes('ล็อกอิน') ||
    text.includes('สิทธิ์') ||
    text.includes('password')
  ) {
    return 'รหัสผ่าน/สิทธิ์ใช้งาน';
  }
  return 'ปัญหาไอทีทั่วไป';
}

// ประเมินความเร่งด่วนจากคำสำคัญ
function isUrgentTicket(desc: string): boolean {
  const text = desc.toLowerCase();
  return (
    text.includes('ด่วน') ||
    text.includes('สั่งยาไม่ได้') ||
    text.includes('เปิดไม่ติด') ||
    text.includes('ล่ม') ||
    text.includes('เข้าระบบไม่ได้')
  );
}

// ชุดไอคอน SVG ตามต้นแบบ
function MenuIcon({ name }: { name: TabKey }) {
  switch (name) {
    case 'overview':
      return (
        <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="currentColor">
          <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
          <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
          <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
          <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
        </svg>
      );
    case 'tickets':
      return (
        <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      );
    case 'docs':
      return (
        <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case 'logs':
      return (
        <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l4 2" />
        </svg>
      );
    case 'users':
      return (
        <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'broadcast':
      return (
        <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 11 18-5v12L3 14v-3z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
      );
    case 'settings':
      return (
        <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
}

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [adminEmail, setAdminEmail] = useState<string>('');

  // State สำหรับปฏิทินเดียวเลือกได้ทั้งวันเดียวและช่วงวัน
  const [todayYMD, setTodayYMD] = useState<string>('');
  const [calYear, setCalYear] = useState<number>(2026);
  const [calMonth, setCalMonth] = useState<number>(11);
  const [dateMode, setDateMode] = useState<DateMode>('ALL');
  const [rangeStart, setRangeStart] = useState<string>('');
  const [rangeEnd, setRangeEnd] = useState<string>('');
  const [hoverDate, setHoverDate] = useState<string>('');
  const [isCalendarOpen, setIsCalendarOpen] = useState<boolean>(false);
  const calendarRef = useRef<HTMLDivElement | null>(null);

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [chatLogs, setChatLogs] = useState<ChatLog[]>([]);
  const [docChunks, setDocChunks] = useState<DocChunk[]>([]);

  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Pending' | 'In Progress' | 'Resolved'>('ALL');

  // State สำหรับหน้าต่างสอนบอท (Train Modal)
  const [trainTarget, setTrainTarget] = useState<ChatLog | null>(null);
  const [trainQuestion, setTrainQuestion] = useState('');
  const [trainAnswer, setTrainAnswer] = useState('');
  const [trainingLoading, setTrainingLoading] = useState(false);

  // State สำหรับหน้า Broadcast
  const [broadcastMsg, setBroadcastMsg] = useState('');
  const [broadcastSending, setBroadcastSending] = useState(false);

  const fetchAllData = async () => {
    const [ticketsRes, usersRes, logsRes, docsRes] = await Promise.all([
      supabase.from('tickets').select('*').order('created_at', { ascending: true }),
      supabase.from('users').select('*'),
      supabase.from('chat_logs').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('documents_43').select('id, content, metadata').order('id', { ascending: true }).limit(100),
    ]);

    const usersList = (usersRes.data || []) as UserInfo[];
    setUsers(usersList);

    const userMap: Record<string, UserInfo> = {};
    usersList.forEach((u) => {
      userMap[u.line_uid] = u;
    });

    // เรียงจากเก่าไปใหม่เพื่อนับเลข displayId = 1, 2, 3... แล้วกลับด้านให้ล่าสุดอยู่บนสุด
    const rawTickets = ticketsRes.data || [];
    const numberedTickets: Ticket[] = rawTickets
      .map((t, idx) => ({
        ...t,
        displayId: idx + 1,
        user: userMap[t.line_uid] || null,
      }))
      .reverse();

    setTickets(numberedTickets);

    if (logsRes.data) setChatLogs(logsRes.data as ChatLog[]);
    if (docsRes.data) setDocChunks(docsRes.data as DocChunk[]);
  };

  useEffect(() => {
    let isMounted = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const now = new Date();
    const currentYMD = toLocalYMD(now);
    setTodayYMD(currentYMD);
    setCalYear(now.getFullYear());
    setCalMonth(now.getMonth());

    const init = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.replace('/login');
        return;
      }

      if (!isMounted) return;
      setAdminEmail(session.user.email || 'แอดมินระบบ IT');
      setCheckingAuth(false);

      await fetchAllData();

      channel = supabase
        .channel('realtime-dashboard')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets' }, () => {
          fetchAllData();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_logs' }, () => {
          fetchAllData();
        })
        .subscribe();
    };

    init();

    return () => {
      isMounted = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  // ปิด Popover ปฏิทินอัตโนมัติเมื่อคลิกพื้นที่ด้านนอก
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setIsCalendarOpen(false);
        setHoverDate('');
      }
    };
    if (isCalendarOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isCalendarOpen]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.replace('/login');
  };

  const updateStatus = async (ticket: Ticket, newStatus: string, closeAfter: boolean = true) => {
    await supabase.from('tickets').update({ status: newStatus }).eq('id', ticket.id);
    await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lineUid: ticket.line_uid,
        status: newStatus,
        description: ticket.description,
      }),
    });

    setTickets((prev) =>
      prev.map((t) => (t.id === ticket.id ? { ...t, status: newStatus } : t))
    );

    if (closeAfter) {
      setSelectedTicket(null);
    } else {
      setSelectedTicket((prev) => (prev ? { ...prev, status: newStatus } : null));
    }
  };

  const handleViewDetails = (ticket: Ticket) => {
    setSelectedTicket(ticket);
    if (ticket.status === 'Pending') {
      updateStatus(ticket, 'In Progress', false);
    }
  };

  const openTrainModal = (log: ChatLog) => {
    setTrainTarget(log);
    setTrainQuestion(log.question);
    setTrainAnswer('');
  };

  const handleTrainSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trainQuestion.trim() || !trainAnswer.trim()) return;
    setTrainingLoading(true);
    try {
      const res = await fetch('/api/train', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          logId: trainTarget?.id,
          question: trainQuestion.trim(),
          answer: trainAnswer.trim(),
        }),
      });
      if (!res.ok) throw new Error('บันทึกไม่สำเร็จ');
      setTrainTarget(null);
      await fetchAllData();
    } catch {
      alert('เกิดข้อผิดพลาดในการสอนบอท กรุณาลองใหม่อีกครั้ง');
    } finally {
      setTrainingLoading(false);
    }
  };

  const handleExportCSV = () => {
    const headers = ['ID', 'เวลาแจ้ง', 'ชื่อผู้แจ้ง', 'กลุ่มงาน', 'สถานที่', 'เบอร์โทร', 'รายละเอียด', 'สถานะ'];
    const rows = filteredTickets.map((t) => [
      t.displayId,
      new Date(t.created_at).toLocaleString('th-TH'),
      t.user?.name || 'ยังไม่ระบุชื่อ',
      t.user?.department || '-',
      t.user?.location || '-',
      t.user?.phone || '-',
      `"${(t.description || '').replace(/"/g, '""')}"`,
      t.status === 'Pending' ? 'รอดำเนินการ' : t.status === 'In Progress' ? 'กำลังแก้ไข' : 'ปิดงานแล้ว',
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `it-helpdesk-report-${todayYMD || 'export'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastMsg.trim()) return;
    if (!confirm('ยืนยันการส่งข้อความ Broadcast ถึงผู้ติดตาม LINE OA ทุกคน? (นับโควตาตามจำนวนผู้ติดตาม)')) return;
    setBroadcastSending(true);
    try {
      const res = await fetch('/api/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: broadcastMsg.trim() }),
      });
      if (!res.ok) throw new Error('ส่งไม่สำเร็จ');
      alert('ส่งข้อความ Broadcast เรียบร้อยแล้ว');
      setBroadcastMsg('');
    } catch {
      alert('ส่งข้อความไม่สำเร็จ กรุณาตรวจสอบโควตา LINE OA หรือการเชื่อมต่อ');
    } finally {
      setBroadcastSending(false);
    }
  };

  // จัดการการคลิกเลือกวันที่ในปฏิทินเดียว
  const handleCalendarDayClick = (clickedYMD: string) => {
    if (todayYMD && clickedYMD > todayYMD) return;

    // คลิกครั้งแรก หรือเริ่มเลือกใหม่ -> เลือกดูวันเดียวทันที
    if (dateMode === 'ALL' || dateMode === 'RANGE' || !rangeStart) {
      setDateMode('SINGLE');
      setRangeStart(clickedYMD);
      setRangeEnd('');
      setHoverDate('');
      return;
    }

    // คลิกครั้งที่สอง -> ขยายเป็นช่วงวันที่ (จากวันแรกถึงวันที่สอง)
    if (dateMode === 'SINGLE') {
      if (clickedYMD === rangeStart) {
        return;
      }
      if (clickedYMD < rangeStart) {
        setRangeEnd(rangeStart);
        setRangeStart(clickedYMD);
      } else {
        setRangeEnd(clickedYMD);
      }
      setDateMode('RANGE');
      setHoverDate('');
    }
  };

  const handlePrevMonth = () => {
    if (calMonth === 0) {
      setCalYear((y) => y - 1);
      setCalMonth(11);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calMonth === 11) {
      setCalYear((y) => y + 1);
      setCalMonth(0);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  // ตรวจสอบว่าวันที่ตรงกับตัวกรองปฏิทินหรือไม่
  const matchesDateFilter = (createdAt: string): boolean => {
    if (dateMode === 'ALL') return true;
    const itemYMD = toLocalYMD(createdAt);
    if (!itemYMD) return true;

    if (dateMode === 'SINGLE') {
      return rangeStart ? itemYMD === rangeStart : true;
    }

    if (dateMode === 'RANGE') {
      const start = rangeStart || '0000-01-01';
      const end = rangeEnd || todayYMD || '9999-12-31';
      return itemYMD >= start && itemYMD <= end;
    }

    return true;
  };

  // ข้อความแสดงบนปุ่มปฏิทิน
  const dateButtonLabel = useMemo(() => {
    if (dateMode === 'ALL') {
      return todayYMD ? `ข้อมูลทั้งหมด - ${formatThaiShortDate(todayYMD)}` : 'ข้อมูลทั้งหมด';
    }
    if (dateMode === 'SINGLE') {
      const label = formatThaiShortDate(rangeStart);
      return rangeStart === todayYMD ? `ข้อมูลวันนี้ - ${label}` : `วันที่ ${label}`;
    }
    const startLabel = formatThaiShortDate(rangeStart);
    const endLabel = rangeEnd === todayYMD ? 'ปัจจุบัน' : formatThaiShortDate(rangeEnd);
    return `${startLabel} - ${endLabel}`;
  }, [dateMode, rangeStart, rangeEnd, todayYMD]);

  // คำนวณสถิติ KPI และข้อมูลกราฟ
  const stats = useMemo(() => {
    const baseTickets = tickets.filter((t) => matchesDateFilter(t.created_at));

    const pendingCount = baseTickets.filter((t) => t.status === 'Pending').length;
    const progressCount = baseTickets.filter((t) => t.status === 'In Progress').length;
    const resolvedCount = baseTickets.filter((t) => t.status === 'Resolved').length;

    const totalQueries = chatLogs.length;
    const answeredQueries = chatLogs.filter((l) => l.is_answered).length;
    const answerRateNum = totalQueries > 0 ? (answeredQueries / totalQueries) * 100 : 100;
    const answerRate = answerRateNum.toFixed(1);

    // นับอันดับแฟ้ม 43 แฟ้มที่ถูกค้นสูงสุด
    const fileCounts: Record<string, number> = {};
    chatLogs.forEach((l) => {
      const tag = l.file_tag || 'ทั่วไป / อื่นๆ';
      fileCounts[tag] = (fileCounts[tag] || 0) + 1;
    });
    const topFiles = Object.entries(fileCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    // นับสัดส่วนหมวดหมู่ปัญหา IT ตามช่วงวันที่ที่เลือก
    const catCounts: Record<string, number> = {};
    baseTickets.forEach((t) => {
      const cat = classifyTicketCategory(t.description || '');
      catCounts[cat] = (catCounts[cat] || 0) + 1;
    });
    const totalCat = baseTickets.length || 1;
    const palette = ['#1E40AF', '#2563EB', '#3B82F6', '#60A5FA', '#93C5FD'];
    const categoryStats = Object.entries(catCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], idx) => ({
        name,
        count,
        percent: Math.round((count / totalCat) * 100),
        color: palette[idx % palette.length],
      }));

    const unansweredLogs = chatLogs.filter((l) => !l.is_answered).slice(0, 5);

    return {
      totalUsers: users.length,
      registeredUsers: users.filter((u) => u.name).length,
      totalQueries,
      totalBaseTickets: baseTickets.length,
      pendingCount,
      progressCount,
      resolvedCount,
      answerRate,
      answerRateNum,
      topFiles,
      categoryStats,
      unansweredLogs,
    };
  }, [tickets, users, chatLogs, dateMode, rangeStart, rangeEnd, todayYMD]);

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (!matchesDateFilter(t.created_at)) return false;
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchDesc = t.description?.toLowerCase().includes(q);
        const matchName = t.user?.name?.toLowerCase().includes(q);
        const matchDept = t.user?.department?.toLowerCase().includes(q);
        const matchId = String(t.displayId).includes(q);
        return matchDesc || matchName || matchDept || matchId;
      }
      return true;
    });
  }, [tickets, statusFilter, searchQuery, dateMode, rangeStart, rangeEnd, todayYMD]);

  const calendarCells = useMemo(() => buildCalendarCells(calYear, calMonth), [calYear, calMonth]);

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F6FA] text-gray-500 font-sans">
        กำลังตรวจสอบสิทธิ์การเข้าใช้งาน...
      </div>
    );
  }

  // ค่าสำหรับ Donut Chart และ Progress Ring
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let cumulativePercent = 0;

  const miniRadius = 20;
  const miniCircumference = 2 * Math.PI * miniRadius;
  const miniOffset = miniCircumference - (stats.answerRateNum / 100) * miniCircumference;

  const sidebarItems: { key: TabKey; label: string; subLabel?: string }[] = [
    { key: 'overview', label: 'ภาพรวมระบบ', subLabel: '(Dashboard)' },
    { key: 'tickets', label: 'จัดการงานแจ้งซ่อม' },
    { key: 'docs', label: 'ข้อมูล 43 แฟ้ม' },
    { key: 'logs', label: 'ประวัติการค้นหา' },
    { key: 'users', label: 'ผู้ใช้งาน & การลงทะเบียน' },
    { key: 'broadcast', label: 'ส่งข้อความ (Broadcast)' },
    { key: 'settings', label: 'ตั้งค่าบอท' },
  ];

  // ปฏิทินเดียวแบบ Interactive (คลิก 1 ครั้ง = วันเดียว, คลิก 2 ครั้งหรือกด "ถึงปัจจุบัน" = ช่วงวัน)
  const renderCalendarPicker = () => {
    // คำนวณช่วงไฮไลต์รวมถึงตอนเลื่อนเมาส์ดูตัวอย่าง
    let visStart = '';
    let visEnd = '';
    if (dateMode === 'RANGE' && rangeStart && rangeEnd) {
      visStart = rangeStart;
      visEnd = rangeEnd;
    } else if (dateMode === 'SINGLE' && rangeStart) {
      if (hoverDate && (!todayYMD || hoverDate <= todayYMD) && hoverDate !== rangeStart) {
        visStart = hoverDate < rangeStart ? hoverDate : rangeStart;
        visEnd = hoverDate < rangeStart ? rangeStart : hoverDate;
      } else {
        visStart = rangeStart;
        visEnd = rangeStart;
      }
    }

    return (
      <div className="relative" ref={calendarRef}>
        <button
          type="button"
          onClick={() => setIsCalendarOpen((prev) => !prev)}
          className={`bg-white hover:bg-gray-50 text-gray-700 border px-3.5 py-1.5 rounded-lg text-xs font-medium shadow-xs flex items-center gap-2 cursor-pointer transition-colors ${
            dateMode !== 'ALL' ? 'border-[#2672D9] text-[#2672D9] bg-blue-50/40' : 'border-gray-200'
          }`}
        >
          <svg className="w-4 h-4 text-[#2672D9]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <span>{dateButtonLabel}</span>
          <svg className="w-3.5 h-3.5 text-gray-500" viewBox="0 0 24 24" fill="currentColor">
            <path d="M7 10l5 5 5-5z" />
          </svg>
        </button>

        {isCalendarOpen && (
          <div className="absolute right-0 mt-2 w-[310px] bg-white rounded-xl shadow-xl border border-gray-200 p-3.5 z-40 space-y-3 text-xs select-none">
            {/* แถบปุ่มลัดด้านบน */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDateMode('ALL');
                  setRangeStart('');
                  setRangeEnd('');
                  setHoverDate('');
                }}
                className={`py-1.5 px-2 rounded-lg font-semibold cursor-pointer transition-colors ${
                  dateMode === 'ALL'
                    ? 'bg-[#2672D9] text-white'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                }`}
              >
                ทั้งหมด
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!todayYMD) return;
                  const [y, m] = todayYMD.split('-').map(Number);
                  setCalYear(y);
                  setCalMonth(m - 1);
                  setDateMode('SINGLE');
                  setRangeStart(todayYMD);
                  setRangeEnd('');
                  setHoverDate('');
                }}
                className={`py-1.5 px-2 rounded-lg font-semibold cursor-pointer transition-colors ${
                  dateMode === 'SINGLE' && rangeStart === todayYMD
                    ? 'bg-[#2672D9] text-white'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                }`}
              >
                วันนี้
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!todayYMD) return;
                  const start7 = shiftYMD(todayYMD, -6);
                  const [y, m] = todayYMD.split('-').map(Number);
                  setCalYear(y);
                  setCalMonth(m - 1);
                  setDateMode('RANGE');
                  setRangeStart(start7);
                  setRangeEnd(todayYMD);
                  setHoverDate('');
                }}
                className={`py-1.5 px-2 rounded-lg font-semibold cursor-pointer transition-colors ${
                  dateMode === 'RANGE' &&
                  rangeEnd === todayYMD &&
                  rangeStart === shiftYMD(todayYMD, -6)
                    ? 'bg-[#2672D9] text-white'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                }`}
              >
                7 วันล่าสุด
              </button>
            </div>

            {/* ส่วนหัวเปลี่ยนเดือน/ปี พ.ศ. */}
            <div className="flex items-center justify-between px-1 pt-1">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600 cursor-pointer"
                title="เดือนก่อนหน้า"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>

              <span className="font-bold text-[13.5px] text-gray-800">
                {THAI_MONTHS[calMonth]} {calYear + 543}
              </span>

              <button
                type="button"
                onClick={handleNextMonth}
                className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600 cursor-pointer"
                title="เดือนถัดไป"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>

            {/* หัวตารางวันในสัปดาห์ */}
            <div className="grid grid-cols-7 text-center text-[11px] font-bold text-gray-400">
              {THAI_WEEKDAYS.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>

            {/* ตารางวันที่ (1 ปฏิทินเดียว) */}
            <div
              className="grid grid-cols-7 gap-y-1 text-center"
              onMouseLeave={() => setHoverDate('')}
            >
              {calendarCells.map((cellYMD, idx) => {
                if (!cellYMD) {
                  return <div key={`empty-${idx}`} className="h-8" />;
                }

                const dayNumber = Number(cellYMD.split('-')[2]);
                const isFuture = Boolean(todayYMD && cellYMD > todayYMD);
                const isToday = cellYMD === todayYMD;
                const isStart = Boolean(visStart && cellYMD === visStart);
                const isEnd = Boolean(visEnd && cellYMD === visEnd);
                const isInBetween = Boolean(visStart && visEnd && cellYMD > visStart && cellYMD < visEnd);

                let cellClass = 'h-8 w-full flex items-center justify-center text-xs transition-colors ';
                if (isFuture) {
                  cellClass += 'text-gray-300 cursor-not-allowed';
                } else if (isStart || isEnd) {
                  cellClass += 'bg-[#2672D9] text-white font-bold rounded-lg cursor-pointer shadow-xs';
                } else if (isInBetween) {
                  cellClass += 'bg-blue-100 text-[#1E3A8A] font-semibold cursor-pointer';
                } else if (isToday) {
                  cellClass += 'border border-[#2672D9] text-[#2672D9] font-bold rounded-lg hover:bg-blue-50 cursor-pointer';
                } else {
                  cellClass += 'text-gray-700 hover:bg-gray-100 rounded-lg cursor-pointer';
                }

                return (
                  <button
                    key={cellYMD}
                    type="button"
                    disabled={isFuture}
                    onClick={() => handleCalendarDayClick(cellYMD)}
                    onMouseEnter={() => {
                      if (!isFuture && dateMode === 'SINGLE') {
                        setHoverDate(cellYMD);
                      }
                    }}
                    className={cellClass}
                  >
                    {dayNumber}
                  </button>
                );
              })}
            </div>

            {/* แถบสถานะและปุ่มลัด "ถึงปัจจุบัน" */}
            <div className="pt-2.5 border-t border-gray-100 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-gray-600">
                {dateMode === 'ALL' && <span>คลิก 1 วันเพื่อดูวันเดียว หรือคลิก 2 วันเพื่อเลือกช่วง</span>}
                {dateMode === 'SINGLE' && (
                  <span>
                    เลือก: <strong className="text-[#2672D9]">{formatThaiShortDate(rangeStart)}</strong> (วันเดียว)
                  </span>
                )}
                {dateMode === 'RANGE' && (
                  <span>
                    ช่วง: <strong className="text-[#2672D9]">{formatThaiShortDate(rangeStart)}</strong> ถึง{' '}
                    <strong className="text-[#2672D9]">
                      {rangeEnd === todayYMD ? 'ปัจจุบัน' : formatThaiShortDate(rangeEnd)}
                    </strong>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {dateMode === 'SINGLE' && rangeStart && todayYMD && rangeStart < todayYMD && (
                  <button
                    type="button"
                    onClick={() => {
                      setDateMode('RANGE');
                      setRangeEnd(todayYMD);
                      setHoverDate('');
                    }}
                    className="flex-1 bg-blue-50 hover:bg-blue-100 text-[#2672D9] border border-blue-200 py-1.5 px-2.5 rounded-lg font-semibold text-[11px] cursor-pointer"
                  >
                    ถึงปัจจุบัน ({formatThaiShortDate(todayYMD)})
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsCalendarOpen(false);
                    setHoverDate('');
                  }}
                  className="ml-auto bg-[#2672D9] hover:bg-blue-700 text-white py-1.5 px-4 rounded-lg font-semibold text-[11.5px] cursor-pointer"
                >
                  ตกลง
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#F3F6FA] font-sans text-[#1E293B]">
      {/* ================= Sidebar ซ้าย ================= */}
      <aside className="w-[250px] bg-[#113255] text-white flex flex-col shrink-0 select-none">
        {/* Logo Header */}
        <div className="px-5 py-5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#2684FF] flex items-center justify-center shadow-md shrink-0">
            <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="8" width="18" height="12" rx="4" />
              <circle cx="9" cy="14" r="1.5" fill="currentColor" />
              <circle cx="15" cy="14" r="1.5" fill="currentColor" />
              <path d="M12 4v4" />
              <circle cx="12" cy="3" r="1" fill="currentColor" />
            </svg>
          </div>
          <div className="leading-snug">
            <p className="font-bold text-[13px] tracking-tight text-white">ระบบผู้ช่วย LINE OA:</p>
            <p className="font-semibold text-[12px] text-blue-100">43 แฟ้ม &amp; แจ้งซ่อม IT</p>
          </div>
        </div>

        {/* Navigation Menu */}
        <nav className="flex-1 px-3 py-2 space-y-1 text-[13.5px]">
          {sidebarItems.map((item) => {
            const isActive = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all cursor-pointer text-left ${
                  isActive
                    ? 'bg-[#2672D9] text-white font-semibold shadow-sm'
                    : 'text-slate-200 hover:bg-white/10 font-normal'
                }`}
              >
                <span className="flex items-center gap-3 leading-tight">
                  <MenuIcon name={item.key} />
                  <span>
                    {item.label}
                    {item.subLabel && <span className="block text-[12px] opacity-90">{item.subLabel}</span>}
                  </span>
                </span>
                {item.key === 'tickets' && stats.pendingCount > 0 && (
                  <span className="bg-red-500 text-white text-[11px] font-bold px-2 py-0.5 rounded-full">
                    {stats.pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 text-[11px] text-blue-200/80 leading-relaxed">
          <p className="font-semibold text-white">กลุ่มงานสุขภาพดิจิทัล</p>
          <p>สำนักงานสาธารณสุขจังหวัดขอนแก่น</p>
        </div>
      </aside>

      {/* ================= พื้นที่เนื้อหาหลัก ================= */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navbar */}
        <header className="bg-white border-b border-gray-200/80 px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-bold text-[#1E293B] text-[15px]">
              ระบบผู้ช่วย LINE OA: 43 แฟ้ม &amp; แจ้งซ่อม IT
            </h1>
            <div className="flex items-center gap-1.5 text-[12px] text-emerald-600 font-medium mt-0.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              LINE OA: ออนไลน์ (Online)
            </div>
          </div>

          <div className="flex items-center gap-4 flex-wrap">
            {/* Search Box */}
            <div className="relative">
              <svg
                className="w-4 h-4 text-gray-400 absolute left-3 top-2.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="แถบค้นหา"
                className="w-56 sm:w-64 pl-9 pr-3 py-1.5 text-[13px] bg-[#F1F5F9] border border-gray-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500"
              />
            </div>

            {/* Chat Icon Button */}
            <button
              onClick={() => setActiveTab('logs')}
              title="ประวัติการสนทนา"
              className="p-2 text-gray-500 hover:text-blue-600 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </button>

            {/* Bell Notification Button */}
            <button
              onClick={() => setActiveTab('tickets')}
              title="รายการแจ้งซ่อมรอดำเนินการ"
              className="relative p-2 text-gray-500 hover:text-blue-600 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {stats.pendingCount > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                  {stats.pendingCount}
                </span>
              )}
            </button>

            {/* Admin Profile & Logout */}
            <div className="flex items-center gap-2.5 pl-2 border-l border-gray-200">
              <span className="text-[13px] font-semibold text-gray-700 hidden md:inline">
                แอดมินระบบ IT
              </span>
              <div
                title={adminEmail}
                className="w-8 h-8 rounded-full bg-[#1E3A5F] text-white flex items-center justify-center"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z" />
                </svg>
              </div>
              <button
                onClick={handleLogout}
                className="text-xs text-red-600 hover:bg-red-50 border border-red-200 px-2.5 py-1 rounded-md font-medium cursor-pointer"
              >
                ออกจากระบบ
              </button>
            </div>
          </div>
        </header>

        {/* Main Body */}
        <main className="p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {/* ==================== TAB 1: ภาพรวมระบบ (OVERVIEW) ==================== */}
          {activeTab === 'overview' && (
            <>
              {/* Title Bar & Unified Calendar Picker */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[22px] font-bold text-[#1E293B]">ภาพรวมระบบ</h2>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleExportCSV}
                    className="bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 px-3.5 py-1.5 rounded-lg text-xs font-medium shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <svg className="w-3.5 h-3.5 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    Export CSV
                  </button>

                  {renderCalendarPicker()}
                </div>
              </div>

              {/* KPI Cards 5 ใบตามภาพต้นแบบ */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {/* Card 1 */}
                <div className="bg-white px-5 py-4 rounded-xl border border-gray-200/80 shadow-xs">
                  <p className="text-[13px] font-semibold text-gray-600">ผู้ใช้งาน LINE OA ทั้งหมด</p>
                  <div className="mt-2.5 flex items-center gap-2.5">
                    <span className="text-[26px] font-extrabold text-[#0F172A] leading-none">
                      {stats.totalUsers.toLocaleString()} คน
                    </span>
                    <span className="text-[11px] font-bold bg-[#DCFCE7] text-[#15803D] px-2 py-0.5 rounded-full">
                      +{stats.registeredUsers} ลงทะเบียน
                    </span>
                  </div>
                </div>

                {/* Card 2 */}
                <div className="bg-white px-5 py-4 rounded-xl border border-gray-200/80 shadow-xs">
                  <p className="text-[13px] font-semibold text-gray-600">การสืบค้น 43 แฟ้ม (สะสม)</p>
                  <div className="mt-2.5">
                    <span className="text-[26px] font-extrabold text-[#0F172A] leading-none">
                      {stats.totalQueries.toLocaleString()} ครั้ง
                    </span>
                  </div>
                </div>

                {/* Card 3 */}
                <div className="bg-white px-5 py-4 rounded-xl border border-gray-200/80 shadow-xs">
                  <p className="text-[13px] font-semibold text-gray-600">
                    {dateMode === 'ALL'
                      ? 'ใบงานแจ้งซ่อมทั้งหมด'
                      : dateMode === 'SINGLE'
                      ? rangeStart === todayYMD
                        ? 'ใบงานแจ้งซ่อมวันนี้'
                        : `ใบงานวันที่ ${formatThaiShortDate(rangeStart)}`
                      : 'ใบงานแจ้งซ่อมตามช่วงวันที่'}
                  </p>
                  <div className="mt-2">
                    <span className="text-[26px] font-extrabold text-[#0F172A] leading-none">
                      {stats.totalBaseTickets} รายการ
                    </span>
                    <p className="text-[12px] mt-1.5 font-medium">
                      <span className="text-[#DC2626] font-semibold">ใหม่ {stats.pendingCount}</span>{' '}
                      <span className="text-gray-300">|</span>{' '}
                      <span className="text-[#D97706] font-semibold">กำลังทำ {stats.progressCount}</span>{' '}
                      <span className="text-gray-300">|</span>{' '}
                      <span className="text-[#16A34A] font-semibold">เสร็จแล้ว {stats.resolvedCount}</span>
                    </p>
                  </div>
                </div>

                {/* Card 4 */}
                <div className="bg-white px-5 py-4 rounded-xl border border-gray-200/80 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-[13px] font-semibold text-gray-600">อัตราการตอบกลับของบอท</p>
                    <p className="text-[26px] font-extrabold text-[#0F172A] leading-none mt-2.5">
                      {stats.answerRate}%
                    </p>
                  </div>
                  <svg className="w-12 h-12 -rotate-90 shrink-0" viewBox="0 0 48 48">
                    <circle
                      cx="24"
                      cy="24"
                      r={miniRadius}
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth="5"
                    />
                    <circle
                      cx="24"
                      cy="24"
                      r={miniRadius}
                      fill="none"
                      stroke="#2684FF"
                      strokeWidth="5"
                      strokeDasharray={miniCircumference}
                      strokeDashoffset={miniOffset}
                      strokeLinecap="round"
                    />
                  </svg>
                </div>

                {/* Card 5 */}
                <div className="bg-white px-5 py-4 rounded-xl border border-gray-200/80 shadow-xs">
                  <p className="text-[13px] font-semibold text-gray-600">ความพึงพอใจเฉลี่ย (CSAT)</p>
                  <div className="mt-2.5 flex items-center gap-2">
                    <span className="text-[26px] font-extrabold text-[#0F172A] leading-none">
                      4.8 / 5
                    </span>
                    <svg className="w-6 h-6 text-[#F59E0B]" viewBox="0 0 24 24" fill="currentColor">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                  </div>
                </div>
              </div>

              {/* Charts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* กราฟซ้าย: แฟ้ม 43 แฟ้มที่ถูกค้นสูงสุด */}
                <div className="bg-white p-5 rounded-xl border border-gray-200/80 shadow-xs">
                  <h3 className="font-bold text-[#1E293B] text-[15px] mb-4">
                    แฟ้ม 43 แฟ้มที่ถูกค้นสูงสุด
                  </h3>
                  {stats.topFiles.length === 0 ? (
                    <div className="h-48 flex items-center justify-center text-xs text-gray-400">
                      ยังไม่มีประวัติการสืบค้น 43 แฟ้ม (ลองพิมพ์ถามบอทใน LINE เพื่อเก็บสถิติ)
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {stats.topFiles.map(([fileName, count]) => {
                        const maxVal = stats.topFiles[0][1] || 1;
                        const widthPct = Math.max(8, Math.round((count / maxVal) * 85));
                        return (
                          <div key={fileName} className="flex items-center gap-3 text-xs">
                            <span className="w-28 font-medium text-gray-700 truncate text-right">
                              {fileName}
                            </span>
                            <div className="flex-1 flex items-center gap-2">
                              <div
                                className="bg-[#2684FF] h-6 rounded-xs transition-all duration-500"
                                style={{ width: `${widthPct}%` }}
                              />
                              <span className="font-semibold text-gray-700">{count}</span>
                            </div>
                          </div>
                        );
                      })}
                      {/* แกน X ด้านล่าง */}
                      <div className="flex items-center gap-3 pt-1">
                        <span className="w-28" />
                        <div className="flex-1 flex justify-between text-[11px] text-gray-500 border-t border-gray-200 pt-1.5 pr-6">
                          <span>0</span>
                          <span>{Math.ceil((stats.topFiles[0][1] || 5) * 0.25)}</span>
                          <span>{Math.ceil((stats.topFiles[0][1] || 5) * 0.5)}</span>
                          <span>{Math.ceil((stats.topFiles[0][1] || 5) * 0.75)}</span>
                          <span>{stats.topFiles[0][1] || 5}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* กราฟขวา: ปัญหา IT ที่แจ้งมากที่สุด (Donut Chart) */}
                <div className="bg-white p-5 rounded-xl border border-gray-200/80 shadow-xs">
                  <h3 className="font-bold text-[#1E293B] text-[15px] mb-4">
                    ปัญหา IT ที่แจ้งมากที่สุด
                  </h3>
                  {stats.categoryStats.length === 0 ? (
                    <div className="h-48 flex items-center justify-center text-xs text-gray-400">
                      ไม่พบข้อมูลใบงานแจ้งซ่อมในช่วงวันที่ที่เลือก
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-7 py-2">
                      <svg width="150" height="150" viewBox="0 0 144 144" className="-rotate-90 shrink-0">
                        {stats.categoryStats.map((item) => {
                          const gap = stats.categoryStats.length > 1 ? 2 : 0;
                          const segLen = Math.max(0, (item.percent / 100) * circumference - gap);
                          const strokeDasharray = `${segLen} ${circumference}`;
                          const strokeDashoffset = -((cumulativePercent / 100) * circumference);
                          cumulativePercent += item.percent;
                          return (
                            <circle
                              key={item.name}
                              cx="72"
                              cy="72"
                              r={radius}
                              fill="transparent"
                              stroke={item.color}
                              strokeWidth="24"
                              strokeDasharray={strokeDasharray}
                              strokeDashoffset={strokeDashoffset}
                            />
                          );
                        })}
                      </svg>

                      <div className="space-y-2.5 text-xs w-full max-w-xs">
                        {stats.categoryStats.map((item) => (
                          <div key={item.name} className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 truncate">
                              <span
                                className="w-3 h-3 rounded-xs shrink-0"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="text-gray-700 font-medium truncate">{item.name}</span>
                            </div>
                            <span className="font-bold text-gray-800 shrink-0">
                              {item.percent}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Row: คิวงานแจ้งซ่อมล่าสุด + คำค้นหาที่บอทตอบไม่ได้ */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* ซ้าย 2 คอลัมน์: รายการแจ้งซ่อม IT (คิวงานล่าสุด) */}
                <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200/80 shadow-xs overflow-hidden">
                  <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                    <h3 className="font-bold text-[#1E293B] text-[15px]">
                      รายการแจ้งซ่อม IT (คิวงานล่าสุด)
                    </h3>
                    <button
                      onClick={() => setActiveTab('tickets')}
                      className="text-xs text-[#2672D9] hover:underline font-semibold cursor-pointer"
                    >
                      ดูทั้งหมด
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="min-w-full text-[12.5px]">
                      <thead className="bg-[#F8FAFC] text-gray-600 border-b border-gray-100">
                        <tr>
                          <th className="py-3 px-4 text-left font-bold">ID</th>
                          <th className="py-3 px-4 text-left font-bold">เวลาที่แจ้ง</th>
                          <th className="py-3 px-4 text-left font-bold">ผู้แจ้ง/แผนก</th>
                          <th className="py-3 px-4 text-left font-bold">รายละเอียดปัญหา</th>
                          <th className="py-3 px-4 text-center font-bold">ความเร่งด่วน</th>
                          <th className="py-3 px-4 text-center font-bold">สถานะ</th>
                          <th className="py-3 px-4 text-center font-bold">จัดการ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {filteredTickets.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-xs text-gray-400">
                              ไม่พบรายการแจ้งซ่อมในช่วงวันที่หรือเงื่อนไขที่เลือก
                            </td>
                          </tr>
                        ) : (
                          filteredTickets.slice(0, 6).map((ticket) => {
                            const urgent = isUrgentTicket(ticket.description || '');
                            return (
                              <tr key={ticket.id} className="hover:bg-blue-50/40">
                                <td className="py-3 px-4 font-bold text-gray-800">
                                  {ticket.displayId}
                                </td>
                                <td className="py-3 px-4 text-gray-600 whitespace-nowrap">
                                  {new Date(ticket.created_at).toLocaleString('th-TH', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })}
                                </td>
                                <td className="py-3 px-4">
                                  <p className="font-semibold text-gray-800">
                                    {ticket.user?.name || 'ยังไม่ระบุชื่อ'}
                                  </p>
                                  <p className="text-[11px] text-gray-500">
                                    {ticket.user?.department || '-'}
                                  </p>
                                </td>
                                <td className="py-3 px-4 max-w-[190px]">
                                  <p className="truncate font-medium text-gray-800">
                                    {ticket.description}
                                  </p>
                                  {ticket.image_url && (
                                    <span className="text-[11px] text-[#2672D9]">มีรูปภาพแนบ</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-center">
                                  <span
                                    className={`px-3 py-1 rounded-full text-[11px] font-bold inline-block ${
                                      urgent
                                        ? 'bg-[#DC2626] text-white'
                                        : 'bg-[#EAB308] text-white'
                                    }`}
                                  >
                                    {urgent ? 'ด่วนมาก' : 'ปกติ'}
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-center">
                                  <span
                                    className={`px-3 py-1 rounded-full text-[11px] font-bold inline-block whitespace-nowrap ${
                                      ticket.status === 'Pending'
                                        ? 'bg-[#64748B] text-white'
                                        : ticket.status === 'In Progress'
                                        ? 'bg-[#F97316] text-white'
                                        : 'bg-[#16A34A] text-white'
                                    }`}
                                  >
                                    {ticket.status === 'Pending'
                                      ? 'รอดำเนินการ'
                                      : ticket.status === 'In Progress'
                                      ? 'กำลังแก้ไข'
                                      : 'ปิดงานแล้ว'}
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-center">
                                  <button
                                    onClick={() => handleViewDetails(ticket)}
                                    className="bg-[#2672D9] hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-xs whitespace-nowrap cursor-pointer"
                                  >
                                    รับงาน / อัปเดตผ่าน LINE
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* ขวา 1 คอลัมน์: คำค้นหาที่บอทตอบไม่ได้ (Unanswered Queries) */}
                <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs p-5 flex flex-col">
                  <h3 className="font-bold text-[#1E293B] text-[15px] mb-3">
                    คำค้นหาที่บอทตอบไม่ได้ (Unanswered Queries)
                  </h3>
                  {stats.unansweredLogs.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-gray-400 text-center py-8">
                      ยังไม่มีคำถามที่บอทตอบไม่ได้ในขณะนี้
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100">
                      {stats.unansweredLogs.map((log) => (
                        <div key={log.id} className="py-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-gray-800 truncate">
                              {log.question}
                            </p>
                          </div>
                          <button
                            onClick={() => openTrainModal(log)}
                            className="shrink-0 bg-[#2672D9] hover:bg-blue-700 text-white text-[11.5px] font-semibold px-3.5 py-1.5 rounded-lg shadow-xs cursor-pointer"
                          >
                            สอนบอท (Train)
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* ==================== TAB 2: จัดการงานแจ้งซ่อม ==================== */}
          {activeTab === 'tickets' && (
            <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs overflow-hidden">
              <div className="p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-bold text-[#1E293B] text-base">
                  รายการใบงานแจ้งซ่อม IT ทั้งหมด ({filteredTickets.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {renderCalendarPicker()}
                  {(['ALL', 'Pending', 'In Progress', 'Resolved'] as const).map((st) => (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                        statusFilter === st
                          ? 'bg-[#2672D9] text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {st === 'ALL'
                        ? 'ทั้งหมด'
                        : st === 'Pending'
                        ? 'รอดำเนินการ'
                        : st === 'In Progress'
                        ? 'กำลังแก้ไข'
                        : 'ปิดงานแล้ว'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-[#F8FAFC] text-gray-700 border-b border-gray-100">
                    <tr>
                      <th className="py-3.5 px-5 text-left font-bold">ID</th>
                      <th className="py-3.5 px-5 text-left font-bold">เวลาแจ้ง</th>
                      <th className="py-3.5 px-5 text-left font-bold">ผู้แจ้ง / กลุ่มงาน</th>
                      <th className="py-3.5 px-5 text-left font-bold">รายละเอียด</th>
                      <th className="py-3.5 px-5 text-center font-bold">สถานะ</th>
                      <th className="py-3.5 px-5 text-center font-bold">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredTickets.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-xs text-gray-400">
                          ไม่พบรายการใบงานแจ้งซ่อมในช่วงวันที่หรือเงื่อนไขที่เลือก
                        </td>
                      </tr>
                    ) : (
                      filteredTickets.map((ticket) => (
                        <tr key={ticket.id} className="hover:bg-blue-50/40">
                          <td className="py-3.5 px-5 font-bold">{ticket.displayId}</td>
                          <td className="py-3.5 px-5 text-gray-600 whitespace-nowrap">
                            {new Date(ticket.created_at).toLocaleString('th-TH', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="py-3.5 px-5">
                            <p className="font-semibold">{ticket.user?.name || 'ยังไม่ระบุชื่อ'}</p>
                            <p className="text-xs text-gray-500">{ticket.user?.department || '-'}</p>
                          </td>
                          <td className="py-3.5 px-5 max-w-md">
                            <p className="truncate">{ticket.description}</p>
                            {ticket.image_url && (
                              <span className="text-xs text-[#2672D9]">มีรูปภาพแนบ</span>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-center">
                            <span
                              className={`px-3 py-1 text-xs font-bold rounded-full inline-block w-28 ${
                                ticket.status === 'Pending'
                                  ? 'bg-[#64748B] text-white'
                                  : ticket.status === 'In Progress'
                                  ? 'bg-[#F97316] text-white'
                                  : 'bg-[#16A34A] text-white'
                              }`}
                            >
                              {ticket.status === 'Pending'
                                ? 'รอดำเนินการ'
                                : ticket.status === 'In Progress'
                                ? 'กำลังแก้ไข'
                                : 'ปิดงานแล้ว'}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-center">
                            <button
                              onClick={() => handleViewDetails(ticket)}
                              className="bg-[#2672D9] hover:bg-blue-700 text-white px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              รับงาน / อัปเดตผ่าน LINE
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== TAB 3: ข้อมูล 43 แฟ้ม ==================== */}
          {activeTab === 'docs' && (
            <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-[#1E293B] text-base">
                    ฐานความรู้โครงสร้างข้อมูล 43 แฟ้มในระบบ ({docChunks.length} ชุดข้อมูล)
                  </h2>
                  <p className="text-xs text-gray-500">
                    ข้อมูลที่ใช้สำหรับให้ AI RAG ค้นหาและตอบคำถามเจ้าหน้าที่ผ่าน LINE OA
                  </p>
                </div>
                <button
                  onClick={() => {
                    setTrainQuestion('');
                    setTrainAnswer('');
                    setTrainTarget({ id: 0, created_at: '', question: '', is_answered: false });
                  }}
                  className="bg-[#2672D9] hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 rounded-lg cursor-pointer"
                >
                  + เพิ่มความรู้ให้บอท
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {docChunks.map((doc, idx) => (
                  <div key={doc.id} className="p-3.5 rounded-lg border border-gray-200 bg-gray-50 text-xs space-y-1.5">
                    <div className="flex justify-between text-[11px] font-semibold text-[#2672D9]">
                      <span>#{idx + 1}</span>
                      <span>{doc.metadata?.source || '43-files-standard'}</span>
                    </div>
                    <p className="text-gray-700 line-clamp-4 whitespace-pre-wrap">{doc.content}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ==================== TAB 4: ประวัติการค้นหา ==================== */}
          {activeTab === 'logs' && (
            <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs overflow-hidden">
              <div className="p-5 border-b border-gray-100">
                <h2 className="font-bold text-[#1E293B] text-base">
                  ประวัติการถาม-ตอบ AI 43 แฟ้ม ({chatLogs.length} รายการล่าสุด)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead className="bg-[#F8FAFC] text-gray-600 border-b">
                    <tr>
                      <th className="py-3 px-4 text-left font-bold">เวลา</th>
                      <th className="py-3 px-4 text-left font-bold">หมวดแฟ้ม</th>
                      <th className="py-3 px-4 text-left font-bold">คำถามจากเจ้าหน้าที่</th>
                      <th className="py-3 px-4 text-left font-bold">คำตอบของบอท</th>
                      <th className="py-3 px-4 text-center font-bold">สถานะการตอบ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {chatLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-gray-50">
                        <td className="py-3 px-4 whitespace-nowrap text-gray-500">
                          {new Date(log.created_at).toLocaleString('th-TH', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#2672D9]">{log.file_tag || '-'}</td>
                        <td className="py-3 px-4 font-medium max-w-xs">{log.question}</td>
                        <td className="py-3 px-4 text-gray-600 max-w-md truncate">{log.answer || '-'}</td>
                        <td className="py-3 px-4 text-center">
                          {log.is_answered ? (
                            <span className="bg-emerald-100 text-emerald-700 px-2.5 py-1 rounded-full font-bold">
                              ตอบสำเร็จ
                            </span>
                          ) : (
                            <button
                              onClick={() => openTrainModal(log)}
                              className="bg-[#2672D9] text-white px-3 py-1 rounded-full font-bold cursor-pointer"
                            >
                              สอนบอท (Train)
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== TAB 5: ผู้ใช้งาน & การลงทะเบียน ==================== */}
          {activeTab === 'users' && (
            <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs overflow-hidden">
              <div className="p-5 border-b border-gray-100">
                <h2 className="font-bold text-[#1E293B] text-base">
                  รายชื่อเจ้าหน้าที่ผู้ใช้งาน LINE OA ({users.length} บัญชี)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-[#F8FAFC] text-gray-600 border-b">
                    <tr>
                      <th className="py-3 px-5 text-left font-bold">ลำดับ</th>
                      <th className="py-3 px-5 text-left font-bold">ชื่อ-นามสกุล</th>
                      <th className="py-3 px-5 text-left font-bold">กลุ่มงาน / แผนก</th>
                      <th className="py-3 px-5 text-left font-bold">สถานที่ / ห้อง</th>
                      <th className="py-3 px-5 text-left font-bold">เบอร์โทรศัพท์</th>
                      <th className="py-3 px-5 text-center font-bold">สถานะลงทะเบียน</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {users.map((u, idx) => (
                      <tr key={u.line_uid} className="hover:bg-gray-50">
                        <td className="py-3 px-5 font-bold text-gray-600">{idx + 1}</td>
                        <td className="py-3 px-5 font-semibold">{u.name || '(ยังไม่ระบุชื่อ)'}</td>
                        <td className="py-3 px-5 text-gray-600">{u.department || '-'}</td>
                        <td className="py-3 px-5 text-gray-600">{u.location || '-'}</td>
                        <td className="py-3 px-5 text-[#2672D9]">{u.phone || '-'}</td>
                        <td className="py-3 px-5 text-center">
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-bold ${
                              u.name
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-gray-100 text-gray-500'
                            }`}
                          >
                            {u.name ? 'ลงทะเบียนแล้ว' : 'ยังไม่ลงทะเบียน'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== TAB 6: ส่งข้อความ (BROADCAST) ==================== */}
          {activeTab === 'broadcast' && (
            <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs p-6 max-w-2xl space-y-4">
              <div>
                <h2 className="font-bold text-[#1E293B] text-base">
                  ส่งข้อความประกาศถึงผู้ใช้งาน LINE OA (Broadcast)
                </h2>
                <p className="text-xs text-gray-500 mt-1">
                  ใช้สำหรับแจ้งข่าวสารด่วน เช่น แจ้งปิดปรับปรุงระบบ HOSxP หรือประกาศอัปเดตโครงสร้าง 43 แฟ้ม
                </p>
              </div>
              <form onSubmit={handleBroadcastSubmit} className="space-y-4">
                <textarea
                  rows={5}
                  required
                  value={broadcastMsg}
                  onChange={(e) => setBroadcastMsg(e.target.value)}
                  placeholder="พิมพ์ข้อความประกาศที่ต้องการส่งถึงเจ้าหน้าที่ทุกคน..."
                  className="w-full border border-gray-300 rounded-xl p-3.5 text-sm focus:outline-none focus:border-[#2672D9]"
                />
                <div className="flex items-center justify-between">
                  <span className="text-xs text-amber-600">
                    หมายเหตุ: แผนฟรี LINE OA มีโควตาข้อความ Broadcast/Push รวม 300 ข้อความ/เดือน
                  </span>
                  <button
                    type="submit"
                    disabled={broadcastSending}
                    className="bg-[#2672D9] hover:bg-blue-700 text-white px-5 py-2.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {broadcastSending ? 'กำลังส่งข้อความ...' : 'ส่งข้อความ Broadcast'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ==================== TAB 7: ตั้งค่าบอท ==================== */}
          {activeTab === 'settings' && (
            <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs p-6 max-w-2xl space-y-4 text-sm">
              <h2 className="font-bold text-[#1E293B] text-base">ข้อมูลการเชื่อมต่อระบบและตั้งค่าบอท</h2>
              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                <div className="p-4 flex justify-between bg-gray-50/60">
                  <span className="text-gray-600">สถานะ Webhook</span>
                  <span className="font-semibold text-emerald-600">ออนไลน์ (Vercel Cloud 24 ชม.)</span>
                </div>
                <div className="p-4 flex justify-between">
                  <span className="text-gray-600">โมเดล AI ประมวลผลคำตอบ</span>
                  <span className="font-semibold text-gray-800">Gemini 3.5 Flash-Lite + Embedding-001</span>
                </div>
                <div className="p-4 flex justify-between bg-gray-50/60">
                  <span className="text-gray-600">ฐานข้อมูลเวกเตอร์ (pgvector)</span>
                  <span className="font-semibold text-gray-800">Supabase ({docChunks.length} ชุดข้อมูล)</span>
                </div>
                <div className="p-4 flex justify-between">
                  <span className="text-gray-600">จำนวนผู้ใช้งานในระบบ</span>
                  <span className="font-semibold text-gray-800">{users.length} บัญชี</span>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ================= Modal รายละเอียดใบงานแจ้งซ่อม ================= */}
      {selectedTicket && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full flex flex-col max-h-[90vh] overflow-hidden">
            <div className="bg-[#113255] px-6 py-4 flex justify-between items-center shrink-0">
              <h2 className="text-white font-bold text-lg">
                รายละเอียดการแจ้งปัญหา #{selectedTicket.displayId}
              </h2>
              <button
                onClick={() => setSelectedTicket(null)}
                className="text-white/80 hover:text-white text-3xl leading-none cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <span className="text-gray-500">ชื่อ-นามสกุล: </span>
                  <span className="font-semibold">{selectedTicket.user?.name || 'ยังไม่ลงทะเบียน'}</span>
                </div>
                <div>
                  <span className="text-gray-500">กลุ่มงาน: </span>
                  <span className="font-semibold">{selectedTicket.user?.department || '-'}</span>
                </div>
                <div>
                  <span className="text-gray-500">สถานที่: </span>
                  <span className="font-semibold">{selectedTicket.user?.location || '-'}</span>
                </div>
                <div>
                  <span className="text-gray-500">เบอร์โทร: </span>
                  {selectedTicket.user?.phone ? (
                    <a
                      href={`tel:${selectedTicket.user.phone}`}
                      className="font-semibold text-[#2672D9] hover:underline"
                    >
                      {selectedTicket.user.phone}
                    </a>
                  ) : (
                    <span>-</span>
                  )}
                </div>
              </div>

              <div className="flex justify-between items-start gap-4">
                <div className="flex-1">
                  <p className="text-xs font-semibold text-gray-500 mb-1.5">อาการที่แจ้ง:</p>
                  <p className="text-base text-gray-800 bg-blue-50/60 p-4 rounded-xl border border-blue-100 whitespace-pre-wrap">
                    {selectedTicket.description}
                  </p>
                </div>
                <span
                  className={`px-3.5 py-1.5 text-xs font-bold rounded-full shrink-0 mt-5 text-white ${
                    selectedTicket.status === 'Pending'
                      ? 'bg-[#64748B]'
                      : selectedTicket.status === 'In Progress'
                      ? 'bg-[#F97316]'
                      : 'bg-[#16A34A]'
                  }`}
                >
                  {selectedTicket.status === 'Pending'
                    ? 'รอดำเนินการ'
                    : selectedTicket.status === 'In Progress'
                    ? 'กำลังแก้ไข'
                    : 'ปิดงานแล้ว'}
                </span>
              </div>

              {selectedTicket.image_url && (
                <div>
                  <p className="text-xs font-semibold text-gray-500 mb-1.5">ภาพประกอบ:</p>
                  <div className="bg-gray-50 rounded-xl p-2 border border-gray-200 flex justify-center">
                    <img
                      src={selectedTicket.image_url}
                      alt="รูปประกอบ"
                      className="max-w-full max-h-[38vh] object-contain rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-gray-100">
                {selectedTicket.status !== 'Resolved' ? (
                  <button
                    onClick={() => updateStatus(selectedTicket, 'Resolved', true)}
                    className="w-full bg-[#16A34A] hover:bg-green-700 text-white py-3.5 rounded-xl font-bold text-base shadow-md cursor-pointer"
                  >
                    ซ่อมเสร็จแล้ว (คลิกเพื่อปิดงานและแจ้งเตือน LINE)
                  </button>
                ) : (
                  <div className="w-full text-center text-emerald-700 font-bold py-3.5 bg-emerald-50 rounded-xl border border-emerald-200">
                    เคสนี้ได้รับการแก้ไขและปิดงานเรียบร้อยแล้ว
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= Modal สอนบอท (Train Bot) ================= */}
      {trainTarget && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleTrainSubmit}
            className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden"
          >
            <div className="bg-[#113255] px-6 py-4 flex justify-between items-center">
              <h3 className="text-white font-bold text-base">สอนบอทเพิ่มฐานความรู้ 43 แฟ้ม</h3>
              <button
                type="button"
                onClick={() => setTrainTarget(null)}
                className="text-white/80 hover:text-white text-2xl cursor-pointer"
              >
                &times;
              </button>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">คำถามจากเจ้าหน้าที่</label>
                <input
                  type="text"
                  required
                  value={trainQuestion}
                  onChange={(e) => setTrainQuestion(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:border-[#2672D9]"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  คำตอบมาตรฐานที่ต้องการให้บอทตอบ
                </label>
                <textarea
                  rows={4}
                  required
                  value={trainAnswer}
                  onChange={(e) => setTrainAnswer(e.target.value)}
                  placeholder="ระบุคำอธิบาย รหัสมาตรฐาน หรือเงื่อนไขของฟิลด์ให้ชัดเจน..."
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:border-[#2672D9]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTrainTarget(null)}
                  className="px-4 py-2 rounded-lg bg-gray-100 text-gray-700 font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={trainingLoading}
                  className="px-4 py-2 rounded-lg bg-[#2672D9] hover:bg-blue-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {trainingLoading ? 'กำลังบันทึกเวกเตอร์...' : 'บันทึกและสอนบอท'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}